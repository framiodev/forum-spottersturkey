<?php

namespace Framio\UploadExif\Ai;

use GuzzleHttp\Client;
use Illuminate\Contracts\Cache\Repository as Cache;
use Illuminate\Database\ConnectionInterface;
use Throwable;

/**
 * Model referans görselleri: doğrulama sorusunda yapay zekâya "bu model böyle görünür" örnekleri.
 * Görseller 384 px'e küçültülüp önbellekte tutulur (her analizde yeniden indirilmez).
 */
class ModelRefs
{
    public const TABLE = 'framio_ai_model_refs';

    public function __construct(protected ConnectionInterface $db, protected Cache $cache, protected VisionAnalyzer $vision)
    {
    }

    public function available(): bool
    {
        return $this->db->getSchemaBuilder()->hasTable(self::TABLE);
    }

    /**
     * Kategoriye (ve varsa tespit edilen markaya) uyan referanslar: her modelden en çok 2 görsel, toplam en çok $max görsel.
     * @return array<int, array{label:string, b64:string, mime:string}>
     */
    public function forCategory(array $slugs, int $max = 10, ?string $brandHint = null): array
    {
        if (!$this->available()) return [];
        $this->maybeSyncFromForum();
        $rows = $this->db->table(self::TABLE)->orderByDesc('id')->limit(300)->get();
        $brandNorm = $brandHint ? mb_strtolower(trim($brandHint), 'UTF-8') : '';
        $pick = function (bool $filterBrand) use ($rows, $slugs, $brandNorm) {
            $per = [];
            $picked = [];
            foreach ($rows as $r) {
                $scope = array_filter(array_map('trim', explode(',', (string) $r->tag_slugs)));
                if ($scope && !array_intersect($scope, $slugs)) continue;
                if ($filterBrand && $brandNorm !== '' && mb_strtolower(trim((string) $r->brand), 'UTF-8') !== $brandNorm) continue;
                $key = mb_strtolower($r->brand . '|' . $r->model);
                if (($per[$key] ?? 0) >= 2) continue;
                $per[$key] = ($per[$key] ?? 0) + 1;
                $picked[] = $r;
            }
            return $picked;
        };
        $picked = $brandNorm !== '' ? $pick(true) : [];
        if (!$picked) $picked = $pick(false);
        $out = [];
        $client = new Client(['timeout' => 4, 'connect_timeout' => 2]);
        foreach ($picked as $r) {
            if (count($out) >= $max) break;
            $img = $this->image((string) $r->url, $client);
            if ($img) $out[] = ['label' => trim($r->brand . ' ' . $r->model) . ($r->note ? ' (' . $r->note . ')' : ''), 'b64' => $img, 'mime' => 'image/jpeg'];
        }

        return $out;
    }

    protected function image(string $url, Client $client): ?string
    {
        $key = 'framio_ai_ref_' . sha1($url);
        $hit = $this->cache->get($key);
        if (is_string($hit)) return $hit !== '' ? $hit : null;
        $b64 = '';
        try {
            $bytes = str_starts_with($url, '/') && is_file(public_path(ltrim($url, '/')))
                ? (string) file_get_contents(public_path(ltrim($url, '/')))
                : (string) $client->get($url)->getBody();
            [$small] = $this->vision->shrink($bytes, 'image/jpeg', 384, true);
            $b64 = base64_encode($small);
        } catch (Throwable $e) {
        }
        $this->cache->put($key, $b64, $b64 !== '' ? 60 * 60 * 24 * 7 : 600);

        return $b64 !== '' ? $b64 : null;
    }

    /** 12 saatte bir (veya tablo boşsa hemen) forumdaki künyeli gönderilerden sıfır API kotasıyla referans toplar */
    public function maybeSyncFromForum(): void
    {
        if (!$this->available()) return;
        $cacheKey = 'framio_ai_refs_autosync_v1';
        if ($this->cache->get($cacheKey) && $this->db->table(self::TABLE)->exists()) return;
        $this->cache->put($cacheKey, 1, 60 * 60 * 12);
        try {
            $this->syncFromForum();
        } catch (Throwable $e) {
        }
    }

    /** Forumdaki en çok paylaşılan marka/modellerin gerçek fotoğraflarını admin referans tablosuna otomatik ekler */
    public function syncFromForum(int $limit = 40): int
    {
        $schema = $this->db->getSchemaBuilder();
        if (!$this->available() || !$schema->hasTable('framio_seo_entities') || !$schema->hasTable(VisionSimilarity::TABLE)) {
            return 0;
        }
        $existing = [];
        foreach ($this->db->table(self::TABLE)->get(['brand', 'model']) as $r) {
            $existing[mb_strtolower(trim((string) $r->brand) . '|' . trim((string) $r->model), 'UTF-8')] = true;
        }

        $wrap = fn (string $c) => $this->db->getQueryGrammar()->wrap($c);
        $rows = $this->db->table('framio_seo_entities as em')
            ->join('framio_seo_entities as eb', function ($j) {
                $j->on('eb.post_id', '=', 'em.post_id')->where('eb.type', '=', 'brand');
            })
            ->join(VisionSimilarity::TABLE . ' as vi', 'vi.post_id', '=', 'em.post_id')
            ->where('em.type', '=', 'model')
            ->where('vi.image_url', 'like', 'http%')
            ->groupBy('eb.name', 'em.name')
            // Ham SQL'de tablo öneki kendiliğinden eklenmez: takma adlar grammar ile sarılır
            ->select('eb.name as brand', 'em.name as model')
            ->selectRaw('MAX(' . $wrap('vi.image_url') . ') as image_url, COUNT(DISTINCT ' . $wrap('em.post_id') . ') as cnt')
            ->orderByDesc('cnt')
            ->limit($limit * 2)
            ->get();

        $added = 0;
        $now = \Carbon\Carbon::now();
        foreach ($rows as $row) {
            if ($added >= $limit) break;
            $brand = trim((string) ($row->brand ?? ''));
            $model = trim((string) ($row->model ?? ''));
            $url = trim((string) ($row->image_url ?? ''));
            if ($brand === '' || $model === '' || $url === '') continue;
            if (stripos($model, $brand . ' ') === 0) {
                $model = trim(mb_substr($model, mb_strlen($brand)));
            }
            if ($model === '') continue;
            $key = mb_strtolower($brand . '|' . $model, 'UTF-8');
            if (isset($existing[$key])) continue;
            $existing[$key] = true;

            $this->db->table(self::TABLE)->insert([
                'brand' => mb_substr($brand, 0, 100),
                'model' => mb_substr($model, 0, 160),
                'tag_slugs' => null,
                'source' => 'forum',
                'url' => mb_substr($url, 0, 2000),
                'note' => 'Otomatik (forum)',
                'created_at' => $now,
            ]);
            $added++;
        }

        return $added;
    }
}
