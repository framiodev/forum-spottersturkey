<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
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

        if ($mode === 'scene') {
            return $this->runSceneBatch($batch, (bool) Arr::get($body, 'reset', false));
        }

        return $this->runLocationBatch($batch);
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
        $rows = $this->db->table('framio_media_images')
            ->where(function ($q) {
                $q->whereNull('location_source')
                  ->orWhereIn('location_source', ['kunye', 'session']);
            })
            ->orderByDesc('id')
            ->limit($batch)
            ->get(['id', 'path', 'thumb_path', 'location_name', 'exif_data']);

        $updated = 0;
        $details = [];

        foreach ($rows as $img) {
            $url = (string) ($img->thumb_path ?: $img->path);
            $res = $this->locator->locate((int) $img->id, $url, $img->location_name, true);
            if (!$res) continue;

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
            $details[] = "#{$img->id} ({$res['source']})";
        }

        $remaining = $this->db->table('framio_media_images')
            ->where(function ($q) {
                $q->whereNull('location_source')
                  ->orWhereIn('location_source', ['kunye', 'session']);
            })
            ->count();

        return new JsonResponse([
            'success' => true,
            'mode' => 'locations',
            'scanned' => count($rows),
            'updated' => $updated,
            'remaining' => $remaining,
            'message' => count($rows) . " görsel tarandı, {$updated} görsel nokta atışı güncellendi (kalan aday: {$remaining}).",
            'details' => array_slice($details, 0, 10),
        ]);
    }
}
