<?php

namespace Framio\UploadExif\Api\Controller;

use Framio\UploadExif\Helpers\PlacePin;
use Flarum\Http\RequestUtil;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Framio\UploadExif\Database\FramioImage;
use Illuminate\Support\Arr;

class EditCustomDataController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $idsParam = Arr::get($request->getQueryParams(), 'id');
        $ids = array_filter(explode(',', $idsParam));

        if (empty($ids)) {
            return new JsonResponse(['error' => 'Geçerli bir görsel ID belirtilmedi.'], 400);
        }

        $images = FramioImage::whereIn('id', $ids)->get();
        if ($images->isEmpty()) {
            return new JsonResponse(['error' => 'Görseller bulunamadı.'], 404);
        }

        // Yetki kontrolü: Admin veya tüm görsellerin sahibi olmalı
        if (!$actor->isAdmin()) {
            $propagatedTotal = 0;
        foreach ($images as $img) {
                if ((int)$actor->id !== (int)$img->user_id) {
                    return new JsonResponse(['error' => 'Bu görselleri özelleştirme yetkiniz yok.'], 403);
                }
            }
        }

        $body = $request->getParsedBody();
        $customMusic = Arr::get($body, 'custom_music');
        $customGps = Arr::get($body, 'custom_gps');
        $locationName = Arr::get($body, 'location_name');

        // Yapay zekânın önerdiği pin, üye yeri "Ankara" gibi yalnız ile indirdiyse geçersizdir
        $gps = is_string($customGps) ? json_decode($customGps, true) : $customGps;
        if (is_array($gps) && in_array($gps['source'] ?? '', ['ai', 'scene', 'similar'], true) && trim((string) $locationName) !== '' && !resolve(PlacePin::class)->find((string) $locationName)) {
            $customGps = null;
        }

        $musicJson = null;
        if (!empty($customMusic)) {
            $musicJson = is_string($customMusic) ? $customMusic : json_encode($customMusic);
        }

        $propagatedTotal = 0;
        foreach ($images as $img) {
            if ($customMusic !== null) {
                $img->music_data = $musicJson;
            }

            if ($customGps !== null) {
                $gpsData = is_string($customGps) ? json_decode($customGps, true) : $customGps;
                $exif = !empty($img->exif_data) ? (is_string($img->exif_data) ? json_decode($img->exif_data, true) : $img->exif_data) : [];
                $hasLocCols = $img->getConnection()->getSchemaBuilder()->hasColumn('framio_media_images', 'latitude');

                if (!empty($gpsData) && isset($gpsData['lat']) && isset($gpsData['lon'])) {
                    $lat = (float) $gpsData['lat'];
                    $lon = (float) $gpsData['lon'];
                    $exif['lat'] = $lat;
                    $exif['lon'] = $lon;
                    $exif['GPSLatitude'] = $lat;
                    $exif['GPSLongitude'] = $lon;
                    if ($hasLocCols) {
                        $img->latitude = $lat;
                        $img->longitude = $lon;
                        $img->location_source = !empty($gpsData['source']) ? (string) $gpsData['source'] : 'manual';
                    }
                } else {
                    unset($exif['lat'], $exif['lon'], $exif['GPSLatitude'], $exif['GPSLongitude']);
                    if ($hasLocCols) {
                        $img->latitude = null;
                        $img->longitude = null;
                        $img->location_source = null;
                    }
                }
                $img->exif_data = json_encode($exif);
            } elseif ($locationName !== null && trim((string) $locationName) !== '') {
                $locText = trim((string) $locationName, " \t\n\r\0\x0B*•-|_");
                $hasLocCols = $img->getConnection()->getSchemaBuilder()->hasColumn('framio_media_images', 'latitude');
                if ($hasLocCols) {
                    $img->location_name = mb_substr($locText, 0, 255);
                    // Belirli bir yer yazıldıysa o noktaya pinlenir; yalnız il ya da ilçe yazıldıysa kendiliğinden konmuş eski pin kalkar
                    if (!in_array($img->location_source, PlacePin::FIXED, true)) {
                        $hit = resolve(PlacePin::class)->find($locText);
                        $exif = !empty($img->exif_data) ? (is_string($img->exif_data) ? json_decode($img->exif_data, true) : $img->exif_data) : [];
                        if (!is_array($exif)) $exif = [];
                        $img->latitude = $hit['lat'] ?? null;
                        $img->longitude = $hit['lon'] ?? null;
                        $img->location_source = $hit ? 'scene' : null;
                        unset($exif['lat'], $exif['lon']);
                        if ($hit) $exif = ['lat' => $hit['lat'], 'lon' => $hit['lon']] + $exif;
                        $img->exif_data = json_encode($exif);
                    }
                }
            }

            if ($locationName !== null && trim((string) $locationName) !== '' && $customGps !== null) {
                if ($img->getConnection()->getSchemaBuilder()->hasColumn('framio_media_images', 'location_name')) {
                    $img->location_name = mb_substr(trim((string) $locationName), 0, 255);
                }
            }

            $img->save();

            // Kullanıcı pini haritada manuel düzelttiyse, aynı EXIF oturumu (±4 saat) ve benzer arka planlı geçmiş fotoğrafları da öğrenip güncelle
            if ($customGps !== null && !empty($img->latitude) && ($img->location_source === 'manual')) {
                try {
                    $propagatedTotal += resolve(\Framio\UploadExif\Ai\SmartPhotoLocator::class)->propagateManualPin((int) $img->id);
                } catch (\Throwable $e) {
                }
            }
        }

        $first = $images->first();
        return new JsonResponse([
            'success' => true,
            'propagated_count' => $propagatedTotal,
            'music_data' => $first->music_data ? json_decode($first->music_data, true) : null,
            'exif_data' => $first->exif_data ? json_decode($first->exif_data, true) : null,
        ]);
    }
}
