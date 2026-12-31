<?php

namespace Framio\CustomHomepage\Support;

use Carbon\Carbon;
use Flarum\Post\CommentPost;
use Flarum\Post\Post;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\Guest;
use Flarum\User\User;
use Illuminate\Contracts\Cache\Repository as Cache;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Database\Query\Builder;

/**
 * Keşfet sayfası (Jetphotos / Buslife tarzı): Günün Fotoğrafı, en popülerler,
 * son eklenenler, koleksiyonlar (araç sayfaları), fotoğrafçılar ve ekipman.
 *
 * Popülerlik puanı = görüntülenme × w_views + beğeni × w_likes + tepki × w_reactions
 * (ağırlıklar admin'den). Sonuçlar önbellekte tutulur.
 */
class Explore
{
    public const P = 'framio-custom-homepage.explore_';
    public const CACHE_INDEX = 'framio_explore_keys';

    public function __construct(
        protected ConnectionInterface $db,
        protected Cache $cache,
        protected SettingsRepositoryInterface $settings,
        protected GalleryPosts $gallery
    ) {
    }

    public function setting(string $key, $default = null)
    {
        $v = $this->settings->get(self::P . $key);

        return ($v === null || $v === '') ? $default : $v;
    }

    protected function weights(): array
    {
        return [
            'views' => (float) $this->setting('w_views', 1),
            'likes' => (float) $this->setting('w_likes', 10),
            'reactions' => (float) $this->setting('w_reactions', 5),
        ];
    }

    /** Günün Fotoğrafı gece 00.00'da yerel saate göre (varsayılan Türkiye) değişir */
    public function now(): Carbon
    {
        return Carbon::now((string) $this->setting('timezone', 'Europe/Istanbul'));
    }

    public function cacheMinutes(): int
    {
        return max(1, (int) $this->setting('cache_minutes', 15));
    }

    protected function remember(string $key, callable $fn)
    {
        $key = 'framio_explore_' . $key;
        $keys = (array) $this->cache->get(self::CACHE_INDEX, []);
        if (!in_array($key, $keys, true)) {
            $keys[] = $key;
            $this->cache->forever(self::CACHE_INDEX, $keys);
        }

        return $this->cache->remember($key, $this->cacheMinutes() * 60, $fn);
    }

    public function flush(): void
    {
        foreach ((array) $this->cache->get(self::CACHE_INDEX, []) as $key) {
            $this->cache->forget($key);
        }
        $this->cache->forget(self::CACHE_INDEX);
    }

    protected function hasTable(string $t): bool
    {
        static $c = [];

        return $c[$t] ??= $this->db->getSchemaBuilder()->hasTable($t);
    }

    /** Misafirin görebildiği görselli yorum mesajları */
    public function imagePosts()
    {
        return Post::whereVisibleTo(new Guest())
            ->where('posts.type', 'comment')
            ->whereNull('posts.hidden_at')
            ->where(function ($q) {
                foreach ($this->gallery->imagePatterns() as $p) {
                    $q->orWhere('posts.content', 'like', $p);
                }
            });
    }

    /**
     * Bütün forumdan seçilen vitrin fotoğrafları. "Kategori İçi Galeri" istisnalarında konu listesiyle açılan ve
     * galerisi diğer sekmelerde kapalı olan kategorilerde (Genel, Forum Hakkında) konuların açılış mesajı girmez: logo ve
     * örnek görseller orada. Aynı yerdeki fuar konusunun fotoğraflı cevapları girer.
     */
    protected function vehiclePosts()
    {
        $rules = json_decode((string) $this->settings->get('framio-custom-homepage.tag_gallery_overrides'), true) ?: [];
        $skip = array_keys(array_filter($rules, fn ($r) => ($r['override_active'] ?? '') === '1'
            && ($r['default_sort'] ?? '') === 'default' && ($r['other_tabs_active'] ?? '') === '0'));

        return $this->imagePosts()->when($skip, fn ($q) => $q->where(fn ($w) => $w
            ->where('posts.number', '>', 1)
            ->orWhereDoesntHave('discussion.tags', fn ($t) => $t->whereIn('slug', $skip))));
    }

    /** Dönem başlangıcı: day/week/month/year/all */
    public function since(string $period): ?Carbon
    {
        return match ($period) {
            'day' => Carbon::now()->subDay(),
            'week' => Carbon::now()->subWeek(),
            'month' => Carbon::now()->subMonth(),
            'year' => Carbon::now()->subYear(),
            default => null,
        };
    }

