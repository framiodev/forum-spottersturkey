<?php

namespace Framio\Mcp\Api\Controller;

use Flarum\Http\UrlGenerator;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\UploadExif\Ai\SmartPhotoLocator;
use Framio\UploadExif\Helpers\LocationGeocoder;
use GuzzleHttp\Client;
use Illuminate\Contracts\Cache\Repository as Cache;
use Illuminate\Database\ConnectionInterface;
use Laminas\Diactoros\Response\EmptyResponse;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class McpController implements RequestHandlerInterface
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected UrlGenerator $url,
        protected Cache $cache
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        if (strtoupper($request->getMethod()) === 'GET') {
            return new JsonResponse([
                'name' => 'framio-mcp',
                'protocol' => 'MCP Streamable HTTP (JSON-RPC 2.0)',
                'status' => 'ok',
            ]);
        }

        // Token doğrulaması (Authorization: Bearer <token>, X-MCP-Token veya ?token=)
        $expected = trim((string) $this->settings->get('framio-mcp.token', ''));
        if ($expected === '') {
            return new JsonResponse(['error' => 'MCP token admin panelden henuz tanimlanmamis.'], 403);
        }

        $provided = '';
        $authHeader = $request->getHeaderLine('Authorization');
        if (preg_match('/^Bearer\s+(.+)$/i', trim($authHeader), $m)) {
            $provided = trim($m[1]);
        } elseif ($request->getHeaderLine('X-MCP-Token') !== '') {
            $provided = trim($request->getHeaderLine('X-MCP-Token'));
        } else {
            $qp = $request->getQueryParams();
            if (!empty($qp['token'])) {
                $provided = trim((string) $qp['token']);
            }
        }

        if ($provided === '' || !hash_equals($expected, $provided)) {
            return new JsonResponse(['error' => 'Unauthorized MCP token.'], 401);
        }

        $rawBody = (string) $request->getBody();
        $payload = json_decode($rawBody, true);
        if (!is_array($payload)) {
            $payload = $request->getParsedBody();
        }
        if (!is_array($payload) || empty($payload['method'])) {
            return $this->rpcError(null, -32600, 'Invalid JSON-RPC request');
        }

        $id = $payload['id'] ?? null;
        $method = (string) $payload['method'];
        $params = is_array($payload['params'] ?? null) ? $payload['params'] : [];

        if ($method === 'notifications/initialized' || str_starts_with($method, 'notifications/')) {
            return new EmptyResponse(202);
        }

        if ($method === 'initialize') {
            return $this->rpcResult($id, [
                'protocolVersion' => '2025-03-26',
                'capabilities' => [
                    'tools' => new \stdClass(),
                ],
                'serverInfo' => [
                    'name' => 'framio-mcp',
                    'version' => '1.0.0',
                ],
            ]);
        }

        if ($method === 'ping') {
            return $this->rpcResult($id, new \stdClass());
        }

        if ($method === 'tools/list') {
            return $this->rpcResult($id, ['tools' => $this->toolDefinitions()]);
        }

        if ($method === 'tools/call') {
            $toolName = (string) ($params['name'] ?? '');
            $args = is_array($params['arguments'] ?? null) ? $params['arguments'] : [];

            try {
                $data = $this->executeTool($toolName, $args);
                return $this->rpcResult($id, [
                    'content' => [
                        [
                            'type' => 'text',
                            'text' => json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT),
                        ],
                    ],
                ]);
            } catch (\Throwable $e) {
                return $this->rpcResult($id, [
                    'isError' => true,
                    'content' => [
                        [
                            'type' => 'text',
                            'text' => 'Tool error: ' . $e->getMessage(),
                        ],
                    ],
                ]);
            }
        }

        return $this->rpcError($id, -32601, "Method not found: {$method}");
    }

    protected function toolDefinitions(): array
    {
        return [
            [
                'name' => 'list_unpinned_photos',
                'description' => 'Şehir merkezinde bekleyen (kunye/session) veya pinlenmemiş fotoğrafları önizleme URL ve gönderi linkleriyle listeler.',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => [
                        'city' => ['type' => 'string', 'description' => 'Opsiyonel şehir filtresi (örn: Ankara, İstanbul, Afyonkarahisar)'],
                        'source' => ['type' => 'string', 'description' => 'Opsiyonel kaynak filtresi: kunye, session veya all (varsayılan: kunye)'],
                        'limit' => ['type' => 'integer', 'description' => 'Maksimum kayıt sayısı (varsayılan: 20, en fazla: 100)'],
                        'offset' => ['type' => 'integer', 'description' => 'Sayfalama başlangıcı (varsayılan: 0)'],
                    ],
                ],
            ],
            [
                'name' => 'batch_update_locations',
                'description' => 'Belirtilen fotoğraf ID\'lerinin harita koordinatlarını topluca manual olarak günceller ve opsiyonel olarak aynı arka plandaki geçmiş kareleri otomatik eşler.',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => [
                        'items' => [
                            'type' => 'array',
                            'description' => 'Güncellenecek fotoğraf listesi',
                            'items' => [
                                'type' => 'object',
                                'properties' => [
                                    'id' => ['type' => 'integer'],
                                    'lat' => ['type' => 'number'],
                                    'lon' => ['type' => 'number'],
                                    'location_name' => ['type' => 'string'],
                                ],
                                'required' => ['id', 'lat', 'lon'],
                            ],
                        ],
                        'propagate' => ['type' => 'boolean', 'description' => 'Aynı arka plandaki geçmiş fotoğrafları otomatik güncelle (varsayılan: true)'],
                    ],
                    'required' => ['items'],
                ],
            ],
            [
                'name' => 'list_manual_pins',
                'description' => 'Doğrulanmış (manual/exif/ai) pinleri ve koordinatlarını listeler.',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => [
                        'source' => ['type' => 'string', 'description' => 'manual, exif, ai veya all (varsayılan: manual)'],
                        'city' => ['type' => 'string', 'description' => 'Opsiyonel şehir filtresi'],
                        'limit' => ['type' => 'integer', 'description' => 'Maksimum kayıt (varsayılan: 50, en fazla: 200)'],
                    ],
                ],
            ],
            [
                'name' => 'sync_from_sibling',
                'description' => 'Kardeş forumdaki doğrulanmış pinleri EXIF çekim saniyesine göre sıfır AI kotasıyla bu foruma eşler.',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => [
                        'sibling_url' => ['type' => 'string', 'description' => 'Kardeş forum adresi (örn: https://forum.spottersturkey.com veya https://forum.ulasimarsiv.com)'],
                    ],
                    'required' => ['sibling_url'],
                ],
            ],
            [
                'name' => 'get_map_stats',
                'description' => 'Forumun harita pin dağılımını (manual, exif, ai, scene, kunye, session) ve en yoğun şehirleri döndürür.',
                'inputSchema' => [
                    'type' => 'object',
                    'properties' => new \stdClass(),
                ],
            ],
        ];
    }

    protected function executeTool(string $name, array $args): array
    {
        return match ($name) {
            'list_unpinned_photos' => $this->toolListUnpinned($args),
            'batch_update_locations' => $this->toolBatchUpdate($args),
            'list_manual_pins' => $this->toolListManual($args),
            'sync_from_sibling' => $this->toolSyncFromSibling($args),
            'get_map_stats' => $this->toolGetMapStats(),
            default => throw new \InvalidArgumentException("Unknown tool: {$name}"),
        };
    }

    protected function toolListUnpinned(array $args): array
    {
        $city = trim((string) ($args['city'] ?? ''));
        $source = strtolower(trim((string) ($args['source'] ?? 'kunye')));
        $limit = max(1, min(100, (int) ($args['limit'] ?? 20)));
        $offset = max(0, (int) ($args['offset'] ?? 0));

        $q = $this->db->table('framio_media_images')
            ->orderByDesc('id');

        if ($source === 'all') {
            $q->where(function ($sub) {
                $sub->whereNull('location_source')
                    ->orWhereIn('location_source', ['kunye', 'session']);
            });
        } else {
            $q->where('location_source', $source);
        }

        if ($city !== '') {
            $q->where('location_name', 'like', '%' . $city . '%');
        }

        $rows = $q->offset($offset)->limit($limit)->get([
            'id', 'path', 'thumb_path', 'title', 'latitude', 'longitude', 'location_name', 'location_source', 'exif_data',
        ]);

        $postMap = $this->resolvePostUrls($rows->pluck('id')->all());
        $items = [];
        foreach ($rows as $r) {
            $exif = !empty($r->exif_data) ? json_decode((string) $r->exif_data, true) : [];
            $items[] = [
                'id' => (int) $r->id,
                'title' => (string) ($r->title ?: ''),
                'location_name' => (string) ($r->location_name ?: ''),
                'location_source' => (string) ($r->location_source ?: ''),
                'lat' => $r->latitude !== null ? (float) $r->latitude : null,
                'lon' => $r->longitude !== null ? (float) $r->longitude : null,
                'thumb_url' => (string) ($r->thumb_path ?: $r->path),
                'post_url' => $postMap[(int) $r->id] ?? null,
                'exif_date' => is_array($exif) ? ($exif['date'] ?? ($exif['DateTimeOriginal'] ?? null)) : null,
            ];
        }

        return ['count' => count($items), 'items' => $items];
    }

    protected function toolBatchUpdate(array $args): array
    {
        $items = is_array($args['items'] ?? null) ? $args['items'] : [];
        $propagate = array_key_exists('propagate', $args) ? (bool) $args['propagate'] : true;
        $locator = $propagate && class_exists(SmartPhotoLocator::class) ? resolve(SmartPhotoLocator::class) : null;

        $updated = 0;
        $propagatedTotal = 0;
        $results = [];

        foreach ($items as $it) {
            $id = (int) ($it['id'] ?? 0);
            $lat = isset($it['lat']) ? round((float) $it['lat'], 7) : null;
            $lon = isset($it['lon']) ? round((float) $it['lon'], 7) : null;
            $locName = isset($it['location_name']) ? trim((string) $it['location_name']) : null;

            if ($id <= 0 || $lat === null || $lon === null) {
                continue;
            }

            $row = $this->db->table('framio_media_images')->where('id', $id)->first(['id', 'exif_data', 'location_name']);
            if (!$row) {
                continue;
            }

            $exif = !empty($row->exif_data) ? json_decode((string) $row->exif_data, true) : [];
            if (!is_array($exif)) $exif = [];
            $exif['lat'] = $lat;
            $exif['lon'] = $lon;

            $finalName = ($locName !== null && $locName !== '') ? mb_substr($locName, 0, 255) : (string) ($row->location_name ?: '');

            $this->db->table('framio_media_images')
                ->where('id', $id)
                ->update([
                    'latitude' => $lat,
                    'longitude' => $lon,
                    'location_name' => $finalName,
                    'location_source' => 'manual',
                    'exif_data' => json_encode($exif),
                ]);

            $updated++;
            $propCount = 0;
            if ($locator) {
                try {
                    $propCount = $locator->propagateManualPin($id, $lat, $lon, $finalName);
                    $propagatedTotal += $propCount;
                } catch (\Throwable $e) {}
            }

            $results[] = [
                'id' => $id,
                'lat' => $lat,
                'lon' => $lon,
                'location_name' => $finalName,
                'propagated' => $propCount,
            ];
        }

        return [
            'updated' => $updated,
            'propagated_total' => $propagatedTotal,
            'results' => $results,
        ];
    }

    protected function toolListManual(array $args): array
    {
        $source = strtolower(trim((string) ($args['source'] ?? 'manual')));
        $city = trim((string) ($args['city'] ?? ''));
        $limit = max(1, min(200, (int) ($args['limit'] ?? 50)));

        $q = $this->db->table('framio_media_images')
            ->whereNotNull('latitude')
            ->whereNotNull('longitude')
            ->orderByDesc('id');

        if ($source === 'all') {
            $q->whereIn('location_source', ['manual', 'exif', 'ai']);
        } else {
            $q->where('location_source', $source);
        }

        if ($city !== '') {
            $q->where('location_name', 'like', '%' . $city . '%');
        }

        $rows = $q->limit($limit)->get(['id', 'latitude', 'longitude', 'location_name', 'location_source']);
        $postMap = $this->resolvePostUrls($rows->pluck('id')->all());

        $items = [];
        foreach ($rows as $r) {
            $items[] = [
                'id' => (int) $r->id,
                'location_source' => (string) $r->location_source,
                'location_name' => (string) ($r->location_name ?: ''),
                'lat' => (float) $r->latitude,
                'lon' => (float) $r->longitude,
                'post_url' => $postMap[(int) $r->id] ?? null,
            ];
        }

        return ['count' => count($items), 'items' => $items];
    }

    protected function toolSyncFromSibling(array $args): array
    {
        $siblingUrl = rtrim(trim((string) ($args['sibling_url'] ?? '')), '/');
        if ($siblingUrl === '' || !preg_match('#^https?://#i', $siblingUrl)) {
            throw new \InvalidArgumentException('Geçerli bir sibling_url gerekli.');
        }

        $http = new Client(['timeout' => 30]);
        $resp = $http->get($siblingUrl . '/api/framio-media/map?verified_only=1&limit=1500', [
            'headers' => ['User-Agent' => 'FramioMcpSync/1.0'],
        ]);
        $json = json_decode((string) $resp->getBody(), true);
        $features = is_array($json['features'] ?? null) ? $json['features'] : [];

        $byDate = [];
        foreach ($features as $feat) {
            $p = $feat['properties'] ?? [];
            $src = (string) ($p['location_source'] ?? '');
            if (!in_array($src, ['manual', 'exif', 'ai'], true)) continue;
            $rLat = isset($p['raw_lat']) ? (float) $p['raw_lat'] : (float) ($feat['geometry']['coordinates'][1] ?? 0);
            $rLon = isset($p['raw_lon']) ? (float) $p['raw_lon'] : (float) ($feat['geometry']['coordinates'][0] ?? 0);
            if (!$rLat || !$rLon || (class_exists(LocationGeocoder::class) && LocationGeocoder::isGenericCityCenter($rLat, $rLon))) {
                continue;
            }
            $dt = trim((string) ($p['exif_date'] ?? ''));
            if ($dt === '') continue;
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

        return ['synced' => $synced, 'reference_pool' => count($byDate)];
    }

    protected function toolGetMapStats(): array
    {
        $bySource = $this->db->table('framio_media_images')
            ->whereNotNull('latitude')
            ->selectRaw('COALESCE(location_source, "null") as src, COUNT(*) as cnt')
            ->groupBy('src')
            ->pluck('cnt', 'src')
            ->all();

        $topUnpinned = $this->db->table('framio_media_images')
            ->whereIn('location_source', ['kunye', 'session'])
            ->whereNotNull('location_name')
            ->where('location_name', '!=', '')
            ->selectRaw('location_name, COUNT(*) as cnt')
            ->groupBy('location_name')
            ->orderByDesc('cnt')
            ->limit(10)
            ->pluck('cnt', 'location_name')
            ->all();

        return [
            'by_source' => $bySource,
            'top_unpinned_cities' => $topUnpinned,
        ];
    }

    protected function resolvePostUrls(array $imageIds): array
    {
        if (empty($imageIds)) return [];
        $baseUrl = rtrim($this->url->to('forum')->base(), '/');
        $map = [];
        foreach (array_chunk($imageIds, 50) as $chunk) {
            $posts = $this->db->table('posts')
                ->where('type', 'comment')
                ->whereNotNull('content')
                ->where(function ($q) use ($chunk) {
                    foreach ($chunk as $id) {
                        $q->orWhere('content', 'like', '%id=' . (int) $id . '%')
                          ->orWhere('content', 'like', '%id="' . (int) $id . '"%');
                    }
                })
                ->get(['discussion_id', 'number', 'content']);

            foreach ($posts as $p) {
                if (preg_match_all('/\bid=["\']?(\d+)["\']?/i', (string) $p->content, $m)) {
                    $url = $baseUrl . '/d/' . (int) $p->discussion_id . '/' . (int) $p->number;
                    foreach ($m[1] as $mid) {
                        $mid = (int) $mid;
                        if (!isset($map[$mid])) {
                            $map[$mid] = $url;
                        }
                    }
                }
            }
        }
        return $map;
    }

    protected function rpcResult($id, $result): JsonResponse
    {
        return new JsonResponse([
            'jsonrpc' => '2.0',
            'id' => $id,
            'result' => $result,
        ]);
    }

    protected function rpcError($id, int $code, string $message): JsonResponse
    {
        return new JsonResponse([
            'jsonrpc' => '2.0',
            'id' => $id,
            'error' => [
                'code' => $code,
                'message' => $message,
            ],
        ], 400);
    }
}
