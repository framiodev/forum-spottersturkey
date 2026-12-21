<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\UrlGenerator;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Framio\UploadExif\Helpers\LocationGeocoder;

class PhotoMapController implements RequestHandlerInterface
{
    protected ConnectionInterface $db;
    protected UrlGenerator $url;

    public function __construct(ConnectionInterface $db, UrlGenerator $url)
    {
        $this->db = $db;
        $this->url = $url;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $params = $request->getQueryParams();

        // /api/framio-media/geocode?q=... desteği
        if (isset($params['geocode']) || str_ends_with($request->getUri()->getPath(), '/geocode')) {
            $q = trim((string) Arr::get($params, 'q', ''));
            if ($q === '') {
                return new JsonResponse(['found' => false]);
            }
            $res = LocationGeocoder::geocode($q, true);
            if (!$res) {
                return new JsonResponse(['found' => false]);
            }
            return new JsonResponse([
                'found' => true,
                'lat' => $res['lat'],
                'lon' => $res['lon'],
                'matched' => $res['matched'],
            ]);
        }

        $limit = max(1, min(2500, (int) Arr::get($params, 'limit', 2000)));
        $username = trim((string) Arr::get($params, 'username', ''));
        $userId = (int) Arr::get($params, 'user_id', 0);
        $q = trim((string) Arr::get($params, 'q', ''));
        $bbox = trim((string) Arr::get($params, 'bbox', ''));
        $days = max(0, (int) Arr::get($params, 'days', 0));
        $vehicleFilter = trim((string) Arr::get($params, 'vehicle_type', ''));
        $verifiedOnly = !empty($params['verified_only']);
        $noCache = !empty($params['nocache']);

        // Hızlı 45 sn sunucu önbelleği (arama ve bbox yokken, ilk harita yüklemesini ~20ms'ye düşürür)
        $cacheFile = null;
        if (!$noCache && $q === '' && $bbox === '') {
            $cacheKey = md5(implode('|', [
                $this->url->to('forum')->base(),
                $limit,
                $username,
                $userId,
                $days,
                $vehicleFilter,
                $verifiedOnly ? '1' : '0',
            ]));
            $cacheFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'framio_map_' . $cacheKey . '.json';
            if (is_file($cacheFile) && (time() - filemtime($cacheFile)) < 45) {
                $cached = @file_get_contents($cacheFile);
                if ($cached !== false && $cached !== '') {
                    $decoded = json_decode($cached, true);
                    if (is_array($decoded)) {
                        return new JsonResponse($decoded);
                    }
                }
            }
        }

        $query = $this->db->table('framio_media_images as m')
            ->leftJoin('users as u', 'u.id', '=', 'm.user_id')
            ->whereNotNull('m.latitude')
            ->whereNotNull('m.longitude');

        if ($verifiedOnly) {
            $query->whereIn('m.location_source', ['manual', 'exif', 'ai']);
        }

        if ($days > 0) {
            $query->where('m.created_at', '>=', date('Y-m-d H:i:s', time() - ($days * 86400)));
        }

        if ($userId > 0) {
            $query->where('m.user_id', $userId);
        } elseif ($username !== '') {
            $query->where('u.username', $username);
        }

        // Performans: arama (q) yokken sadece görünür harita alanındaki (bbox) fotoğrafları çek;
        // arama yapıldığında tüm Türkiye'deki eşleşmeleri bulup haritayı oraya odaklayabilmek için bbox uygulanmaz.
        if ($bbox !== '' && $q === '') {
            $parts = array_map('floatval', explode(',', $bbox));
            if (count($parts) === 4) {
                [$west, $south, $east, $north] = $parts;
                if ($south <= $north) {
                    $query->whereBetween('m.latitude', [$south, $north]);
                }
                if ($west <= $east) {
                    $query->whereBetween('m.longitude', [$west, $east]);
                }
            }
        }

        // Arama varsa gönderi içeriği (Künye: firma, plaka, model, şehir) ve konu başlığında da eşleşen görsel ID'lerini bul
        $matchedPostImageIds = [];
        if ($q !== '') {
            $like = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $q) . '%';
            $matchingPosts = $this->db->table('posts as p')
                ->leftJoin('discussions as d', 'd.id', '=', 'p.discussion_id')
                ->where('p.type', 'comment')
                ->where(function ($sub) use ($like) {
                    $sub->where('p.content', 'like', $like)
                        ->orWhere('d.title', 'like', $like);
                })
                ->limit(400)
                ->select(['p.content'])
                ->get();

            foreach ($matchingPosts as $mp) {
                if (preg_match_all('/\bid=["\']?(\d+)["\']?/i', (string) $mp->content, $mm)) {
                    foreach ($mm[1] as $mid) {
                        $matchedPostImageIds[(int) $mid] = true;
                    }
                }
            }

            $matchedIdsList = array_keys($matchedPostImageIds);
            $query->where(function ($sub) use ($like, $matchedIdsList) {
                $sub->where('m.location_name', 'like', $like)
                    ->orWhere('m.title', 'like', $like)
                    ->orWhere('m.description', 'like', $like)
                    ->orWhere('u.username', 'like', $like)
                    ->orWhere('u.nickname', 'like', $like);
                if (!empty($matchedIdsList)) {
                    $sub->orWhereIn('m.id', $matchedIdsList);
                }
            });
        }

