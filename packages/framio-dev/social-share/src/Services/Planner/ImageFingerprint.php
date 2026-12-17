<?php

namespace Framio\SocialShare\Services\Planner;

use GuzzleHttp\Client;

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
     * Vasıtanın kadrajı kenardan kenara aşırı doldurup doldurmadığını (dar kadraj) tahmin eder.
     * Sol ve sağ %6 kenar şeritlerindeki orta dikey bölgede yüksek kontrast/detay varsa dar kadraj sayılır.
     */
    public function isTightCrop(string $url): bool
    {
        if (!function_exists('imagecreatefromstring')) {
            return false;
        }
        try {
            $data = $this->client->get($url)->getBody()->getContents();
            $src = @imagecreatefromstring($data);
            if (!$src) return false;

            $w = 64;
            $h = 48;
            $small = imagecreatetruecolor($w, $h);
            imagecopyresampled($small, $src, 0, 0, 0, 0, $w, $h, imagesx($src), imagesy($src));
            imagedestroy($src);

            // Orta dikey bant (y: 12..38) üzerinde sol (x: 0..3) ve sağ (x: 60..63) kenar gradyanı
            $leftGrad = $this->stripGradient($small, 0, 3, 12, 38);
            $rightGrad = $this->stripGradient($small, 60, 63, 12, 38);
            $centerGrad = $this->stripGradient($small, 16, 48, 12, 38);
            imagedestroy($small);

            if ($centerGrad < 8) return false;
            // Hem sol hem sağ kenar ortadaki araç detayına yakın yoğunluktaysa araç kenarlara dayanmıştır
            return ($leftGrad >= $centerGrad * 0.78) && ($rightGrad >= $centerGrad * 0.78);
        } catch (\Throwable $e) {
            return false;
        }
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