    /**
     * Mesaj başına popülerlik puanı.
     *
     * @return array<int, float> post_id => puan (büyükten küçüğe)
     */
    public function scores(?Carbon $from, ?Carbon $to = null, int $limit = 200): array
    {
        $w = $this->weights();
        $scores = [];
        $add = function (iterable $rows, float $weight) use (&$scores) {
            foreach ($rows as $r) {
                $scores[(int) $r->post_id] = ($scores[(int) $r->post_id] ?? 0) + $weight * (int) $r->n;
            }
        };

        // Görüntülenme: dönemliyse günlük kayıttan, tüm zamanlar için toplam sayaçtan
        if ($from && $this->hasTable('framio_view_log')) {
            $q = $this->db->table('framio_view_log')->where('post_id', '>', 0)->where('viewed_on', '>=', $from->toDateString());
            if ($to) $q->where('viewed_on', '<', $to->toDateString());
            $add($q->groupBy('post_id')->selectRaw('post_id, COUNT(*) as n')->get(), $w['views']);
        } elseif (!$from) {
            if ($this->hasTable('framio_post_views')) {
                $add($this->db->table('framio_post_views')->selectRaw('post_id, views as n')->get(), $w['views']);
            }
            // Mesaj başına sayım yeni; eski görüntülenmeler konu sayacında. Konunun
            // görüntülenmesini içindeki fotoğraflı mesajlara eşit paylaştır.
            $add($this->discussionViewShares(), $w['views']);
        }

        foreach (['post_likes' => 'likes', 'post_reactions' => 'reactions'] as $table => $key) {
            if (!$this->hasTable($table)) continue;
            $q = $this->db->table($table)->groupBy('post_id')->selectRaw('post_id, COUNT(*) as n');
            if ($from) $q->where('created_at', '>=', $from);
            if ($to) $q->where('created_at', '<', $to);
            $add($q->get(), $w[$key]);
        }

        if (!$scores) {
            return [];
        }

        // Yalnızca görselli ve herkese açık mesajlar
        $visible = $this->imagePosts()->whereIn('posts.id', array_keys($scores))->pluck('posts.id')->all();
        $scores = array_intersect_key($scores, array_flip($visible));
        arsort($scores);

        return array_slice($scores, 0, $limit, true);
    }

    /** Konu görüntülenmesinin, konudaki fotoğraflı mesaj başına payı */
    protected function discussionViewShares(): array
    {
        if (!$this->db->getSchemaBuilder()->hasColumn('discussions', 'view_count')) {
            return [];
        }
        $rows = $this->imagePosts()->join('discussions as dv', 'dv.id', '=', 'posts.discussion_id')
            ->where('dv.view_count', '>', 0)
            ->select('posts.id', 'posts.discussion_id', 'dv.view_count')->get();
        $per = $rows->countBy('discussion_id');

        return $rows->map(fn ($r) => (object) ['post_id' => $r->id, 'n' => (int) floor($r->view_count / max(1, $per[$r->discussion_id]))])->all();
    }

    /** @return int[] Dönemin en popüler görselli mesajları */
    public function popularIds(string $period, int $limit = 24): array
    {
        return $this->remember('popular_' . $period . '_' . $limit, function () use ($period, $limit) {
            $ids = array_keys($this->scores($this->since($period), null, $limit));
            // Puanlı mesaj azsa listeyi son eklenenlerle tamamla (sayfa boş kalmasın)
            if (count($ids) < $limit) {
                // Dönem içinde paylaşılmış fotoğraflar, tüm zamanların puanına göre
                $since = $this->since($period);
                $pool = $this->imagePosts()->whereNotIn('posts.id', $ids ?: [0])
                    ->when($since, fn ($q) => $q->where('posts.created_at', '>=', $since))
                    ->pluck('posts.id')->all();
                $all = $period === 'all' ? [] : $this->scores(null, null, 100000);
                usort($pool, fn ($a, $b) => (($all[$b] ?? 0) <=> ($all[$a] ?? 0)) ?: $b <=> $a);
                $ids = array_merge($ids, array_slice($pool, 0, $limit - count($ids)));
            }

            return $ids;
        });
    }

    // ── GÜNÜN FOTOĞRAFI ──────────────────────────────────────────────────────

    /**
     * Bugünün fotoğrafı. Her gün 00.00'da önceki 24 saatin (dün) en yüksek puanlı
     * fotoğrafı otomatik seçilir ve gün boyu kalır. Admin o gün için elle seçebilir.
     * Son 30 günde seçilmiş fotoğraflar tekrar seçilmez.
     *
     * @return array{post_id:?int, date:string, source:string, score:float}
     */
    public function potd(): array
    {
        $today = $this->now()->toDateString();

        $manual = json_decode((string) $this->setting('potd_manual', '{}'), true) ?: [];
        if (($manual['date'] ?? '') === $today && !empty($manual['post_id'])) {
            return ['post_id' => (int) $manual['post_id'], 'date' => $today, 'source' => 'manual', 'score' => 0];
        }

        $auto = json_decode((string) $this->setting('potd_auto', '{}'), true) ?: [];
        if (($auto['date'] ?? '') === $today && !empty($auto['post_id'])) {
            return ['post_id' => (int) $auto['post_id'], 'date' => $today, 'source' => 'auto', 'score' => (float) ($auto['score'] ?? 0)];
        }

        [$postId, $score] = $this->pickAuto();
        $this->settings->set(self::P . 'potd_auto', json_encode(['date' => $today, 'post_id' => $postId, 'score' => $score]));
        if ($postId) {
            $history = array_slice(array_values(array_filter((array) json_decode((string) $this->setting('potd_history', '[]'), true))), -1500); // "Günün fotoğrafı" rozeti bu geçmişten sayar
            $history[] = ['date' => $today, 'post_id' => $postId];
            $this->settings->set(self::P . 'potd_history', json_encode($history));
        }

        return ['post_id' => $postId, 'date' => $today, 'source' => 'auto', 'score' => $score];
    }

