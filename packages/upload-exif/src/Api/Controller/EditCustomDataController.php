<?php

namespace Framio\UploadExif\Api\Controller;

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
                    // Eğer daha önce manuel pinlenmemişse, önce benzer sahne (scene_vec), yoksa künye çekim yerinden temel pini oluştur
                    if (empty($img->latitude) || $img->location_source !== 'manual') {
                        $cityCenter = \Framio\UploadExif\Helpers\LocationGeocoder::geocode($locText, false);
                        $resolved = null;
                        try {
                            $locator = resolve(\Framio\UploadExif\Ai\SmartPhotoLocator::class);
                            // 1. Önce aynı kullanıcının ±4 saat EXIF çekim oturumundaki doğrulanmış koordinat
                            $resolved = $locator->findByExifSession((int) $img->id, $cityCenter);
                            // 2. Yoksa aynı arka plana sahip (scene_vec) forum fotoğrafı
                            if (!$resolved) {
                                $resolved = $locator->findBySceneSimilarity((int) $img->id, (string) ($img->thumb_path ?: $img->path), 0.90, $cityCenter);
                            }
                        } catch (\Throwable $e) {
                            $resolved = null;
                        }

                        if ($resolved) {
                            $img->latitude = $resolved['lat'];
                            $img->longitude = $resolved['lon'];
                            if (!empty($resolved['location_name'])) {
                                $img->location_name = mb_substr($resolved['location_name'], 0, 255);
                            }
                            $img->location_source = $resolved['source'] ?? 'scene';
                            $exif = !empty($img->exif_data) ? (is_string($img->exif_data) ? json_decode($img->exif_data, true) : $img->exif_data) : [];
                            if (!is_array($exif)) $exif = [];
                            $exif['lat'] = (float) $resolved['lat'];
                            $exif['lon'] = (float) $resolved['lon'];
                            $img->exif_data = json_encode($exif);
                        } else {
                            $geo = \Framio\UploadExif\Helpers\LocationGeocoder::geocode($locText, true);
                            if ($geo) {
                                $img->latitude = $geo['lat'];
                                $img->longitude = $geo['lon'];
                                $img->location_source = 'kunye';
                                $exif = !empty($img->exif_data) ? (is_string($img->exif_data) ? json_decode($img->exif_data, true) : $img->exif_data) : [];
                                if (!is_array($exif)) $exif = [];
                                $exif['lat'] = (float) $geo['lat'];
                                $exif['lon'] = (float) $geo['lon'];
                                $img->exif_data = json_encode($exif);
                            }
                        }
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
