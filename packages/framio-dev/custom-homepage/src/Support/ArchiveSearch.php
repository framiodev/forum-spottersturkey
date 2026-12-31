<?php

namespace Framio\CustomHomepage\Support;

use Flarum\Discussion\Discussion;
use Flarum\Http\SlugManager;
use Flarum\User\User;

/**
 * Yeni tasarımın arama penceresi: yazdıkça firma, model, plaka, şehir, çekim yeri, tartışma ve üye.
 *
 * Araç bilgisi künye dizininden (framio_seo_entities) gelir ve yalnız misafirin görebildiği mesajları içerir; tartışmalar
 * ve üyeler isteyenin kendi yetkisiyle aranır.
 */
class ArchiveSearch extends Explore
{
    private const ENTITIES = 4;
    private const PHOTOS = 6;
    private const DISCUSSIONS = 3;
    private const USERS = 2;
    private const WORDS = 6;

    /** Büyük/küçük harf ve Türkçe harf farkı gözetmeyen hali: "Kâmil Koç" → "kamil koc" */
    public static function plain(string $s): string
    {
        return strtr(mb_strtolower(strtr($s, ['İ' => 'i', 'I' => 'i']), 'UTF-8'), [
            'ı' => 'i', 'ş' => 's', 'ç' => 'c', 'ğ' => 'g', 'ü' => 'u', 'ö' => 'o', 'â' => 'a', 'î' => 'i', 'û' => 'u', '’' => "'", '‘' => "'",
        ]);
    }

    public function search(string $q, User $actor, SlugManager $slugs): array
    {
        $words = array_slice(array_values(array_unique(preg_split('/\s+/u', trim(self::plain($q)), -1, PREG_SPLIT_NO_EMPTY))), 0, self::WORDS);
        if (!$words) return ['entities' => $this->newest(), 'photos' => [], 'discussions' => [], 'users' => [], 'narrow' => []];

        ['shots' => $shots, 'entities' => $entities] = $this->index();
        $plain = implode(' ', $words);

        // Bütün sözcükleri taşıyan fotoğraflar: "varan ankara '26"
        $found = [];
        foreach ($shots as $i => $s) {
            foreach ($words as $w) if (!str_contains($s['find'], $w)) continue 2;
            $found[$i] = true;
        }

        $hits = [];
        foreach ($entities as $e) {
            if ($e['type'] === 'year') continue;
            foreach ($words as $w) if (!str_contains($e['find'], $w)) continue 2;
            $start = str_starts_with($e['find'], $plain) || str_contains($e['find'], ' ' . $plain);
            $hits[] = [$start ? 0 : 1, -count($e['shots']), $e];
        }
        usort($hits, fn ($a, $b) => [$a[0], $a[1]] <=> [$b[0], $b[1]]);

        return [
            'entities' => array_map(fn ($h) => $this->entity($h[2], $shots), array_slice($hits, 0, self::ENTITIES)),
            // Sözcükler ayrı bilgilere aitse ("varan" + "ankara") fotoğrafların kendisi listelenir
            'photos' => $hits ? [] : array_map(fn ($i) => $this->photo($shots[$i]), $this->onePerPost(array_keys($found), $shots, self::PHOTOS)),
            'discussions' => $this->discussions($words, $found, $shots, $actor, $slugs),
            'users' => $this->users($q, $shots, $actor, $slugs),
            'narrow' => $this->narrow($words, $found, $shots),
            'total' => count($found),
        ];
    }

    /** Pencere boş açılınca: yeni eklenen araçlar */
    private function newest(): array
    {
        ['shots' => $shots, 'entities' => $entities] = $this->index();
        $out = [];
        foreach ($entities as $e) {
            if ($e['type'] !== 'plate') continue;
            $out[] = ['note' => $shots[$e['shots'][0]]['model'] ?? ''] + $this->entity($e, $shots);
            if (count($out) === 8) break;
        }

        return $out;
    }

    /** Künye dizini: fotoğraflar (yeniden eskiye) ve her adın fotoğrafları. Mesaj eklenince galeri önbelleğiyle birlikte yenilenir. */
    private function index(): array
    {
        if (!$this->hasTable('framio_seo_entities')) return ['shots' => [], 'entities' => []];

        return $this->remember('archive_search', function () {
            $posts = $this->imagePosts()->get(['posts.id', 'posts.discussion_id', 'posts.number', 'posts.user_id'])->keyBy('id');
            $shots = [];
            $entities = [];
            foreach ($this->db->table('framio_seo_entities')->orderByDesc('posted_at')->orderBy('id')->get(['type', 'name', 'slug', 'post_id', 'image_url']) as $r) {
                if (!isset($posts[$r->post_id]) || !$r->image_url) continue;
                $post = $posts[$r->post_id];
                $shot = $r->post_id . ' ' . $r->image_url;
                $shots[$shot] ??= ['post' => (int) $r->post_id, 'discussion' => (int) $post->discussion_id, 'number' => (int) $post->number, 'user' => (int) $post->user_id, 'image' => (string) $r->image_url, 'find' => ''];
                $shots[$shot][$r->type] ??= (string) $r->name;

                $find = self::plain((string) $r->name);
                if ($r->type === 'plate') $find .= ' ' . str_replace(' ', '', $find);
                if ($r->type === 'year') $find .= " '" . substr($find, -2);
                $shots[$shot]['find'] .= ' ' . $find;

                $key = $r->type . '/' . $r->slug;
                $entities[$key] ??= ['type' => (string) $r->type, 'name' => (string) $r->name, 'slug' => (string) $r->slug, 'find' => $find, 'shots' => []];
                $entities[$key]['shots'][$shot] = $shot;
            }
            $order = array_flip(array_keys($shots));

            return [
                'shots' => array_values($shots),
                'entities' => array_map(fn ($e) => ['shots' => array_values(array_map(fn ($s) => $order[$s], $e['shots']))] + $e, array_values($entities)),
            ];
        });
    }