    /** @return array{0:?int, 1:float} */
    protected function pickAuto(): array
    {
        $recent = array_column((array) json_decode((string) $this->setting('potd_history', '[]'), true), 'post_id');
        $recent = array_slice($recent, -30);

        $todayStart = $this->now()->startOfDay();
        // Önce dün (00.00–24.00); boşsa son 7 gün; o da boşsa en yeni fotoğraf
        foreach ([[$todayStart->copy()->subDay(), $todayStart], [$todayStart->copy()->subWeek(), $todayStart]] as [$from, $to]) {
            foreach ($this->scores($from, $to, 50) as $id => $score) {
                if (!in_array($id, $recent)) {
                    return [(int) $id, (float) $score];
                }
            }
        }

        $id = $this->imagePosts()->whereNotIn('posts.id', $recent ?: [0])->orderByDesc('posts.created_at')->value('posts.id');

        return [$id ? (int) $id : null, 0.0];
    }

    /**
     * Geçmiş yıllarda tam bugün paylaşılan fotoğraflar. O gün paylaşım yoksa boş döner ve bölüm hiç çıkmaz.
     *
     * @return array{ids:int[]}
     */
    public function onThisDay(int $limit = 4): array
    {
        $today = $this->now();

        return $this->remember("past_{$today->toDateString()}_{$limit}", fn () => [
            'ids' => $this->imagePosts()
                ->whereNotIn('posts.id', $this->gallery->autoCollectTargetIds() ?: [0])
                ->where(function ($w) use ($today) {
                    for ($y = 1; $y <= 10; $y++) {
                        $d = $today->copy()->subYearsNoOverflow($y);
                        $w->orWhereBetween('posts.created_at', [$d->copy()->startOfDay()->utc(), $d->copy()->endOfDay()->utc()]);
                    }
                })
                ->orderByDesc('posts.created_at')
                ->limit($limit)
                ->pluck('posts.id')
                ->all(),
        ]);
    }

    // ── KAPAK ŞERİDİ ─────────────────────────────────────────────────────────

    /**
     * Ana sayfa, kategori ve Galeri'nin üstündeki şerit: dünün en çok görüntülenen fotoğrafları.
     * Her gece 00.00'da (yerel saat) kendiliğinden değişir, gün boyu sabit kalır; zamanlanmış görev gerekmez.
     * Ana sayfada admin'in o güne elle seçtiği Günün Fotoğrafı ilk sıraya sabitlenir.
     *
     * @return int[]
     */
    public function covers(string $tag = '', int $limit = 12): array
    {
        $now = $this->now();
        $day = $now->toDateString();
        $key = 'framio_covers_' . $day . '_' . md5($tag . '|' . $limit);

        $ids = $this->cache->get($key);
        if (!is_array($ids)) {
            $ids = $this->pickCovers($tag, $limit);
            // Yeni açılan kategoride liste gün içinde dolabilsin
            if (count($ids) === $limit) {
                $this->cache->put($key, $ids, max(60, (int) abs($now->diffInSeconds($now->copy()->endOfDay()))));
            }
        }

        if ($tag === '') {
            $manual = json_decode((string) $this->setting('potd_manual', '{}'), true) ?: [];
            if (($manual['date'] ?? '') === $day && !empty($manual['post_id'])) {
                $ids = array_slice(array_values(array_unique(array_merge([(int) $manual['post_id']], $ids))), 0, $limit);
            }
        }

        // Gün içinde silinen ya da gizlenen mesaj şeritten düşer
        $visible = $ids ? array_flip($this->imagePosts()->whereIn('posts.id', $ids)->pluck('posts.id')->all()) : [];

        return array_values(array_filter($ids, fn ($id) => isset($visible[$id])));
    }

