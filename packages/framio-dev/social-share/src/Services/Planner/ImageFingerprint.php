<?php

namespace Framio\SocialShare\Services\Planner;

use Framio\SocialShare\Services\SafeClient as Client;

/**
 * Algısal görsel parmak izi (64-bit dHash, 16 hex).
 * Aynı fotoğrafın yeniden boyutlanmış / sıkıştırılmış / filigranlı halleri
 * düşük Hamming mesafesiyle eşleşir.
 */
class ImageFingerprint
{
    protected Client $client;

    public function __construct()
    {
        $this->client = new Client(['timeout' => 20]);
    }

    public function hashUrl(string $url): ?string
    {
        if (!function_exists('imagecreatefromstring')) {
            return null; // GD yoksa parmak izi atlanır, plaka/post kontrolü yine çalışır
        }
        try {
            $data = $this->client->get($url)->getBody()->getContents();
            return $this->hashBinary($data);
        } catch (\Throwable $e) {
            return null;
        }
    }

    public function hashBinary(string $data): ?string
    {
        $src = @imagecreatefromstring($data);
        if (!$src) {
            return null;
        }
        // Alt %12'lik şerit (filigran / imza bölgesi) karşılaştırmaya dahil edilmez
        $w = imagesx($src);
        $h = (int) round(imagesy($src) * 0.88);
        $small = imagecreatetruecolor(9, 8);
        imagecopyresampled($small, $src, 0, 0, 0, 0, 9, 8, $w, $h);
        imagedestroy($src);

        $bits = '';
        for ($y = 0; $y < 8; $y++) {
            for ($x = 0; $x < 8; $x++) {
                $bits .= $this->gray($small, $x, $y) > $this->gray($small, $x + 1, $y) ? '1' : '0';
            }
        }
        imagedestroy($small);

        $hex = '';
        foreach (str_split($bits, 4) as $nibble) {
            $hex .= dechex(bindec($nibble));
        }
        return $hex;
    }

    public static function distance(string $a, string $b): int
    {
        $d = 0;
        for ($i = 0; $i < 16; $i++) {
            $x = hexdec($a[$i]) ^ hexdec($b[$i]);
            $d += substr_count(decbin($x), '1');
        }
        return $d;
    }

    /**
     * Optik imaj kalitesi motoru (0–100):
     * Çözünürlük, netlik (Laplacian odak), pozlama/dinamik aralık ve kadraj (dar kadraj) analizi.
     * 80+ yeşil, 50–79 sarı ikaz, <50 kırmızı ikaz.
     */
    public function opticalQuality(string $url): array
    {
        if (!function_exists('imagecreatefromstring')) {
            return ['score' => 70, 'tier' => 'yellow', 'tight_crop' => false, 'note' => 'GD yok'];
        }
        try {
            $data = $this->client->get($url)->getBody()->getContents();
            $src = @imagecreatefromstring($data);
            if (!$src) {
                return ['score' => 50, 'tier' => 'yellow', 'tight_crop' => false, 'note' => 'Görsel okunamadı'];
            }

            $origW = imagesx($src);
            $origH = imagesy($src);

            // 1) Çözünürlük puanı (max 30)
            $px = $origW * $origH;
            $resScore = $px >= 1200000 ? 30 : ($px >= 600000 ? 24 : ($px >= 250000 ? 16 : 8));

            $w = 64;
            $h = 48;
            $small = imagecreatetruecolor($w, $h);
            imagecopyresampled($small, $src, 0, 0, 0, 0, $w, $h, $origW, $origH);
            imagedestroy($src);

            // 2) Netlik / odak puanı (max 30)
            $centerGrad = $this->stripGradient($small, 12, 52, 10, 38);
            $sharpScore = min(30, (int) round($centerGrad * 1.15));

            // 3) Pozlama / kontrast dengesi (max 20)
            $vals = [];
            for ($y = 6; $y < 42; $y += 2) {
                for ($x = 6; $x < 58; $x += 2) {
                    $vals[] = $this->gray($small, $x, $y);
                }
            }
            $mean = array_sum($vals) / max(1, count($vals));
            $var = 0.0;
            foreach ($vals as $v) $var += ($v - $mean) ** 2;
            $std = sqrt($var / max(1, count($vals)));
            $expScore = 20;
            if ($mean < 45 || $mean > 215) $expScore -= 8;
            if ($std < 30) $expScore -= 7;
            $expScore = max(4, $expScore);

            // 4) Kadraj / nefes payı (max 20)
            $leftGrad = $this->stripGradient($small, 0, 3, 12, 38);
            $rightGrad = $this->stripGradient($small, 60, 63, 12, 38);
            imagedestroy($small);

            $tightCrop = ($centerGrad >= 8) && ($leftGrad >= $centerGrad * 0.78) && ($rightGrad >= $centerGrad * 0.78);
            $frameScore = $tightCrop ? 6 : 20;

            $total = max(0, min(100, $resScore + $sharpScore + $expScore + $frameScore));
            $tier = $total >= 80 ? 'green' : ($total >= 50 ? 'yellow' : 'red');

            $notes = [];
            if ($origW < 900) $notes[] = 'düşük çözünürlük';
            if ($sharpScore < 16) $notes[] = 'odak/netlik zayıf';
            if ($expScore < 13) $notes[] = 'pozlama/kontrast dengesiz';
            if ($tightCrop) $notes[] = 'dar kadraj';

            return [
                'score' => $total,
                'tier' => $tier,
                'tight_crop' => $tightCrop,
                'note' => $notes ? implode(', ', $notes) : 'optik kalite yüksek',
            ];
        } catch (\Throwable $e) {
            return ['score' => 65, 'tier' => 'yellow', 'tight_crop' => false, 'note' => 'analiz edilemedi'];
        }
    }