    private function entity(array $e, array $shots): array
    {
        $photo = $this->photo($shots[$e['shots'][0]]);

        return [
            'type' => $e['type'],
            'name' => $e['name'],
            'count' => count($e['shots']),
            'path' => '/arac/' . (self::HUB_PATH[$e['type']] ?? $e['type']) . '/' . $e['slug'],
            'image' => $photo['image'],
            'title' => $photo['name'],
            'sub' => $photo['sub'],
        ];
    }

    private function photo(array $s): array
    {
        return [
            'name' => implode(' | ', array_filter([$s['company'] ?? '', $s['plate'] ?? ''])) ?: ($s['model'] ?? ''),
            'sub' => implode(', ', array_filter([$s['model'] ?? '', $s['city'] ?? ''])),
            'discussion' => $s['discussion'],
            'number' => $s['number'],
            'image' => $s['image'],
        ];
    }

    /** @return int[] */
    private function onePerPost(array $ids, array $shots, int $limit): array
    {
        $out = [];
        foreach ($ids as $i) {
            $out[$shots[$i]['post']] ??= $i;
            if (count($out) === $limit) break;
        }

        return array_values($out);
    }

    /** Önce başlığı uyanlar, sonra aranan araçların en çok geçtiği tartışmalar */
    private function discussions(array $words, array $found, array $shots, User $actor, SlugManager $slugs): array
    {
        $first = [];
        $times = [];
        foreach ($found as $i => $_) {
            $d = $shots[$i]['discussion'];
            $first[$d] ??= $shots[$i];
            $times[$d] = ($times[$d] ?? 0) + 1;
        }
        arsort($times);

        $titled = Discussion::whereVisibleTo($actor)->whereNull('hidden_at');
        foreach ($words as $w) $titled->where('title', 'like', '%' . addcslashes($w, '%_\\') . '%');
        $list = $titled->orderByDesc('last_posted_at')->limit(self::DISCUSSIONS)->get()->keyBy('id');

        $need = self::DISCUSSIONS - $list->count();
        $more = array_slice(array_values(array_diff(array_keys($times), $list->keys()->all())), 0, $need > 0 ? $need + 5 : 0);
        if ($more) {
            $rows = Discussion::whereVisibleTo($actor)->whereNull('hidden_at')->whereIn('id', $more)->get()->keyBy('id');
            foreach ($more as $id) if (isset($rows[$id]) && $list->count() < self::DISCUSSIONS) $list[$id] = $rows[$id];
        }

        $slugger = $slugs->forResource(Discussion::class);

        return $list->values()->map(function (Discussion $d) use ($first, $shots, $slugger) {
            $shot = $first[$d->id] ?? null;
            if (!$shot) foreach ($shots as $s) if ($s['discussion'] === (int) $d->id) { $shot = $s; break; }

            return [
                'id' => $slugger->toSlug($d),
                'name' => $d->title,
                'count' => (int) $d->comment_count,
                'image' => $shot['image'] ?? null,
                'sub' => $shot ? $this->photo($shot)['name'] : '',
            ];
        })->all();
    }

    private function users(string $q, array $shots, User $actor, SlugManager $slugs): array
    {
        if (!$actor->can('searchUsers') || mb_strlen(trim($q)) < 2) return [];
        $like = '%' . addcslashes(trim($q), '%_\\') . '%';
        $named = $this->db->getSchemaBuilder()->hasColumn('users', 'nickname');
        $slugger = $slugs->forResource(User::class);

        return User::whereVisibleTo($actor)
            ->where(fn ($w) => $w->where('username', 'like', $like)->when($named, fn ($n) => $n->orWhere('nickname', 'like', $like)))
            ->orderByDesc('comment_count')->limit(self::USERS)->get()
            ->map(function (User $u) use ($shots, $slugger) {
                $shot = null;
                foreach ($shots as $s) if ($s['user'] === (int) $u->id) { $shot = $s; break; }

                return [
                    'slug' => $slugger->toSlug($u),
                    'name' => $u->display_name,
                    'count' => (int) $u->comment_count,
                    'avatar' => $u->avatar_url,
                    'image' => $shot['image'] ?? null,
                    'sub' => $shot ? 'Son fotoğrafı: ' . $this->photo($shot)['name'] : '',
                ];
            })->all();
    }

    /** Sonuçlarda en çok geçen şehirler ve yıllar; aranan sözcüğün kendisi yinelenmez */
    private function narrow(array $words, array $found, array $shots): array
    {
        $out = [];
        foreach (['city' => 3, 'year' => 2] as $type => $limit) {
            $n = [];
            foreach ($found as $i => $_) if (isset($shots[$i][$type])) $n[$shots[$i][$type]] = ($n[$shots[$i][$type]] ?? 0) + 1;
            if (count($n) < 2) continue; // daraltacak bir şey yok
            arsort($n);
            foreach (array_slice($n, 0, $limit, true) as $name => $count) {
                $word = $type === 'year' ? "'" . substr((string) $name, -2) : (string) $name;
                if (!in_array(self::plain($word), $words, true)) $out[] = ['word' => $word, 'count' => $count];
            }
        }

        return $out;
    }
}