    /** @return int[] */
    protected function pickCovers(string $tag, int $limit): array
    {
        $end = $this->now()->startOfDay();
        $pool = $tag === '' ? $this->vehiclePosts() : $this->whereScope($this->imagePosts(), $tag);
        // Otomatik toplama konularındaki kopyalar aynı fotoğrafı iki kez göstermesin
        $pool = array_diff_key(array_flip($pool->pluck('posts.id')->all()), array_flip($this->gallery->autoCollectTargetIds()));
        if (!$pool) return [];

        $picked = [];
        $add = function (array $ids) use (&$picked, $limit) {
            foreach ($ids as $id) {
                if (count($picked) >= $limit) return;
                $picked[$id] = (int) $id;
            }
        };
        // Geniş dönemlerin sıralaması günden güne değişmez: öndekiler içinden her gün başka bir karışım
        $daily = function (array $ids) use ($end, $tag) {
            $ids = array_slice($ids, 0, 40);
            usort($ids, fn ($a, $b) => crc32($end->toDateString() . $tag . $a) <=> crc32($end->toDateString() . $tag . $b));

            return $ids;
        };

        if ($this->hasTable('framio_view_log')) {
            foreach (['subDay', 'subWeek', 'subMonth'] as $i => $back) {
                if (count($picked) >= $limit) break;
                $ids = $this->db->table('framio_view_log')->where('post_id', '>', 0)
                    ->where('viewed_on', '>=', $end->copy()->$back()->toDateString())
                    ->where('viewed_on', '<', $end->toDateString())
                    ->groupBy('post_id')->orderByRaw('COUNT(*) DESC')->orderByDesc('post_id')->pluck('post_id')->all();
                $ids = array_values(array_filter($ids, fn ($id) => isset($pool[$id])));
                $add($i === 0 ? $ids : $daily($ids));
            }
        }

        if (count($picked) < $limit) {
            $add($daily($this->byTotalViews($pool)));
        }

        if (count($picked) < $limit) {
            $newest = array_keys($pool);
            rsort($newest);
            $add($daily($newest));
        }

        return array_values($picked);
    }

    /**
     * Mesajları tüm zamanların görüntülenmesine göre sıralar: mesaj sayacı + konu görüntülenmesinin fotoğraf başına payı.
     *
     * @param array<int, mixed> $pool anahtarları mesaj kimliği
     * @return int[] hiç görüntülenmeyen mesajlar yer almaz
     */
    protected function byTotalViews(array $pool): array
    {
        $total = [];
        $rows = $this->hasTable('framio_post_views') ? $this->db->table('framio_post_views')->selectRaw('post_id, views as n')->get()->all() : [];
        foreach (array_merge($rows, $this->discussionViewShares()) as $r) {
            if (isset($pool[$r->post_id]) && $r->n > 0) $total[(int) $r->post_id] = ($total[(int) $r->post_id] ?? 0) + (int) $r->n;
        }
        arsort($total);

        return array_keys($total);
    }

    /** "En çok görüntülenenler": Galeri'de bütün forum, kategoride o kategori @return int[] */
    public function mostViewed(string $tag = '', int $limit = 45): array
    {
        return $this->remember('most_viewed_' . md5($tag) . '_' . $limit, function () use ($tag, $limit) {
            $posts = $tag === '' ? $this->vehiclePosts() : $this->whereTag($this->imagePosts(), $tag);
            $pool = array_diff_key(array_flip($posts->pluck('posts.id')->all()), array_flip($this->gallery->autoCollectTargetIds()));

            return array_slice($this->byTotalViews($pool), 0, $limit);
        });
    }

    /** Admin paneli: bugünün seçimi + dünün aday listesi */
    public function potdCandidates(int $limit = 12): array
    {
        $todayStart = $this->now()->startOfDay();
        $scores = $this->scores($todayStart->copy()->subDay(), $todayStart, $limit);
        if (count($scores) < $limit) {
            $scores += $this->scores($todayStart->copy()->subWeek(), $todayStart, $limit);
        }

        return array_slice($scores, 0, $limit, true);
    }

    public function setManual(?int $postId): void
    {
        $this->settings->set(self::P . 'potd_manual', json_encode($postId ? ['date' => $this->now()->toDateString(), 'post_id' => $postId] : []));
        $this->flush();
    }

    // ── KOLEKSİYONLAR / FOTOĞRAFÇILAR / EKİPMAN ──────────────────────────────

    protected const HUB_PATH = ['brand' => 'marka', 'model' => 'model', 'company' => 'firma', 'plate' => 'plaka', 'city' => 'sehir', 'year' => 'yil', 'place' => 'yer'];

    /** @return array<int, array{type:string,name:string,slug:string,path:string,count:int,image:?string}> */
    public function collections(string $type, int $days = 30, int $limit = 12, string $order = 'count'): array
    {
        if (!$this->hasTable('framio_seo_entities') || !isset(self::HUB_PATH[$type])) {
            return [];
        }

        return $this->remember("coll_{$type}_{$days}_{$limit}_{$order}", function () use ($type, $days, $limit, $order) {
            $q = $this->db->table('framio_seo_entities')->where('type', $type)
                ->groupBy('slug')
                ->selectRaw('slug, MAX(name) as name, COUNT(DISTINCT post_id) as n, MAX(posted_at) as last, MAX(image_url) as image');
            if ($days > 0) {
                $q->where('posted_at', '>=', Carbon::now()->subDays($days));
            }
            $q->when($order === 'new', fn (Builder $b) => $b->orderByDesc('last'), fn (Builder $b) => $b->orderByDesc('n'));

            return $q->limit($limit)->get()->map(fn ($r) => [
                'type' => $type,
                'name' => (string) $r->name,
                'slug' => (string) $r->slug,
                'path' => '/arac/' . self::HUB_PATH[$type] . '/' . $r->slug,
                'count' => (int) $r->n,
                // Kart küçük görünür: tam boy (~1 MB) yerine görsel sunucusunun 480 px sürümü (~25 KB, önceden üretilmiş)
                'image' => $r->image ? (str_contains($r->image, '?') || !preg_match('#^https?://#', $r->image) ? $r->image : $r->image . '?w=480') : null,
            ])->all();
        });
    }