    /**
     * Gemini 2.5 Flash Vision "Fotoğrafçı & Editör Gözü" değerlendirmesi (0–100).
     * Hem gerçek optik/estetik puanı hem de insan gibi 2-3 cümlelik neden/hesap önerisi üretir.
     */
    public function visionQuality(string $url, string $apiKey, string $contextText = ''): ?array
    {
        if ($apiKey === '') return null;
        try {
            $imgRes = $this->client->get($url, ['headers' => ['User-Agent' => 'SpottersTurkeyBot/1.0']]);
            $raw = $imgRes->getBody()->getContents();
            $mime = $this->detectMime($raw);
            $payloadBytes = $raw;

            if (function_exists('imagecreatefromstring')) {
                $src = @imagecreatefromstring($raw);
                if ($src) {
                    $ow = imagesx($src);
                    $oh = imagesy($src);
                    if ($ow > 768) {
                        $nw = 768;
                        $nh = (int) round($oh * (768 / $ow));
                        $dst = imagecreatetruecolor($nw, $nh);
                        imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $ow, $oh);
                        imagedestroy($src);
                        $src = $dst;
                    }
                    ob_start();
                    imagejpeg($src, null, 82);
                    $jpg = ob_get_clean();
                    imagedestroy($src);
                    if ($jpg) {
                        $payloadBytes = $jpg;
                        $mime = 'image/jpeg';
                    }
                }
            }

            $ctx = $contextText !== '' ? ("\nGÖNDERİ BİLGİSİ: " . mb_substr($contextText, 0, 500)) : '';
            $prompt = "Sen Spotters Turkey'nin profesyonel otomotiv/otobüs fotoğrafçısı ve sosyal medya editörüsün. Bu fotoğrafı SERT, GERÇEKÇİ ve İNSAN GİBİ 4 ayrı alt kriterden puanla (yuvarlak 5'in katları yerine hassas tam sayılar ver, ör. 19, 22, 14):{$ctx}\n"
                . "- sharpness (0-25): Optik keskinlik ve odak. Tele-zoom pusluluğu (heat haze), hareket bulanıklığı veya crop detay kaybı varsa 8-15 ver.\n"
                . "- lighting (0-25): Işık ve atmosfer. Altın saat, mavi saat, gece veya temiz ışık 20-25; sert öğle güneşi, düz ışık, patlak cam yansıması 8-15.\n"
                . "- composition (0-25): Açı ve kadraj nefes payı. Temiz 3/4 açı 20-25; araç kenarlara yapışıksa (tight_crop=true) 6-14.\n"
                . "- background (0-25): Fon temizliği. Temiz/estetik fon 20-25; bariyer, direk, kalabalık/dağınık fon aracı kesiyorsa 8-15.\n"
                . "Hesap Seçimi: 'showcase' (@spottersturkey — sadece en iyi görsel + güçlü hikâye), 'feed' (@spottersturkeycom — düzenli arşiv/haber akışı), 'skip' (paylaşılmamalı).\n"
                . "Açıklama (why): 2 cümlelik akıcı Türkçe ile bu karenin görsel artı/eksilerini, hikâyesini ve neden seçtiğin hesaba uygun olduğunu bir editör gibi anlat.\n"
                . "SADECE geçerli JSON döndür: {\"sharpness\":0-25,\"lighting\":0-25,\"composition\":0-25,\"background\":0-25,\"tight_crop\":true|false,\"recommended_target\":\"showcase|feed|skip\",\"note\":\"Kısa 5-8 kelimelik optik özet\",\"why\":\"2 cümlelik doğal Türkçe editör açıklaması\"}";

            $res = $this->client->post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={$apiKey}", [
                'http_errors' => false,
                'json' => [
                    'contents' => [[
                        'parts' => [
                            ['text' => $prompt],
                            ['inline_data' => ['mime_type' => $mime, 'data' => base64_encode($payloadBytes)]],
                        ],
                    ]],
                    'generationConfig' => ['responseMimeType' => 'application/json'],
                ],
            ]);

            if ($res->getStatusCode() === 429) {
                return ['rate_limited' => true];
            }
            if ($res->getStatusCode() >= 400) {
                return ['error' => 'HTTP ' . $res->getStatusCode() . ': ' . mb_substr((string) $res->getBody(), 0, 180)];
            }

            $data = json_decode((string) $res->getBody(), true);
            $txt = (string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? '');
            $parsed = json_decode($txt, true);
            if (!is_array($parsed) || (!isset($parsed['score']) && !isset($parsed['sharpness']))) {
                return ['error' => 'JSON parse: ' . mb_substr($txt, 0, 120)];
            }

            if (isset($parsed['sharpness'])) {
                $score = max(0, min(25, (int) ($parsed['sharpness'] ?? 0)))
                    + max(0, min(25, (int) ($parsed['lighting'] ?? 0)))
                    + max(0, min(25, (int) ($parsed['composition'] ?? 0)))
                    + max(0, min(25, (int) ($parsed['background'] ?? 0)));
            } else {
                $score = max(0, min(100, (int) $parsed['score']));
            }
            return [
                'score' => $score,
                'tier' => $score >= 80 ? 'green' : ($score >= 50 ? 'yellow' : 'red'),
                'tight_crop' => !empty($parsed['tight_crop']),
                'recommended_target' => in_array($parsed['recommended_target'] ?? '', ['showcase', 'feed', 'skip'], true) ? $parsed['recommended_target'] : null,
                'note' => trim((string) ($parsed['note'] ?? '')),
                'why' => trim((string) ($parsed['why'] ?? '')),
                'engine' => 'vision',
            ];
        } catch (\Throwable $e) {
            return ['error' => $e->getMessage()];
        }
    }

    protected function detectMime(string $bytes): string
    {
        if (str_starts_with($bytes, 'RIFF') && substr($bytes, 8, 4) === 'WEBP') return 'image/webp';
        if (str_starts_with($bytes, "\x89PNG")) return 'image/png';
        return 'image/jpeg';
    }

    public function isTightCrop(string $url): bool
    {
        return $this->opticalQuality($url)['tight_crop'];
    }

    protected function stripGradient($img, int $x0, int $x1, int $y0, int $y1): float
    {
        $sum = 0;
        $n = 0;
        for ($y = $y0; $y < $y1; $y++) {
            for ($x = $x0; $x < $x1; $x++) {
                $g = $this->gray($img, $x, $y);
                $gx = abs($g - $this->gray($img, $x + 1, $y));
                $gy = abs($g - $this->gray($img, $x, $y + 1));
                $sum += $gx + $gy;
                $n++;
            }
        }
        return $n > 0 ? $sum / $n : 0.0;
    }

    protected function gray($img, int $x, int $y): int
    {
        $rgb = imagecolorat($img, $x, $y);
        return (int) ((($rgb >> 16) & 0xFF) * 0.299 + (($rgb >> 8) & 0xFF) * 0.587 + ($rgb & 0xFF) * 0.114);
    }
}
