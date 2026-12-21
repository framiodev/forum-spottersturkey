<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\UploadExif\Ai\SmartPhotoLocator;
use Framio\UploadExif\Ai\VisionSimilarity;
use Framio\UploadExif\Helpers\LocationGeocoder;
use GuzzleHttp\Client;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class AdminMapBackfillController implements RequestHandlerInterface
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected SmartPhotoLocator $locator,
        protected VisionSimilarity $similarity
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertAdmin();

        $body = $request->getParsedBody() ?: [];
        $mode = (string) Arr::get($body, 'mode', 'locations'); // 'locations' | 'scene'
        $batch = max(5, min(50, (int) Arr::get($body, 'batch', 25)));

        if ($mode === 'move_pin') {
            return $this->runMovePin($body);
        }

        if ($mode === 'scene') {
            return $this->runSceneBatch($batch, (bool) Arr::get($body, 'reset', false));
        }

        return $this->runLocationBatch(min($batch, 10));
    }

    protected function runMovePin(array $body): JsonResponse
    {
        $id = (int) Arr::get($body, 'id', 0);
        $lat = round((float) Arr::get($body, 'lat', 0), 7);
        $lon = round((float) Arr::get($body, 'lon', 0), 7);

        if ($id <= 0 || !$lat || !$lon) {
            return new JsonResponse(['success' => false, 'message' => 'Geçersiz koordinat veya görsel ID.'], 400);
        }

        $row = $this->db->table('framio_media_images')->where('id', $id)->first(['id', 'exif_data', 'location_name']);
        if (!$row) {
            return new JsonResponse(['success' => false, 'message' => 'Görsel bulunamadı.'], 404);
        }

        $locName = trim((string) Arr::get($body, 'location_name', ''));
        $finalLocName = $locName !== '' ? $locName : (string) ($row->location_name ?: '');

        $exif = !empty($row->exif_data) ? json_decode((string) $row->exif_data, true) : [];
        if (!is_array($exif)) $exif = [];
        $exif['lat'] = $lat;
        $exif['lon'] = $lon;

        $updateData = [
            'latitude' => $lat,
            'longitude' => $lon,
            'location_source' => 'manual',
            'exif_data' => json_encode($exif),
        ];
        if ($locName !== '') {
            $updateData['location_name'] = mb_substr($locName, 0, 255);
        }

        $this->db->table('framio_media_images')
            ->where('id', $id)
            ->update($updateData);

        $propagated = 0;
        try {
            $propagated = $this->locator->propagateManualPin($id, $lat, $lon, $finalLocName);
        } catch (\Throwable $e) {}

        return new JsonResponse([
            'success' => true,
            'id' => $id,
            'lat' => $lat,
            'lon' => $lon,
            'propagated' => $propagated,
            'message' => $propagated > 0
                ? "#{$id} konumu güncellendi (+{$propagated} benzer kare otomatik taşındı)."
                : "#{$id} konumu güncellendi.",
        ]);
    }

    protected function runSceneBatch(int $batch, bool $reset): JsonResponse
    {
        $schema = $this->db->getSchemaBuilder();
        if (!$schema->hasTable(VisionSimilarity::TABLE) || !$schema->hasColumn(VisionSimilarity::TABLE, 'scene_vec')) {
            return new JsonResponse(['error' => 'scene_vec sütunu bulunamadı.'], 400);
        }
        if (!$this->similarity->available()) {
            return new JsonResponse(['error' => 'Görsel benzerlik veya Gemini anahtarı etkin değil.'], 400);
        }

        if ($reset) {
            $this->db->table(VisionSimilarity::TABLE)->whereNotNull('scene_vec')->update(['scene_vec' => null]);
        }

        $rows = $this->db->table(VisionSimilarity::TABLE)
            ->whereNotNull('vec')
            ->whereNull('scene_vec')
            ->orderByDesc('id')
            ->limit($batch)
            ->get(['id', 'image_url']);

        $client = new Client(['timeout' => 15, 'connect_timeout' => 5, 'headers' => ['User-Agent' => 'UlasimArsivForum/1.0']]);
        $done = 0;
        $quotaHit = false;

        foreach ($rows as $row) {
            try {
                $bytes = (string) $client->get($row->image_url)->getBody();
                if ($bytes === '') continue;
                $vec = $this->similarity->embedAsync($client, $bytes, true, 15)->wait();
                if ($vec) {
                    $this->db->table(VisionSimilarity::TABLE)
                        ->where('id', $row->id)
                        ->update(['scene_vec' => $this->similarity->pack($vec)]);
                    $done++;
                }
            } catch (\Throwable $e) {
                if (str_contains($e->getMessage(), '429')) {
                    $quotaHit = true;
                    break;
                }
            }
        }

        $remaining = $this->db->table(VisionSimilarity::TABLE)->whereNotNull('vec')->whereNull('scene_vec')->count();

        return new JsonResponse([
            'success' => true,
            'mode' => 'scene',
            'processed' => $done,
            'remaining' => $remaining,
            'quota_hit' => $quotaHit,
            'message' => $quotaHit
                ? "Gemini kota sınırına ulaşıldı ({$done} güncellendi, kalan: {$remaining}). Birkaç dakika sonra tekrar tıklayın."
                : "{$done} fotoğrafın tam-çerçeve sahne vektörü güncellendi (kalan: {$remaining}).",
        ]);
    }

    protected function runLocationBatch(int $batch): JsonResponse
    {
        $cursorKey = 'framio-upload-exif.map_backfill_cursor';
        $cursor = (int) $this->settings->get($cursorKey, 0);

        $baseQuery = fn () => $this->db->table('framio_media_images')
            ->where(function ($q) {
                $q->whereNull('location_source')
                  ->orWhereIn('location_source', ['kunye', 'session']);
            });

        $query = $baseQuery()->orderByDesc('id')->limit($batch);
        if ($cursor > 0) {
            $query->where('id', '<', $cursor);
        }

        $rows = $query->get(['id', 'path', 'thumb_path', 'location_name', 'exif_data']);

        // Sona ulaşıldıysa başa sar
        if ($rows->isEmpty() && $cursor > 0) {
            $this->settings->set($cursorKey, '0');
            $rows = $baseQuery()->orderByDesc('id')->limit($batch)->get(['id', 'path', 'thumb_path', 'location_name', 'exif_data']);
        }

        $updated = 0;
        $details = [];
        $firstId = 0;
        $lastId = 0;
        $lastErr = null;

        foreach ($rows as $idx => $img) {
            if ($firstId === 0) {
                $firstId = (int) $img->id;
            }
            $lastId = (int) $img->id;
            if ($idx > 0) {
                usleep(800000); // 0.8 sn bekleme (ücretsiz RPM limitlerini korur)
            }
            $url = (string) ($img->thumb_path ?: $img->path);
            $res = $this->locator->locate((int) $img->id, $url, $img->location_name, true);
            if (!$res) {
                if ($this->locator->lastError && $lastErr === null) {
                    $lastErr = $this->locator->lastError;
                }
                continue;
            }

            $exif = !empty($img->exif_data) ? json_decode((string) $img->exif_data, true) : [];
            if (!is_array($exif)) $exif = [];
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

            $updated++;
            $placeLabel = $res['location_name'] !== '' ? $res['location_name'] : ($res['lat'] . ',' . $res['lon']);
            $details[] = "#{$img->id} → {$placeLabel} [{$res['source']}]";
        }

        $quotaBlocked = ($updated === 0 && $lastErr && (str_contains($lastErr, '429') || stripos($lastErr, 'quota') !== false || stripos($lastErr, 'rate limit') !== false));
        if ($lastId > 0 && !$quotaBlocked) {
            $this->settings->set($cursorKey, (string) $lastId);
        }

        $remaining = $lastId > 0
            ? $baseQuery()->where('id', '<', $lastId)->count()
            : $baseQuery()->count();

        $rangeText = ($firstId > 0 && $lastId > 0) ? " (#{$firstId}–#{$lastId})" : '';
        $msg = count($rows) . " görsel tarandı{$rangeText}, {$updated} görsel nokta atışı güncellendi (sıradaki kalan: {$remaining}).";
        if (!empty($details)) {
            $msg .= ' Güncellenenler: ' . implode(' | ', $details);
        } elseif ($lastErr) {
            $msg .= " [Bilgi: {$lastErr}]";
        }

        return new JsonResponse([
            'success' => true,
            'mode' => 'locations',
            'scanned' => count($rows),
            'updated' => $updated,
            'remaining' => $remaining,
            'message' => $msg,
            'details' => array_slice($details, 0, 10),
        ]);
    }
}