    /**
     * Sağ sütun: son 30 günün en çok paylaşan üç üyesi; o dönemde paylaşım yoksa bütün zamanlar.
     *
     * @return array{month:bool, list:array<int, array{id:int, username:string, displayName:string, avatarUrl:?string, photos:int}>}
     */
    public function topPhotographers(): array
    {
        $month = $this->remember('photographers_has_month', fn () => (int) $this->vehiclePosts()->where('posts.created_at', '>=', Carbon::now()->subDays(30))->whereNotNull('posts.user_id')->exists()) === 1;
        $list = array_map(fn ($p) => array_intersect_key($p, array_flip(['id', 'username', 'displayName', 'avatarUrl', 'photos'])), $this->photographers($month ? 30 : 0, 6));
        usort($list, fn ($a, $b) => $b['photos'] <=> $a['photos']);

        return ['month' => $month, 'list' => array_slice($list, 0, 3)];
    }

    /** Ayın en aktif fotoğrafçıları (fotoğraflı mesaj sayısı + aldığı beğeniler) */
    public function photographers(int $days = 30, int $limit = 8): array
    {
        return $this->remember("photographers_{$days}_{$limit}", function () use ($days, $limit) {
            $since = $days > 0 ? Carbon::now()->subDays($days) : Carbon::create(2000);
            $rows = $this->vehiclePosts()->where('posts.created_at', '>=', $since)->whereNotNull('posts.user_id')
                ->groupBy('posts.user_id')->select('posts.user_id')->selectRaw('COUNT(*) as n')
                ->orderByDesc('n')->limit($limit * 2)->get();
            if ($rows->isEmpty()) {
                return $days > 0 ? $this->photographers(0, $limit) : [];
            }

            $likes = [];
            if ($this->hasTable('post_likes')) {
                $likes = $this->db->table('post_likes')->join('posts', 'posts.id', '=', 'post_likes.post_id')
                    ->whereIn('posts.user_id', $rows->pluck('user_id')->all())->where('post_likes.created_at', '>=', $since)
                    ->groupBy('posts.user_id')->select('posts.user_id')->selectRaw('COUNT(*) as n')->pluck('n', 'user_id')->all();
            }

            $users = User::whereIn('id', $rows->pluck('user_id')->all())->get()->keyBy('id');
            $list = [];
            foreach ($rows as $r) {
                $u = $users->get($r->user_id);
                if (!$u) continue;
                $list[] = [
                    'id' => (int) $u->id,
                    'username' => $u->username,
                    'displayName' => $u->display_name,
                    'avatarUrl' => $u->avatar_url,
                    'photos' => (int) $r->n,
                    'likes' => (int) ($likes[$u->id] ?? 0),
                    'postIds' => $this->vehiclePosts()->where('posts.user_id', $u->id)->orderByDesc('posts.created_at')->limit(3)->pluck('posts.id')->all(),
                ];
            }
            usort($list, fn ($a, $b) => ($b['photos'] + $b['likes'] / 5) <=> ($a['photos'] + $a['likes'] / 5));

            return array_slice($list, 0, $limit);
        });
    }

    /** EXIF'ten görünen kamera ve lens adı; bilinmiyorsa boş @return array{0:string, 1:string} */
    protected function gearNames(array $exif): array
    {
        $make = trim((string) ($exif['make'] ?? ''));
        $model = trim((string) ($exif['model'] ?? ''));
        $lens = trim((string) ($exif['lens'] ?? ''));

        // "Canon Canon EOS R6" gibi tekrarları sadeleştir
        return [$make !== '' && stripos($model, $make) === 0 ? $model : trim($make . ' ' . $model), $lens === '-' ? '' : $lens];
    }

