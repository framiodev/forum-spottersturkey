<?php

namespace Framio\UploadExif\Console;

use Framio\UploadExif\Helpers\PlacePin;
use Flarum\Console\AbstractCommand;
use Framio\UploadExif\Ai\SmartPhotoLocator;
use Framio\UploadExif\Helpers\LocationGeocoder;
use GuzzleHttp\Client;
use Illuminate\Database\ConnectionInterface;
use Symfony\Component\Console\Input\InputOption;

class BackfillPhotoLocationsCommand extends AbstractCommand
{
    protected ConnectionInterface $db;
    protected SmartPhotoLocator $locator;

    public function __construct(ConnectionInterface $db, SmartPhotoLocator $locator)
    {
        parent::__construct();
        $this->db = $db;
        $this->locator = $locator;
    }

    protected function configure()
    {
        $this
            ->setName('framio:backfill-photo-locations')
            ->setDescription('Geriye dönük olarak mevcut fotoğrafların EXIF GPS, Künye, sahne benzerliği ve Vision AI konumlarını haritaya işler.')
            ->addOption('remote', null, InputOption::VALUE_NONE, 'Yerleşik 81 il/merkez tablosunda olmayan yerler için Nominatim API kullan')
            ->addOption('ai', null, InputOption::VALUE_NONE, 'Arka plan benzerliği (scene_vec) ve Gemini Vision AI ile nokta atışı konum tespiti yap')
            ->addOption('scene-only', null, InputOption::VALUE_NONE, 'Sıfır API kotası ile yalnızca yerel arka plan benzerliği (scene_vec) eşleştirmesi yap')
            ->addOption('sync-from', null, InputOption::VALUE_OPTIONAL, 'Diğer forumun doğrulanmış pinlerini EXIF çekim saniyesine göre sıfır kota ile eşle (örn: https://forum.spottersturkey.com)')
            ->addOption('reset-scene', null, InputOption::VALUE_NONE, 'Önceki sahne benzerliği (scene) pinlerini sıfırlayıp şehir sınırı kilidiyle yeniden hesapla')
            ->addOption('ai-limit', null, InputOption::VALUE_OPTIONAL, '--ai modunda tek seferde işlenecek maksimum görsel sayısı (0 = sınırsız)', 50)
            ->addOption('clear-wide', null, InputOption::VALUE_NONE, 'Künyede yalnız il ya da ilçe yazdığı için il merkezine konmuş eski pinleri kaldır')
            ->addOption('limit', null, InputOption::VALUE_OPTIONAL, 'İşlenecek maksimum gönderi sayısı (0 = sınırsız)', 0);
    }

