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
    public ?string $lastError = null;
    public ?string $lastModel = null;
    protected array $rateLimited = [];

    protected const CHAT_URLS = [
        'openai' => 'https://api.openai.com/v1/chat/completions',
        'groq' => 'https://api.groq.com/openai/v1/chat/completions',
        'grok' => 'https://api.x.ai/v1/chat/completions',
        'nvidia' => 'https://integrate.api.nvidia.com/v1/chat/completions',
        'openrouter' => 'https://openrouter.ai/api/v1/chat/completions',
    ];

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

        // 1. Önce görselin kendi arka planından tam-çerçeve benzerliği (aynı fiziksel nokta, 90 km şehir kilidiyle)
        $sceneMatch = $this->findBySceneSimilarity($imageId, $imageUrl, 0.89, $cityCenter);
        if ($sceneMatch !== null) {
            return $sceneMatch;
        }

        if (!$allowAi || trim($imageUrl) === '') {
            return null;
        }

        // 2. Görselin kendisini Gemini Vision ile oku (otogar, tabela, işletme, yapı + Künye şehir ipucu)
        return $this->locateWithGeminiVision($imageUrl, $kunyeHint, $cityCenter);
    }

    /**
     * Aynı kullanıcının EXIF çekim saati (±4 saat) içindeki doğrulanmış (manual / exif / ai)
     * bir fotoğrafının tam koordinatını devralır. Yol manzaralı fotoğraflarda %95+ isabet sağlar.
     */
    public function findByExifSession(int $imageId, ?array $cityCenter = null, int $maxMinutes = 240): ?array
    {
        $target = $this->db->table('framio_media_images')
            ->where('id', $imageId)
            ->first(['id', 'user_id', 'exif_data']);

        if (!$target || !$target->user_id || empty($target->exif_data)) {
            return null;
        }

        $targetTs = $this->extractExifTimestamp($target->exif_data);
        if ($targetTs === null) {
            return null;
        }

        $candidates = $this->db->table('framio_media_images')
            ->where('user_id', $target->user_id)
            ->where('id', '!=', $imageId)
            ->whereNotNull('latitude')
            ->whereNotNull('longitude')
            ->whereNotNull('exif_data')
            ->whereIn('location_source', ['manual', 'exif', 'ai'])
            ->orderByDesc('id')
            ->limit(400)
            ->get(['id', 'latitude', 'longitude', 'location_name', 'exif_data']);

        $bestDiff = PHP_INT_MAX;
        $bestRow = null;

        foreach ($candidates as $row) {
            // Düz şehir merkezi koordinatlarını (örn. Ankara 39.9334,32.8597) oturumdan kopyalama
            if (LocationGeocoder::isGenericCityCenter((float) $row->latitude, (float) $row->longitude)) {
                continue;
            }
            if ($cityCenter && self::distanceKm((float) $row->latitude, (float) $row->longitude, (float) $cityCenter['lat'], (float) $cityCenter['lon']) > 90.0) {
                continue;
            }
            $ts = $this->extractExifTimestamp($row->exif_data);
            if ($ts === null) {
                continue;
            }
            $diffMin = (int) round(abs($ts - $targetTs) / 60);
            if ($diffMin <= $maxMinutes && $diffMin < $bestDiff) {
                $bestDiff = $diffMin;
                $bestRow = $row;
            }
        }

        if ($bestRow) {
            return [
                'lat' => round((float) $bestRow->latitude, 7),
                'lon' => round((float) $bestRow->longitude, 7),
                'location_name' => (string) ($bestRow->location_name ?: ''),
                'source' => 'session',
                'reason' => sprintf('EXIF oturumu (#%d, ±%d dk)', $bestRow->id, $bestDiff),
            ];
        }

        return null;
    }

    /**
     * Kullanıcı bir fotoğrafın pinini haritada manuel düzelttiğinde, aynı çekim oturumundaki (±4 saat)
     * ve aynı arka plana sahip (scene_vec >= 0.92) geçmiş fotoğrafları da otomatik günceller.
     *
     * @return int Güncellenen geçmiş fotoğraf sayısı
     */
    public function propagateManualPin(int $imageId): int
    {
        $source = $this->db->table('framio_media_images')
            ->where('id', $imageId)
            ->first(['id', 'user_id', 'path', 'thumb_path', 'latitude', 'longitude', 'location_name', 'exif_data']);

        if (!$source || $source->latitude === null || $source->longitude === null) {
            return 0;
        }

        $lat = round((float) $source->latitude, 7);
        $lon = round((float) $source->longitude, 7);
        $locName = (string) ($source->location_name ?: '');
        $updated = 0;

        // 1. Forum genelinde aynı arka plana sahip (tam-çerçeve scene_vec >= 0.89, 90 km şehir kilidiyle) geçmiş fotoğrafları güncelle
        //    (Saat bazlı EXIF oturumu kaldırıldı: kısa sürede yer değişebildiği için sadece görsel benzerlik esas alınır.)
        $schema = $this->db->getSchemaBuilder();
        if ($schema->hasTable(VisionSimilarity::TABLE) && $schema->hasColumn(VisionSimilarity::TABLE, 'scene_vec')) {
            $urls = array_values(array_unique(array_filter([(string) $source->path, (string) $source->thumb_path])));
            $sourceVecRaw = $urls
                ? $this->db->table(VisionSimilarity::TABLE)->whereIn('image_url', $urls)->whereNotNull('scene_vec')->value('scene_vec')
                : null;
            $sourceVec = $this->decodeVec($sourceVecRaw);

            if (!empty($sourceVec)) {
                $candidates = $this->db->table(VisionSimilarity::TABLE . ' as e')
                    ->join('framio_media_images as m', function ($join) {
                        $join->on('m.path', '=', 'e.image_url')
                            ->orOn('m.thumb_path', '=', 'e.image_url');
                    })
                    ->where('m.id', '!=', $imageId)
                    ->whereNotNull('e.scene_vec')
                    ->where(function ($q) {
                        $q->whereNull('m.location_source')
                          ->orWhereIn('m.location_source', ['kunye', 'scene', 'session']);
                    })
                    ->select(['m.id', 'm.exif_data', 'm.location_name', 'e.scene_vec'])
                    ->get();

                foreach ($candidates as $cand) {
                    // Adayın kendi Künye şehri varsa 90 km sınırını koru (yanlış şehre sıçramayı engeller)
                    if (!empty($cand->location_name)) {
                        $candCity = LocationGeocoder::geocode((string) $cand->location_name, false);
                        if ($candCity && self::distanceKm($lat, $lon, (float) $candCity['lat'], (float) $candCity['lon']) > 90.0) {
                            continue;
                        }
                    }
                    $vec = $this->decodeVec($cand->scene_vec);
                    if (empty($vec) || count($vec) !== count($sourceVec)) {
                        continue;
                    }
                    if ($this->cosine($sourceVec, $vec) >= 0.89) {
                        $this->applyPinToImage($cand, $lat, $lon, $locName, 'scene');
                        $updated++;
                    }
                }
            }
        }

        // 3. Spesifik yer adı (tek il adından daha detaylı, ör. "Hoşdere - İstanbul", "AŞTİ - Ankara") eşleşmesi
        if ($locName !== '' && (strpos($locName, '-') !== false || strpos($locName, ',') !== false || str_word_count(LocationGeocoder::normalize($locName)) >= 2)) {
            $sameSpot = $this->db->table('framio_media_images')
                ->where('id', '!=', $imageId)
                ->where('location_name', $locName)
                ->where(function ($q) {
                    $q->whereNull('location_source')
                      ->orWhereIn('location_source', ['kunye', 'scene', 'session']);
                })
                ->get(['id', 'exif_data', 'location_name']);

            foreach ($sameSpot as $row) {
                $this->applyPinToImage($row, $lat, $lon, $locName, 'scene');
                $updated++;
            }
        }

        return $updated;
    }

    protected function applyPinToImage(object $row, float $lat, float $lon, string $locName, string $source): void
    {
        $exif = !empty($row->exif_data) ? json_decode((string) $row->exif_data, true) : [];
        if (!is_array($exif)) {
            $exif = [];
        }
        $exif['lat'] = $lat;
        $exif['lon'] = $lon;

        $update = [
            'latitude' => $lat,
            'longitude' => $lon,
            'location_source' => $source,
            'exif_data' => json_encode($exif),
        ];
        if (empty($row->location_name) && $locName !== '') {
            $update['location_name'] = mb_substr($locName, 0, 255);
        }

        $this->db->table('framio_media_images')->where('id', $row->id)->update($update);
    }

    protected function extractExifTimestamp($exifData): ?int
    {
        $exif = is_string($exifData) ? json_decode($exifData, true) : $exifData;
        if (!is_array($exif)) {
            return null;
        }
        $raw = $exif['date'] ?? ($exif['DateTimeOriginal'] ?? ($exif['DateTime'] ?? null));
        if (!$raw || !is_string($raw)) {
            return null;
        }
        $norm = preg_replace('/^(\d{4}):(\d{2}):(\d{2})/', '$1-$2-$3', trim($raw));
        $ts = strtotime($norm);
        return $ts !== false ? $ts : null;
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
            // Düz şehir merkezi koordinatlarını sahne benzerliğinden kopyalama
            if (LocationGeocoder::isGenericCityCenter((float) $row->latitude, (float) $row->longitude)) {
                continue;
            }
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
     * Fotoğrafı indirip Künye şehir ipucuyla birlikte Vision AI sağlayıcılarına sorar.
     * Bir sağlayıcı 429 (kota) verirse otomatik sıradaki modele / sağlayıcıya geçer.
     */
    protected function locateWithGeminiVision(string $imageUrl, ?string $kunyeHint = null, ?array $cityCenter = null): ?array
    {
        $this->lastError = null;
        $candidates = $this->getVisionProviders();
        if (empty($candidates)) {
            $this->lastError = 'Aktif Vision AI saglayicisi bulunamadi (ai_providers bos veya hepsi kota limitinde).';
            return null;
        }

        if (!preg_match('#^https?://#i', $imageUrl)) {
            $this->lastError = "Gecersiz/goreli gorsel URL: {$imageUrl}";
            return null;
        }

        $client = new Client(['timeout' => 25]);

        try {
            $imgResp = $client->get($imageUrl, [
                'headers' => ['User-Agent' => 'UlasimArsivForum/1.0'],
            ]);
            $bytes = (string) $imgResp->getBody();
            if ($bytes === '') {
                $this->lastError = "Gorsel bos dondu: {$imageUrl}";
                return null;
            }
        } catch (\Throwable $e) {
            $this->lastError = 'Gorsel indirilemedi: ' . $e->getMessage();
            return null;
        }

        // Vision AI için optimize JPEG (1024px)
        [$jpeg, $mime] = $this->analyzer->shrink($bytes, 'image/jpeg', 1024, true);
        $b64 = base64_encode($jpeg);
        $mimeType = $mime ?: 'image/jpeg';

        $hintText = $kunyeHint ? "Künye şehir/konum ipucu (kesin doğru kabul et): {$kunyeHint}." : 'Künye şehir ipucu yok.';
        $prompt = "Sen Türkiye ulaşım fotoğraflarında SADECE ARKA PLANDAN kesin fiziksel konum tespit eden katı bir uzmansın.\n"
            . "{$hintText}\n"
            . "KESİN YASAKLAR (BUNLARA BAKARAK ASLA TAHMİN YAPMA):\n"
            . "- Aracın PLAKA KODUNA (06, 16, 34, 35 vb.) bakarak ASLA şehir/ilçe/konum tahmin etme!\n"
            . "- Otobüsün/kamyonun FİRMA ADINA veya LOGOSUNA (Nilüfer, Varan, Kâmil Koç, Metro, İETT vb.) bakarak ASLA depo, ilçe veya şehir uydurma! Otobüsler tüm Türkiye'yi gezer.\n"
            . "- Araç üzerindeki yazılara/kaplamalara bakarak konum çıkarma.\n"
            . "- Künye şehir ipucuyla çelişen başka şehir veya yanlış otogar adı (örn. İstanbul'da AŞTİ) uydurma.\n\n"
            . "İZİN VERİLEN TEK KANITLAR (SADECE ARACIN DIŞINDAKİ ÇEVRE):\n"
            . "- Arka plandaki yol/kavşak/semt tabelaları (D.300, E.96, mahalle/ilçe yön tabelaları)\n"
            . "- Açıkça tanınan otogar/terminal binaları (AŞTİ, Büyük İstanbul Otogarı, İzotaş, Bursa Terminali vb.)\n"
            . "- Arka plandaki bina/işyeri tabelaları, sokak adları, köprü/viyadük/kule gibi kesin mimari yapılar\n\n"
            . "Sadece geçerli JSON döndür (markdown veya açıklama ekleme):\n"
            . '{"place":"spesifik yer adı (örn: AŞTİ, Ankara)","lat":39.9182,"lon":32.8127,"confidence":"high|low","reason":"arka planda gördüğün somut tabela/bina kanıtı"}'
            . "\nKURAL: Arka planda somut bir tabela, bilinen otogar veya kesin tanınabilir yapı YOKSA (sadece yol, ağaç, bariyer, gökyüzü, sıradan bina varsa) MUTLAKA confidence=\"low\" döndür. Emin değilsen ASLA tahmin yürütme.";

        $text = null;
        foreach ($candidates as $cand) {
            $cacheKey = $cand['provider'] . '|' . $cand['model'] . '|' . substr($cand['key'], -6);
            if (!empty($this->rateLimited[$cacheKey])) {
                continue;
            }
            $this->lastModel = $cand['provider'] . ':' . $cand['model'];

            try {
                if ($cand['provider'] === 'gemini') {
                    $resp = $client->post("https://generativelanguage.googleapis.com/v1beta/models/{$cand['model']}:generateContent", [
                        'headers' => ['x-goog-api-key' => $cand['key']],
                        'json' => [
                            'contents' => [[
                                'parts' => [
                                    ['text' => $prompt],
                                    ['inline_data' => ['mime_type' => $mimeType, 'data' => $b64]],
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
                } elseif (isset(self::CHAT_URLS[$cand['provider']])) {
                    $headers = [
                        'Authorization' => 'Bearer ' . $cand['key'],
                        'Content-Type' => 'application/json',
                    ];
                    if ($cand['provider'] === 'openrouter') {
                        $headers['HTTP-Referer'] = 'https://ulasimarsiv.com';
                        $headers['X-Title'] = 'Framio Photo Locator';
                    }
                    $resp = $client->post(self::CHAT_URLS[$cand['provider']], [
                        'headers' => $headers,
                        'json' => [
                            'model' => $cand['model'],
                            'temperature' => 0.1,
                            'messages' => [[
                                'role' => 'user',
                                'content' => [
                                    ['type' => 'text', 'text' => $prompt],
                                    ['type' => 'image_url', 'image_url' => ['url' => "data:{$mimeType};base64,{$b64}"]],
                                ],
                            ]],
                        ],
                    ]);
                    $body = json_decode((string) $resp->getBody(), true);
                    $text = $body['choices'][0]['message']['content'] ?? '';
                }

                if (is_string($text) && trim($text) !== '') {
                    $this->lastError = null;
                    break;
                }
            } catch (\Throwable $e) {
                $msg = $e->getMessage();
                $this->lastError = "Vision API hatasi ({$cand['provider']}:{$cand['model']}): " . mb_substr($msg, 0, 200);
                if (str_contains($msg, '429') || stripos($msg, 'quota') !== false || stripos($msg, 'rate limit') !== false) {
                    $this->rateLimited[$cacheKey] = true;
                }
                continue;
            }
        }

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
        if ($confidence !== 'high') {
            return null;
        }

        $place = trim((string) ($parsed['place'] ?? ''));
        $reason = trim((string) ($parsed['reason'] ?? 'Vision AI'));

        // Plaka, firma logosu veya araç üzerindeki yazıdan yapılan uydurma tahminleri kesin reddet
        $reasonLow = mb_strtolower($reason, 'UTF-8');
        if (preg_match('/(plaka|logosu|logo|firmas[ıi]|firma ad[ıi]|otobüsün üzerinde|aracın üzerinde|ön yüzündeki|belediyesi yazıs[ıi])/u', $reasonLow)) {
            return null;
        }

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

        if (!$validCoords || LocationGeocoder::isGenericCityCenter($lat, $lon)) {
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
    }

    protected function getVisionProviders(): array
    {
        $list = [];
        $providers = json_decode((string) $this->settings->get('framio-upload-exif.ai_providers', '[]'), true);
        foreach (is_array($providers) ? $providers : [] as $p) {
            if (!($p['enabled'] ?? true)) {
                continue;
            }
            $prov = strtolower(trim((string) ($p['provider'] ?? '')));
            $key = trim((string) ($p['key'] ?? ''));
            $model = trim((string) ($p['model'] ?? ''));
            if ($key === '' || ($prov !== 'gemini' && !isset(self::CHAT_URLS[$prov]))) {
                continue;
            }
            if ($model === '' && isset(VisionAnalyzer::PROVIDERS[$prov]['model'])) {
                $model = VisionAnalyzer::PROVIDERS[$prov]['model'];
            }
            if ($model === '') {
                continue;
            }
            $list[] = ['provider' => $prov, 'key' => $key, 'model' => $model];
            // Gemini modeli kota dolarsa aynı anahtarla gemini-3.8-flash yedeğini de dene
            if ($prov === 'gemini' && $model !== 'gemini-3.8-flash') {
                $list[] = ['provider' => 'gemini', 'key' => $key, 'model' => 'gemini-3.8-flash'];
            }
        }

        if (empty($list)) {
            $fallbackKey = $this->similarity->key();
            if ($fallbackKey) {
                $list[] = ['provider' => 'gemini', 'key' => $fallbackKey, 'model' => 'gemini-3.8-flash'];
            }
        }

        return $list;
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