    /**
     * Hangi mesajda hangi kamera ve lensle çekilmiş fotoğraf var. Görsel, mesajdaki kimliğinden; kimliksiz eski
     * mesajlarda dosya adından bulunur.
     *
     * @return array{camera: array<string, int[]>, lens: array<string, int[]>}
     */
    protected function gearPosts(): array
    {
        $out = ['camera' => [], 'lens' => []];
        if (!$this->hasTable('framio_media_images')) return $out;

        return $this->remember('gear_posts', function () use ($out) {
            $file = fn (string $url) => preg_replace('/^thumb_/', '', rawurldecode(basename(strtok($url, '?'))));
            $gear = [];
            $byFile = [];
            foreach ($this->db->table('framio_media_images')->whereNotNull('exif_data')->get(['id', 'path', 'exif_data']) as $r) {
                $exif = json_decode((string) $r->exif_data, true);
                if (!is_array($exif)) continue;
                $names = $this->gearNames($exif);
                if ($names === ['', '']) continue;
                $gear[(int) $r->id] = $names;
                $byFile[$file((string) $r->path)] = (int) $r->id;
            }

            foreach ($this->imagePosts()->select(['posts.id', 'posts.content'])->toBase()->cursor() as $post) {
                preg_match_all('/<SPOTTER-IMAGE\b[^>]*>/i', (string) $post->content, $tags);
                foreach ($tags[0] as $tag) {
                    $id = preg_match('/\bid="(\d+)"/', $tag, $m) ? (int) $m[1] : 0;
                    if (!isset($gear[$id]) && preg_match('/\burl="([^"]+)"/', $tag, $m)) {
                        $id = $byFile[$file(html_entity_decode($m[1]))] ?? 0;
                    }
                    if (!isset($gear[$id])) continue;
                    foreach (['camera', 'lens'] as $i => $kind) {
                        if ($gear[$id][$i] !== '') $out[$kind][$gear[$id][$i]][(int) $post->id] = (int) $post->id;
                    }
                }
            }

            return array_map(fn ($names) => array_map('array_values', $names), $out);
        });
    }

    /** En çok kullanılan kameralar ve lensler (EXIF) */
    public function equipment(int $limit = 8): array
    {
        if (!$this->hasTable('framio_media_images')) return ['cameras' => [], 'lenses' => []];

        return $this->remember("equipment_{$limit}", function () use ($limit) {
            $cameras = $lenses = [];
            $this->db->table('framio_media_images')->whereNotNull('exif_data')->orderBy('id')
                ->chunk(1000, function ($rows) use (&$cameras, &$lenses) {
                    foreach ($rows as $r) {
                        $e = json_decode((string) $r->exif_data, true);
                        if (!is_array($e)) continue;
                        [$cam, $lens] = $this->gearNames($e);
                        if ($cam !== '') $cameras[$cam] = ($cameras[$cam] ?? 0) + 1;
                        if ($lens !== '') $lenses[$lens] = ($lenses[$lens] ?? 0) + 1;
                    }
                });
            arsort($cameras);
            arsort($lenses);
            $fmt = fn ($arr) => array_map(fn ($k, $v) => ['name' => $k, 'count' => $v], array_keys($arr), array_values($arr));

            return ['cameras' => array_slice($fmt($cameras), 0, $limit), 'lenses' => array_slice($fmt($lenses), 0, $limit)];
        });
    }

    /**
     * Son eklenenler, filtreli: bölüm (etiket), marka/model/firma/şehir/yıl (araç tablosu).
     *
     * @return int[]
     */
    public function recentIds(array $filter, int $offset = 0, int $limit = 24): array
    {
        $q = $this->imagePosts();
        if (!empty($filter['tag'])) {
            $this->whereTag($q, (string) $filter['tag']);
        }
        foreach (['brand', 'model', 'company', 'city', 'year', 'plate'] as $type) {
            if (!empty($filter[$type]) && $this->hasTable('framio_seo_entities')) {
                $slug = (string) $filter[$type];
                $q->whereIn('posts.id', fn ($s) => $s->select('post_id')->from('framio_seo_entities')->where('type', $type)->where('slug', $slug));
            }
        }

        return $q->orderByDesc('posts.created_at')->offset($offset)->limit($limit)->pluck('posts.id')->all();
    }

    /** Karşılama alanının kapsamı: kategori kısa adı, araç sayfası ('@brand/man'), konu ('@topic/132') ya da üye ('@user/1') */
    protected function whereScope($q, string $scope)
    {
        if (!preg_match('~^@([a-z]+)/(.+)$~', $scope, $m)) return $this->whereTag($q, $scope);
        if ($m[1] === 'topic') return $q->where('posts.discussion_id', (int) $m[2]);
        if ($m[1] === 'user') return $q->where('posts.user_id', (int) $m[2]);
        if (!$this->hasTable('framio_seo_entities')) return $q->whereRaw('1 = 0');

        return $q->whereIn('posts.id', fn ($s) => $s->select('post_id')->from('framio_seo_entities')->where('type', $m[1])->where('slug', $m[2]));
    }

    protected function whereTag($q, string $tag)
    {
        return $q->whereHas('discussion.tags', fn ($t) => $t->where('slug', $tag)->orWhereIn('parent_id', fn ($s) => $s->select('id')->from('tags')->where('slug', $tag)));
    }