        $rows = $query
            ->orderByDesc('m.created_at')
            ->limit($limit)
            ->select([
                'm.id',
                'm.user_id',
                'm.path',
                'm.thumb_path',
                'm.title',
                'm.description',
                'm.latitude',
                'm.longitude',
                'm.location_name',
                'm.location_source',
                'm.exif_data',
                'm.created_at',
                'u.username',
                'u.nickname',
                'u.avatar_url',
            ])
            ->get();

        $baseUrl = rtrim($this->url->to('forum')->base(), '/');
        $imageIds = $rows->pluck('id')->map(fn ($v) => (int) $v)->all();

        // Her görselin forumdaki gönderi (konu + mesaj no + başlık) bağlantısını tek hızlı sorguda bul
        $postInfoByImageId = [];
        if (!empty($imageIds)) {
            $wanted = array_flip($imageIds);
            $posts = $this->db->table('posts as p')
                ->leftJoin('discussions as d', 'd.id', '=', 'p.discussion_id')
                ->where('p.type', 'comment')
                ->where('p.content', 'like', '%id=%')
                ->select(['p.id as post_id', 'p.discussion_id', 'p.number', 'p.content', 'd.title as discussion_title'])
                ->get();

            foreach ($posts as $post) {
                if (preg_match_all('/\bid=["\']?(\d+)["\']?/i', (string) $post->content, $m)) {
                    $postUrl = $baseUrl . '/d/' . (int) $post->discussion_id . '/' . (int) $post->number;
                    foreach ($m[1] as $matchedId) {
                        $mid = (int) $matchedId;
                        if (isset($wanted[$mid]) && !isset($postInfoByImageId[$mid])) {
                            $postInfoByImageId[$mid] = [
                                'post_id' => (int) $post->post_id,
                                'post_url' => $postUrl,
                                'discussion_title' => (string) ($post->discussion_title ?: ''),
                            ];
                        }
                    }
                }
            }
        }

        // Aynı mesajdaki birden fazla görseli tek pin altında birleştir
        $groupedByPost = [];
        foreach ($rows as $row) {
            $rawLat = (float) $row->latitude;
            $rawLon = (float) $row->longitude;
            $lat = $rawLat;
            $lon = $rawLon;
            $exifArr = !empty($row->exif_data) ? json_decode((string) $row->exif_data, true) : [];
            $exifDate = is_array($exifArr) ? (string) ($exifArr['date'] ?? ($exifArr['DateTimeOriginal'] ?? ($exifArr['DateTime'] ?? ''))) : '';
            $exifCamera = is_array($exifArr) ? (string) ($exifArr['camera'] ?? ($exifArr['Model'] ?? '')) : '';
            if ($lat === 0.0 && $lon === 0.0) {
                continue;
            }
            $imgId = (int) $row->id;
            $info = $postInfoByImageId[$imgId] ?? null;
            $groupKey = $info ? ('post_' . $info['post_id']) : ('img_' . $imgId);

            if (!isset($groupedByPost[$groupKey])) {
                $groupedByPost[$groupKey] = [
                    'row' => $row,
                    'info' => $info,
                    'photo_count' => 1,
                ];
            } else {
                $groupedByPost[$groupKey]['photo_count']++;
            }
        }

        $features = [];
        $coordCounts = [];
        $cityCounts = [];
        $totalPhotos = 0;