    protected function fire(): int
    {
        $schema = $this->db->getSchemaBuilder();
        if (!$schema->hasColumn('framio_media_images', 'latitude')) {
            $this->error('latitude sütunu bulunamadı. Önce "php flarum migrate" çalıştırın.');
            return 1;
        }

        $limit = max(0, (int) $this->input->getOption('limit'));

        if ((bool) $this->input->getOption('reset-scene')) {
            // 1. location_source = 'scene' olanların hem sütunlarını hem exif_data.lat/lon alanını temizle
            // 2. Daha önce --reset-scene yüzünden exif_data'dan yanlışlıkla 'exif' olarak geri yüklenen
            //    (gerçek GPSLatitude içermeyen) kayıtları da temizle
            $staleRows = $this->db->table('framio_media_images')
                ->whereIn('location_source', ['scene', 'exif'])
                ->get(['id', 'location_source', 'exif_data']);

            $resetCount = 0;
            foreach ($staleRows as $row) {
                $exif = !empty($row->exif_data) ? json_decode((string) $row->exif_data, true) : [];
                if (!is_array($exif)) {
                    $exif = [];
                }
                // Gerçek kamera EXIF GPS'i varsa (GPSLatitude) ve source 'exif' ise dokunma
                if ($row->location_source === 'exif' && !empty($exif['GPSLatitude'])) {
                    continue;
                }
                unset($exif['lat'], $exif['lon']);
                $this->db->table('framio_media_images')
                    ->where('id', $row->id)
                    ->update([
                        'latitude' => null,
                        'longitude' => null,
                        'location_source' => null,
                        'exif_data' => json_encode($exif),
                    ]);
                $resetCount++;
            }
            $this->info("Önceki sahne pinleri (exif_data dahil) sıfırlandı: {$resetCount} görsel");
        }

        if ((bool) $this->input->getOption('clear-wide')) {
            $cleared = 0;
            $this->db->table('framio_media_images')->where('location_source', 'kunye')->whereNotNull('latitude')->orderBy('id')->chunkById(300, function ($rows) use (&$cleared) {
                foreach ($rows as $row) {
                    if (!LocationGeocoder::isGenericCityCenter((float) $row->latitude, (float) $row->longitude) && resolve(PlacePin::class)->find((string) $row->location_name)) continue;
                    $exif = json_decode((string) $row->exif_data, true) ?: [];
                    unset($exif['lat'], $exif['lon']);
                    $this->db->table('framio_media_images')->where('id', $row->id)->update(['latitude' => null, 'longitude' => null, 'location_source' => null, 'exif_data' => json_encode($exif)]);
                    $cleared++;
                }
            });
            $this->info("İl ya da ilçe merkezine konmuş pin kaldırıldı: {$cleared} görsel");

            return 0;
        }

        // 1. AŞAMA: exif_data içinde zaten lat/lon olan görselleri sütunlara aktar
        $this->info('1/2: EXIF GPS verileri taranıyor...');
        $exifUpdated = 0;

        $this->db->table('framio_media_images')
            ->whereNull('latitude')
            ->whereNotNull('exif_data')
            ->orderBy('id')
            ->chunkById(500, function ($rows) use (&$exifUpdated) {
                foreach ($rows as $row) {
                    $exif = json_decode((string) $row->exif_data, true);
                    if (!is_array($exif)) {
                        continue;
                    }
                    $lat = $exif['lat'] ?? ($exif['GPSLatitude'] ?? null);
                    $lon = $exif['lon'] ?? ($exif['GPSLongitude'] ?? null);
                    if (is_numeric($lat) && is_numeric($lon) && ((float) $lat !== 0.0 || (float) $lon !== 0.0)) {
                        $this->db->table('framio_media_images')
                            ->where('id', $row->id)
                            ->update([
                                'latitude' => round((float) $lat, 7),
                                'longitude' => round((float) $lon, 7),
                                'location_source' => 'exif',
                            ]);
                        $exifUpdated++;
                    }
                }
            });

        $this->info("EXIF GPS aktarılan görsel sayısı: {$exifUpdated}");

        // 2. AŞAMA: Gönderilerdeki Künye çekim yeri bilgisinden geriye dönük pinleme
        $this->info('2/2: Gönderilerdeki Künye çekim yerleri taranıyor...');
        $kunyeUpdated = 0;
        $postsScanned = 0;

        $query = $this->db->table('posts')
            ->where('type', 'comment')
            ->whereNotNull('content')
            ->orderBy('id');

        if ($limit > 0) {
            $query->limit($limit);
        }

        $query->chunkById(300, function ($posts) use (&$kunyeUpdated, &$postsScanned) {
            foreach ($posts as $post) {
                $postsScanned++;
                $content = (string) $post->content;

                // Gönderideki framio/spotter görsel ID'lerini yakala
                if (!preg_match_all('/\b(?:framio-image|spotter-image|ulasimarsiv-image|upl-image-preview)\b[^\]]*?\bid=["\']?(\d+)["\']?/i', $content, $m)) {
                    continue;
                }
                $imageIds = array_values(array_unique(array_map('intval', $m[1])));
                if (empty($imageIds)) {
                    continue;
                }

                $locText = LocationGeocoder::extractLocationFromText($content);
                if (!$locText) {
                    continue;
                }

                // Yalnız belirli yerler: il ve ilçe merkezine pin konmaz
                $geo = resolve(PlacePin::class)->find($locText);
                if (!$geo) {
                    continue;
                }

                // Manuel pinlenmiş görsellere dokunma, sadece konumu olmayanları veya exif_data'sı eksik olanları güncelle
                $targets = $this->db->table('framio_media_images')
                    ->whereIn('id', $imageIds)
                    ->where(function ($q) {
                        $q->whereNull('latitude')
                          ->orWhere('location_source', 'kunye');
                    })
                    ->get(['id', 'exif_data', 'latitude']);

                foreach ($targets as $img) {
                    $exif = !empty($img->exif_data) ? json_decode((string) $img->exif_data, true) : [];
                    if (!is_array($exif)) {
                        $exif = [];
                    }
                    $lat = round((float) $geo['lat'], 7);
                    $lon = round((float) $geo['lon'], 7);
                    $exif['lat'] = $lat;
                    $exif['lon'] = $lon;

                    $this->db->table('framio_media_images')
                        ->where('id', $img->id)
                        ->update([
                            'latitude' => $lat,
                            'longitude' => $lon,
                            'location_name' => mb_substr($locText, 0, 255),
                            'location_source' => 'kunye',
                            'exif_data' => json_encode($exif),
                        ]);

                    $kunyeUpdated++;
                }
            }
        });

        $this->info("Taranan gönderi: {$postsScanned} | Künye üzerinden haritaya eklenen görsel: {$kunyeUpdated}");

        // 2.5 AŞAMA (--sync-from): Diğer forumdaki doğrulanmış pinleri EXIF çekim saniyesine göre sıfır kota ile eşle
        $syncFrom = trim((string) $this->input->getOption('sync-from'));
        if ($syncFrom !== '') {
            $syncUrl = rtrim($syncFrom, '/') . '/api/framio-media/map?verified_only=1&limit=1500';
            $this->info("Kardeş forumdan doğrulanmış pinler çekiliyor: {$syncUrl}");
            try {
                $http = new Client(['timeout' => 30]);
                $resp = $http->get($syncUrl, ['headers' => ['User-Agent' => 'FramioCrossSync/1.0']]);
                $json = json_decode((string) $resp->getBody(), true);
                $features = is_array($json['features'] ?? null) ? $json['features'] : [];

                $byDate = [];
                foreach ($features as $feat) {
                    $p = $feat['properties'] ?? [];
                    $src = (string) ($p['location_source'] ?? '');
                    if (!in_array($src, ['manual', 'exif', 'ai'], true)) {
                        continue;
                    }
                    $rLat = isset($p['raw_lat']) ? (float) $p['raw_lat'] : (float) ($feat['geometry']['coordinates'][1] ?? 0);
                    $rLon = isset($p['raw_lon']) ? (float) $p['raw_lon'] : (float) ($feat['geometry']['coordinates'][0] ?? 0);
                    if (!$rLat || !$rLon || LocationGeocoder::isGenericCityCenter($rLat, $rLon)) {
                        continue;
                    }
                    $dt = trim((string) ($p['exif_date'] ?? ''));
                    if ($dt === '') {
                        continue;
                    }
                    $dtNorm = preg_replace('/^(\d{4}):(\d{2}):(\d{2})/', '$1-$2-$3', $dt);
                    $byDate[$dtNorm] = [
                        'lat' => round($rLat, 7),
                        'lon' => round($rLon, 7),
                        'location_name' => (string) ($p['location_name'] ?? ''),
                        'source' => $src === 'manual' ? 'manual' : 'ai',
                    ];
                }

                $synced = 0;
                if (!empty($byDate)) {
                    $localCandidates = $this->db->table('framio_media_images')
                        ->whereNotNull('exif_data')
                        ->where(function ($q) {
                            $q->whereNull('location_source')
                              ->orWhereIn('location_source', ['kunye', 'session', 'scene']);
                        })
                        ->get(['id', 'location_name', 'exif_data']);

                    foreach ($localCandidates as $img) {
                        $exif = json_decode((string) $img->exif_data, true);
                        if (!is_array($exif)) continue;
                        $rawDt = trim((string) ($exif['date'] ?? ($exif['DateTimeOriginal'] ?? ($exif['DateTime'] ?? ''))));
                        if ($rawDt === '') continue;
                        $dtNorm = preg_replace('/^(\d{4}):(\d{2}):(\d{2})/', '$1-$2-$3', $rawDt);
                        if (!isset($byDate[$dtNorm])) continue;

                        $match = $byDate[$dtNorm];
                        $exif['lat'] = $match['lat'];
                        $exif['lon'] = $match['lon'];

                        $this->db->table('framio_media_images')
                            ->where('id', $img->id)
                            ->update([
                                'latitude' => $match['lat'],
                                'longitude' => $match['lon'],
                                'location_name' => $match['location_name'] !== '' ? $match['location_name'] : $img->location_name,
                                'location_source' => $match['source'],
                                'exif_data' => json_encode($exif),
                            ]);
                        $synced++;
                    }
                }
                $this->info("Kardeş forumdan sıfır kota ile eşlenen fotoğraf: {$synced} (referans havuzu: " . count($byDate) . ')');
            } catch (\Throwable $e) {
                $this->error('Kardeş forum senkronizasyonu başarısız: ' . $e->getMessage());
            }
        }

        // 3. AŞAMA (--ai veya --scene-only): Forum içi arka plan benzerliği (scene_vec) + opsiyonel Vision AI
        $runAi = (bool) $this->input->getOption('ai');
        $sceneOnly = (bool) $this->input->getOption('scene-only');
        if ($runAi || $sceneOnly) {
            $aiLimit = max(0, (int) $this->input->getOption('ai-limit'));
            $this->info($sceneOnly && !$runAi
                ? '3/3: Sıfır kota ile yerel arka plan benzerliği (scene_vec) taranıyor...'
                : '3/3: Arka plan benzerliği ve Vision AI ile nokta atışı konumlar taranıyor...');

            $aiQuery = $this->db->table('framio_media_images')
                ->where(function ($q) {
                    $q->whereNull('location_source')
                      ->orWhereIn('location_source', ['kunye', 'session']);
                })
                ->orderByDesc('id')
                ->select(['id', 'path', 'thumb_path', 'location_name', 'exif_data']);

            if ($runAi && $aiLimit > 0) {
                $aiQuery->limit($aiLimit);
            }

            $aiRows = $aiQuery->get();
            $sceneHits = 0;
            $aiHits = 0;
            $errShown = 0;

            foreach ($aiRows as $img) {
                $url = (string) ($img->thumb_path ?: $img->path);
                $res = $this->locator->locate((int) $img->id, $url, $img->location_name, $runAi);
                if (!$res) {
                    if ($this->locator->lastError && $errShown < 3) {
                        $this->info("  [HATA #{$img->id}] {$this->locator->lastError}");
                        $errShown++;
                    }
                    continue;
                }

                $exif = !empty($img->exif_data) ? json_decode((string) $img->exif_data, true) : [];
                if (!is_array($exif)) {
                    $exif = [];
                }
                $exif['lat'] = (float) $res['lat'];
                $exif['lon'] = (float) $res['lon'];

                $this->db->table('framio_media_images')
                    ->where('id', $img->id)
                    ->update([
                        'latitude' => $res['lat'],
                        'longitude' => $res['lon'],
                        'location_name' => $res['location_name'] !== '' ? $res['location_name'] : $img->location_name,
                        'location_source' => $res['source'],
                        'exif_data' => json_encode($exif),
                    ]);

                if ($res['source'] === 'scene') {
                    $sceneHits++;
                } else {
                    $aiHits++;
                }
                $this->info(sprintf('  #%d -> %s [%s: %s]', $img->id, $res['location_name'] ?: ($res['lat'] . ',' . $res['lon']), $res['source'], $res['reason']));
            }

            $this->info("Nokta atışı güncellenen: {$sceneHits} benzer sahne + {$aiHits} Vision AI (taranan: " . count($aiRows) . ')');
        }

        $this->info('Tamamlandı!');

        return 0;
    }
}