    /** Filtre seçenekleri: en çok fotoğrafı olan markalar ve şehirler (bölüm seçiliyse o bölümde) */
    public function facets(string $tag = ''): array
    {
        if ($tag !== '') {
            return $this->remember('facets_' . md5($tag), function () use ($tag) {
                $ids = $this->whereTag($this->imagePosts(), $tag)->pluck('posts.id')->all();
                $out = [];
                foreach (['brand' => [30, 'count'], 'city' => [30, 'count'], 'year' => [15, 'new']] as $type => [$limit, $order]) {
                    $q = $this->db->table('framio_seo_entities')->where('type', $type)->whereIn('post_id', $ids ?: [0])
                        ->groupBy('slug')->selectRaw('slug, MAX(name) as name, COUNT(DISTINCT post_id) as n, MAX(posted_at) as last');
                    $order === 'new' ? $q->orderByDesc('last') : $q->orderByDesc('n');
                    $out[$type] = $q->limit($limit)->get()->map(fn ($r) => ['type' => $type, 'name' => (string) $r->name, 'slug' => (string) $r->slug, 'count' => (int) $r->n])->all();
                }

                return $out;
            });
        }

        return [
            'brand' => $this->collections('brand', 0, 30),
            'city' => $this->collections('city', 0, 30),
            'year' => $this->collections('year', 0, 15, 'new'),
        ];
    }

    /**
     * Mesajın künyesindeki adların araç sayfaları ve kaç paylaşımda geçtikleri (büyük fotoğraf görünümü).
     *
     * @return array<int, array{type:string, name:string, path:string, count:int}>
     */
    public function kunye(int $postId): array
    {
        $index = '\\Framio\\SeoPack\\Support\\EntityIndex';
        if (!$postId || !class_exists($index) || !$this->hasTable('framio_seo_entities')) return [];
        if (!$this->imagePosts()->where('posts.id', $postId)->exists()) return [];

        return $this->remember('kunye_' . $postId, function () use ($postId, $index) {
            return array_map(function ($e) {
                $slug = basename($e['path']);

                return [
                    'type' => $e['type'],
                    'name' => $e['name'],
                    'path' => $e['path'],
                    'count' => (int) $this->db->table('framio_seo_entities')->where('type', $e['type'])->where('slug', $slug)->distinct()->count('post_id'),
                ];
            }, resolve($index)->forPost($postId));
        });
    }

    /**
     * Büyük görünümün "Benzer fotoğraflar"ı: önce aynı araç, sonra aynı firma ve model, biri uyanlar, en son aynı konu.
     *
     * @return array<int, array{title:string, image:string, discussion:int, number:int}>
     */
    public function similar(int $postId, int $limit = 9): array
    {
        if (!$postId || !$this->hasTable('framio_seo_entities')) return [];

        return $this->remember('similar_' . $postId . '_' . $limit, function () use ($postId, $limit) {
            $weights = ['plate' => 8, 'company' => 3, 'model' => 2];
            $own = $this->db->table('framio_seo_entities')->where('post_id', $postId)->whereIn('type', array_keys($weights))
                ->distinct()->get(['type', 'slug']);
            $score = [];
            foreach ($own as $e) {
                $ids = $this->db->table('framio_seo_entities')->where('type', $e->type)->where('slug', $e->slug)
                    ->where('post_id', '!=', $postId)->distinct()->pluck('post_id');
                foreach ($ids as $id) $score[$id] = ($score[$id] ?? 0) + $weights[$e->type];
            }
            if (!$own->count()) return [];
            // Az bulunan araçta yer boş kalmasın: aynı konunun fotoğrafları en sonda gelir
            $topic = $this->db->table('posts')->where('id', $postId)->value('discussion_id');
            foreach ($this->db->table('posts')->where('discussion_id', $topic)->where('id', '!=', $postId)->pluck('id') as $id) {
                $score[$id] = ($score[$id] ?? 0) + 1;
            }
            if (!$score) return [];

            $posts = $this->imagePosts()->whereIn('posts.id', array_keys($score))
                ->whereNotIn('posts.id', $this->gallery->autoCollectTargetIds() ?: [0])
                ->get(['posts.id', 'posts.number', 'posts.discussion_id', 'posts.created_at'])
                ->sortBy([fn ($a, $b) => $score[$b->id] <=> $score[$a->id], fn ($a, $b) => $b->created_at <=> $a->created_at])
                ->take($limit)->values();
            $images = $this->db->table('framio_seo_entities')->whereIn('post_id', $posts->pluck('id')->all())
                ->where('image_url', '!=', '')->orderBy('id')->get(['post_id', 'image_url', 'caption'])->unique('post_id')->keyBy('post_id');

            return $posts->filter(fn ($p) => isset($images[$p->id]))->map(fn ($p) => [
                'title' => (string) $images[$p->id]->caption,
                'image' => (string) $images[$p->id]->image_url,
                'discussion' => (int) $p->discussion_id,
                'number' => (int) $p->number,
            ])->values()->all();
        });
    }

    /** Mesajın konusu çekici, TIR ve kamyon kategorisinde mi (künyenin simgesi) */
    public function isTruck(int $postId): bool
    {
        $discussion = (int) $this->db->table('posts')->where('id', $postId)->value('discussion_id');

        return isset($this->gallery->truckDiscussions([$discussion])[$discussion]);
    }

    /** Galeri'nin künyeden gelen filtreleri */
    public const GALLERY_FILTERS = ['brand', 'city', 'year'];