        foreach ($groupedByPost as $entry) {
            $row = $entry['row'];
            $info = $entry['info'];
            $photoCount = $entry['photo_count'];

            $displayTitle = (string) ($row->title ?: ($info ? $info['discussion_title'] : ''));
            $vehicleType = $this->detectVehicleType($displayTitle . ' ' . ($row->description ?? '') . ' ' . ($row->location_name ?? ''));
            if ($vehicleFilter !== '' && $vehicleType !== $vehicleFilter) {
                continue;
            }

            $totalPhotos += $photoCount;
            $locRaw = trim((string) ($row->location_name ?: ''));
            if ($locRaw !== '') {
                $cityKey = strpos($locRaw, '-') !== false ? trim(substr($locRaw, strrpos($locRaw, '-') + 1)) : $locRaw;
                if ($cityKey !== '') {
                    $cityCounts[$cityKey] = ($cityCounts[$cityKey] ?? 0) + $photoCount;
                }
            }

            $rawLat = (float) $row->latitude;
            $rawLon = (float) $row->longitude;
            $lat = $rawLat;
            $lon = $rawLon;
            $exifArr = !empty($row->exif_data) ? json_decode((string) $row->exif_data, true) : [];
            $exifDate = is_array($exifArr) ? (string) ($exifArr['date'] ?? ($exifArr['DateTimeOriginal'] ?? ($exifArr['DateTime'] ?? ''))) : '';
            $exifCamera = is_array($exifArr) ? (string) ($exifArr['camera'] ?? ($exifArr['Model'] ?? '')) : '';

            // Aynı şehir merkezine düşen farklı mesajları yakınlaştırınca üst üste binmemesi için hafif spiral dağıtım
            $coordKey = round($lat, 4) . ',' . round($lon, 4);
            $idx = $coordCounts[$coordKey] ?? 0;
            $coordCounts[$coordKey] = $idx + 1;
            if ($idx > 0) {
                $angle = $idx * 2.3999632; // Altın açı
                $radius = 0.0012 * sqrt($idx);
                $lat += $radius * sin($angle);
                $lon += $radius * cos($angle);
            }

            $avatar = null;
            if (!empty($row->avatar_url)) {
                $avatar = preg_match('#^https?://#i', $row->avatar_url)
                    ? $row->avatar_url
                    : $baseUrl . '/assets/avatars/' . ltrim($row->avatar_url, '/');
            }

            $imgId = (int) $row->id;
            $postUrl = $info ? $info['post_url'] : ($row->username ? $baseUrl . '/u/' . rawurlencode((string) $row->username) . '/uploads' : (string) $row->path);

            $features[] = [
                'type' => 'Feature',
                'geometry' => [
                    'type' => 'Point',
                    'coordinates' => [round($lon, 6), round($lat, 6)],
                ],
                'properties' => [
                    'id' => $imgId,
                    'raw_lat' => round($rawLat, 7),
                    'raw_lon' => round($rawLon, 7),
                    'exif_date' => $exifDate,
                    'camera' => $exifCamera,
                    'lat' => round($lat, 6),
                    'lon' => round($lon, 6),
                    'url' => (string) $row->path,
                    'thumb' => (string) ($row->thumb_path ?: $row->path),
                    'post_url' => $postUrl,
                    'photo_count' => $photoCount,
                    'vehicle_type' => $vehicleType,
                    'title' => $displayTitle,
                    'location_name' => (string) ($row->location_name ?: ''),
                    'location_source' => (string) ($row->location_source ?: ''),
                    'created_at' => (string) ($row->created_at ?: ''),
                    'user_id' => $row->user_id ? (int) $row->user_id : null,
                    'username' => (string) ($row->username ?: ''),
                    'display_name' => (string) ($row->nickname ?: $row->username ?: 'Üye'),
                    'avatar' => $avatar,
                ],
            ];
        }

        arsort($cityCounts);
        $topCityName = key($cityCounts);
        $topCity = $topCityName ? ['name' => $topCityName, 'count' => $cityCounts[$topCityName]] : null;

        $payload = [
            'type' => 'FeatureCollection',
            'total' => count($features),
            'stats' => [
                'cities_count' => count($cityCounts),
                'total_photos' => $totalPhotos,
                'top_city' => $topCity,
            ],
            'features' => $features,
        ];

        if ($cacheFile !== null) {
            @file_put_contents($cacheFile, json_encode($payload, JSON_UNESCAPED_UNICODE));
        }

        return new JsonResponse($payload);
    }

    private function detectVehicleType(string $text): string
    {
        $t = mb_strtolower($text, 'UTF-8');
        if (preg_match('/\b(tır|tir|kamyon|çekici|cekici|scania|volvo\s*fh|volvo\s*fm|daf|xf|xg|actros|axor|arocs|f-max|fmax|ford\s*trucks|renault\s*range|t\s*evo|iveco\s*s-way|stralis|man\s*tgx|tgs|bmc\s*tuğra|tugra)\b/u', $t)) {
            return 'truck';
        }
        if (preg_match('/\b(tren|tramvay|metro|marmaray|yht|tcdd|izban|başkentray|baskentray|lokomotif|raylı|rayli|banliyö|banliyo)\b/u', $t)) {
            return 'train';
        }
        if (preg_match('/\b(uçak|ucak|airbus|boeing|havacılık|havacilik|thy|pegasus|sunexpress|ajet|helikopter)\b/u', $t)) {
            return 'plane';
        }
        if (preg_match('/\b(vapur|feribot|gemi|deniz\s*otobüsü|ido|budo|şehir\s*hatları|sehir\s*hatlari)\b/u', $t)) {
            return 'ship';
        }
        if (preg_match('/\b(otobüs|otobus|travego|tourismo|intouro|conecto|citaro|capacity|lion|coach|setra|neoplan|tourliner|starliner|cityliner|temsa|maraton|safir|prestij|avenue|otokar|kent|sultan|doruk|karsan|atak|jest|isuzu|novociti|citibus|turkuaz|bmc\s*procity|neocity|akıa|akia|güleryüz|guleryuz|cobra|iett|ego|eshot|burulaş|burulas|ulaşımpark|ulasimpark|havaist|minibüs|minibus|midibüs|midibus|sprinter|crafter|ducato)\b/u', $t)) {
            return 'bus';
        }
        return 'camera';
    }
}
