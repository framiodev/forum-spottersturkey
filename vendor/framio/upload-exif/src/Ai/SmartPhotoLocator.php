<?php

namespace Framio\UploadExif\Ai;

use Flarum\Settings\SettingsRepositoryInterface;
use Framio\UploadExif\Helpers\LocationGeocoder;
use GuzzleHttp\Client;
use Illuminate\Database\ConnectionInterface;

/**
 * 4 Katmanlı Akıllı Fotoğraf Konum Motoru:
 *   1. Manuel pin / EXIF GPS (çağıran taraf korur, asla üzerine yazılmaz)
 *   2. Forum içi arka plan benzerliği (framio_vision_embeddings.scene_vec)
 *   3. Künye şehir ipucu + Gemini Vision görsel okuma (tabelalar, alan kodları, otogar/tesis)
 *   4. Künye şehir merkezi (fallback)
 */
class SmartPhotoLocator
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected VisionSimilarity $similarity,
        protected VisionAnalyzer $analyzer
    ) {
    }

    /**
     * Bir görsel için önce benzer arka plan (scene_vec), bulamazsa (allowAi=true ise)
     * Künye şehir ipucu + Gemini Vision ile nokta atışı konum tespit eder.
     *
     * @return array{lat:float, lon:float, location_name:string, source:string, reason:string}|null
     */
    public function locate(int $imageId, string $imageUrl, ?string $kunyeHint = null, bool $allowAi = true): ?array
    {
        $cityCenter = $kunyeHint ? LocationGeocoder::geocode($kunyeHint, false) : null;

        // 1. Forum içi arka plan benzerliği (aynı şehir sınırı <= 90 km içinde)
        $sceneMatch = $this->findBySceneSimilarity($imageId, $imageUrl, 0.90, $cityCenter);
        if ($sceneMatch !== null) {
            return $sceneMatch;
        }

        if (!$allowAi || trim($imageUrl) === '') {
            return null;
        }

        // 2. Künye ipucu + Gemini Vision görsel okuma (aynı şehir sınırı <= 90 km içinde)
        return $this->locateWithGeminiVision($imageUrl, $kunyeHint, $cityCenter);
    }

    /**
     * framio_vision_embeddings.scene_vec kullanarak forumdaki doğrulanmış
     * (manual / exif / ai) konumlu fotoğraflarla arka plan benzerliği arar.
     * Künye şehri biliniyorsa yalnızca o şehre <= 90 km mesafedeki adayları kabul eder.
     */
    public function findBySceneSimilarity(int $imageId, string $imageUrl = '', float $minScore = 0.90, ?array $cityCenter = null): ?array
    {
        $schema = $this->db->getSchemaBuilder();
        if (!$schema->hasTable(VisionSimilarity::TABLE) || !$schema->hasColumn(VisionSimilarity::TABLE, 'scene_vec')) {
            return null;
        }

        $imgRow = $this->db->table('framio_media_images')
            ->where('id', $imageId)
            ->first(['path', 'thumb_path']);

        $urls = array_values(array_unique(array_filter([
            $imageUrl,
            $imgRow ? (string) $imgRow->path : '',
            $imgRow ? (string) $imgRow->thumb_path : '',
        ])));

        if (empty($urls)) {
            return null;
        }

        $target = $this->db->table(VisionSimilarity::TABLE)
            ->whereIn('image_url', $urls)
            ->whereNotNull('scene_vec')
            ->value('scene_vec');

        if (!$target) {
            return null;
        }

        $targetVec = $this->decodeVec($target);
        if (empty($targetVec)) {
            return null;
        }

        $candidates = $this->db->table(VisionSimilarity::TABLE . ' as e')
            ->join('framio_media_images as m', function ($join) {
                $join->on('m.path', '=', 'e.image_url')
                    ->orOn('m.thumb_path', '=', 'e.image_url');
            })
            ->where('m.id', '!=', $imageId)
            ->whereNotNull('e.scene_vec')
            ->whereNotNull('m.latitude')
            ->whereNotNull('m.longitude')
            ->whereIn('m.location_source', ['manual', 'exif', 'ai'])
            ->select(['m.id', 'm.latitude', 'm.longitude', 'm.location_name', 'e.scene_vec'])
            ->get();

        $bestScore = 0.0;
        $bestRow = null;

        foreach ($candidates as $row) {
            // Künye şehri belliyse başka bir şehirden (90 km dışı) sahne eşleşmesini kesinlikle reddet
            if ($cityCenter && self::distanceKm((float) $row->latitude, (float) $row->longitude, (float) $cityCenter['lat'], (float) $cityCenter['lon']) > 90.0) {
                continue;
            }
            $vec = $this->decodeVec($row->scene_vec);
            if (empty($vec) || count($vec) !== count($targetVec)) {
                continue;
            }
            $score = $this->cosine($targetVec, $vec);
            if ($score > $bestScore) {
                $bestScore = $score;
                $bestRow = $row;
            }
        }

        if ($bestRow && $bestScore >= $minScore) {
            return [
                'lat' => round((float) $bestRow->latitude, 7),
                'lon' => round((float) $bestRow->longitude, 7),
                'location_name' => (string) ($bestRow->location_name ?: ''),
                'source' => 'scene',
                'reason' => sprintf('Benzer arka plan (#%d, skor: %.2f)', $bestRow->id, $bestScore),
            ];
        }

        return null;
    }

    protected function decodeVec($raw): array
    {
        if (!is_string($raw) || $raw === '') {
            return [];
        }
        if ($raw[0] === '[') {
            $decoded = json_decode($raw, true);
            return is_array($decoded) ? array_values($decoded) : [];
        }
        $unpacked = @unpack('f*', $raw);
        return is_array($unpacked) ? array_values($unpacked) : [];
    }

    /**
     * Fotoğrafı indirip Künye şehir ipucuyla birlikte Gemini Vision'a sorar.
     */
    protected function locateWithGeminiVision(string $imageUrl, ?string $kunyeHint = null, ?array $cityCenter = null): ?array
    {
        $apiKey = $this->similarity->key();
        if (!$apiKey) {
            return null;
        }

        $client = new Client(['timeout' => 20]);

        try {
            $imgResp = $client->get($imageUrl, [
                'headers' => ['User-Agent' => 'UlasimArsivForum/1.0'],
            ]);
            $bytes = (string) $imgResp->getBody();
            if ($bytes === '') {
                return null;
            }
        } catch (\Throwable $e) {
            return null;
        }

        // Gemini için optimize JPEG (1024px)
        [$jpeg, $mime] = $this->analyzer->shrink($bytes, 'image/jpeg', 1024, true);

        $hintText = $kunyeHint ? "Künye şehir/konum ipucu: {$kunyeHint}." : 'Künye şehir ipucu yok.';
        $prompt = "Sen Türkiye ulaşım ve karayolu fotoğraflarında uzman bir görsel konum tespit sistemisin.\n"
            . "{$hintText}\n"
            . "Fotoğrafın arka planındaki yol tabelalarını (D.300, E.96, mahalle/kavşak adları), otogar/terminal mimarisini (AŞTİ, Esenler, Harem, Eskişehir Otogarı vb.), telefon alan kodlarını (0312, 0212 vb.), işyeri/fabrika tabelalarını ve coğrafi ipuçlarını dikkatle incele.\n"
            . "Sadece geçerli JSON döndür (markdown veya açıklama ekleme):\n"
            . '{"place":"spesifik yer adı (örn: AŞTİ, Ankara veya Konutkent, Eskişehir Yolu, Ankara)","lat":39.9182,"lon":32.8127,"confidence":"high|medium|low","reason":"gördüğün kısa görsel ipucu"}'
            . "\nKurallar:\n"
            . "- Sadece fotoğrafta gerçek bir görsel ipucu (tabela, otogar, bilinen kavşak/tesis) varsa confidence 'high' veya 'medium' yap.\n"
            . "- Sadece boş yol/gökyüzü varsa ve kesin nokta bilinmiyorsa confidence 'low' döndür, uydurma koordinat verme.";

        $model = '';
        $providers = json_decode((string) $this->settings->get('framio-upload-exif.ai_providers', '[]'), true);
        foreach (is_array($providers) ? $providers : [] as $p) {
            if (($p['provider'] ?? '') === 'gemini' && ($p['enabled'] ?? true) && !empty($p['model'])) {
                $model = trim((string) $p['model']);
                break;
            }
        }
        if ($model === '') {
            $model = trim((string) $this->settings->get('framio-upload-exif.ai_model', ''));
        }
        if ($model === '' || stripos($model, 'gemini') === false) {
            $model = 'gemini-3.8-flash';
        }

        try {
            $resp = $client->post("https://generativelanguage.googleapis.com/v1beta/models/{$model}:generateContent", [
                'headers' => ['x-goog-api-key' => $apiKey],
                'json' => [
                    'contents' => [[
                        'parts' => [
                            ['text' => $prompt],
                            ['inline_data' => ['mime_type' => $mime ?: 'image/jpeg', 'data' => base64_encode($jpeg)]],
                        ],
                    ]],
                    'generationConfig' => [
                        'temperature' => 0.1,
                        'responseMimeType' => 'application/json',
                    ],
                ],
            ]);

            $body = json_decode((string) $resp->getBody(), true);
            $text = $body['candidates'][0]['content']['parts'][0]['text'] ?? '';
            if (!is_string($text) || trim($text) === '') {
                return null;
            }

            $parsed = json_decode(trim($text), true);
            if (!is_array($parsed)) {
                if (preg_match('/\{.*\}/s', $text, $m)) {
                    $parsed = json_decode($m[0], true);
                }
            }
            if (!is_array($parsed)) {
                return null;
            }

            $confidence = strtolower(trim((string) ($parsed['confidence'] ?? 'low')));
            if (!in_array($confidence, ['high', 'medium'], true)) {
                return null;
            }

            $place = trim((string) ($parsed['place'] ?? ''));
            $reason = trim((string) ($parsed['reason'] ?? 'Vision AI'));
            $lat = isset($parsed['lat']) && is_numeric($parsed['lat']) ? (float) $parsed['lat'] : null;
            $lon = isset($parsed['lon']) && is_numeric($parsed['lon']) ? (float) $parsed['lon'] : null;

            // Türkiye sınırları kontrolü (35.5..42.5, 25.5..45.0)
            $validCoords = ($lat !== null && $lon !== null && $lat >= 35.5 && $lat <= 42.5 && $lon >= 25.5 && $lon <= 45.0);

            if (!$validCoords && $place !== '') {
                $geo = LocationGeocoder::geocode($place, true);
                if ($geo) {
                    $lat = $geo['lat'];
                    $lon = $geo['lon'];
                    $validCoords = true;
                }
            }

            if (!$validCoords) {
                return null;
            }

            // Künye şehri belliyse 90 km dışına taşan AI tahminini reddet
            if ($cityCenter && self::distanceKm($lat, $lon, (float) $cityCenter['lat'], (float) $cityCenter['lon']) > 90.0) {
                return null;
            }

            return [
                'lat' => round($lat, 7),
                'lon' => round($lon, 7),
                'location_name' => $place !== '' ? mb_substr($place, 0, 255) : (string) ($kunyeHint ?: ''),
                'source' => 'ai',
                'reason' => $reason,
            ];
        } catch (\Throwable $e) {
            return null;
        }
    }

    protected function cosine(array $a, array $b): float
    {
        $dot = 0.0;
        $na = 0.0;
        $nb = 0.0;
        $n = count($a);
        for ($i = 0; $i < $n; $i++) {
            $va = (float) $a[$i];
            $vb = (float) $b[$i];
            $dot += $va * $vb;
            $na += $va * $va;
            $nb += $vb * $vb;
        }
        $den = sqrt($na) * sqrt($nb);
        return $den > 0 ? $dot / $den : 0.0;
    }

    public static function distanceKm(float $lat1, float $lon1, float $lat2, float $lon2): float
    {
        $r = 6371.0;
        $dLat = deg2rad($lat2 - $lat1);
        $dLon = deg2rad($lon2 - $lon1);
        $a = sin($dLat / 2) * sin($dLat / 2)
            + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLon / 2) * sin($dLon / 2);
        return 2 * $r * asin(min(1.0, sqrt($a)));
    }
}