    /** Keşfet'teki ekipman listesinden gelen filtreler (EXIF); menüleri yalnız seçiliyken görünür */
    public const GEAR_FILTERS = ['camera', 'lens'];

    /** Kendi sayfası olan listeler: üyenin (profil) ve konunun (tartışma) fotoğrafları */
    public const OWNER_FILTERS = ['user' => 'posts.user_id', 'topic' => 'posts.discussion_id'];

    /** Filtreye uyan fotoğraflı mesajlar; otomatik toplama konularındaki kopyalar girmez */
    protected function filteredPosts(array $filter)
    {
        $owned = array_intersect_key(self::OWNER_FILTERS, array_filter($filter));
        $q = $owned ? $this->imagePosts() : $this->vehiclePosts();
        // Konunun kendi sayfasında otomatik toplanan fotoğraflar da görünür
        if (empty($filter['topic'])) $q->whereNotIn('posts.id', $this->gallery->autoCollectTargetIds() ?: [0]);
        foreach ($owned as $key => $column) {
            $q->where($column, (int) $filter[$key]);
        }
        foreach (self::GALLERY_FILTERS as $type) {
            if (!empty($filter[$type])) {
                $q->whereIn('posts.id', fn ($s) => $s->select('post_id')->from('framio_seo_entities')->where('type', $type)->where('slug', (string) $filter[$type]));
            }
        }
        foreach (self::GEAR_FILTERS as $kind) {
            if (!empty($filter[$kind])) {
                $q->whereIn('posts.id', $this->gearPosts()[$kind][$filter[$kind]] ?? [0]);
            }
        }

        return $q;
    }

    /**
     * Filtreli Galeri sayfası.
     *
     * @return array{ids:int[], total:int, hasMore:bool}
     */
    public function filteredGallery(array $filter, bool $viewed, int $offset = 0, int $limit = 36): array
    {
        $ids = $this->hasTable('framio_seo_entities')
            ? $this->remember('gallery_' . md5(json_encode([$filter, $viewed])), function () use ($filter, $viewed) {
                $ids = $this->filteredPosts($filter)->orderByDesc('posts.created_at')->pluck('posts.id')->all();

                // Hiç görüntülenmeyenler sona kalır, düşmez: menüdeki sayılar iki görünümde de tutsun
                return $viewed ? array_values(array_unique(array_merge($this->byTotalViews(array_flip($ids)), $ids))) : $ids;
            })
            : [];

        return ['ids' => array_slice($ids, $offset, $limit), 'total' => count($ids), 'hasMore' => count($ids) > $offset + $limit];
    }

    /**
     * Galeri filtrelerinin seçenekleri. Her menü diğer iki seçime göre daralır: boş sonuç veren seçenek çıkmaz.
     *
     * @return array<string, array<int, array{slug:string, name:string, count:int}>>
     */
    public function galleryFacets(array $filter): array
    {
        if (!$this->hasTable('framio_seo_entities')) {
            return array_fill_keys(array_merge(self::GALLERY_FILTERS, self::GEAR_FILTERS), []);
        }

        return $this->remember('gallery_facets_' . md5(json_encode($filter)), function () use ($filter) {
            $out = [];
            foreach (self::GALLERY_FILTERS as $type) {
                $ids = $this->filteredPosts(array_diff_key($filter, [$type => 1]))->pluck('posts.id')->all();
                $rows = $this->db->table('framio_seo_entities')->where('type', $type)->where('slug', '!=', '')->whereIn('post_id', $ids ?: [0])
                    ->groupBy('slug')->selectRaw('slug, MAX(name) as name, COUNT(DISTINCT post_id) as n');
                $type === 'year' ? $rows->orderByDesc('slug') : $rows->orderByDesc('n')->orderBy('slug');
                $out[$type] = $rows->get()->map(fn ($r) => ['slug' => (string) $r->slug, 'name' => (string) $r->name, 'count' => (int) $r->n])->all();
            }
            foreach (self::GEAR_FILTERS as $kind) {
                $out[$kind] = [];
                if (empty($filter[$kind])) continue;
                $allowed = array_flip($this->filteredPosts(array_diff_key($filter, [$kind => 1]))->pluck('posts.id')->all());
                foreach ($this->gearPosts()[$kind] as $name => $ids) {
                    $n = count(array_intersect_key(array_flip($ids), $allowed));
                    if ($n) $out[$kind][] = ['slug' => (string) $name, 'name' => (string) $name, 'count' => $n];
                }
                usort($out[$kind], fn ($a, $b) => $b['count'] <=> $a['count']);
            }

            return $out;
        });
    }

    /** @param int[] $ids Sırayı koruyarak mesajları getir */
    public function postsInOrder(array $ids)
    {
        if (!$ids) return collect();
        $posts = CommentPost::with(['user', 'discussion'])->whereIn('id', $ids)->get()->keyBy('id');

        return collect($ids)->map(fn ($id) => $posts->get($id))->filter()->values();
    }
}
