<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Illuminate\Database\ConnectionInterface;

/**
 * Referans hesap analizi (Instagram Graph API – Business Discovery, resmi ve herkese açık veri).
 * Açıklamalar KOPYALANMAZ; yalnızca kalıp istatistikleri (kanca tipi, uzunluk, soru, etiket, format, saat)
 * çıkarılıp açıklama üretimine "stil profili" olarak verilir.
 */
class ReferenceAnalyzer
{
    const DEFAULTS = ['busspotter_tr', 'tr_truckspotter', 'roadlifeturkey', 'ulasimturkey', 'magazinulasim'];

    public function __construct(
        protected ConnectionInterface $db,
        protected GraphClient $graph,
        protected RecommendationRepository $recs
    ) {
    }

    public function ensureDefaults(): void
    {
        if ($this->db->table('framio_social_reference_accounts')->count() > 0) return;
        foreach (self::DEFAULTS as $u) {
            $this->db->table('framio_social_reference_accounts')->insert([
                'username' => $u, 'active' => true, 'created_at' => Carbon::now(), 'updated_at' => Carbon::now(),
            ]);
        }
    }

    public function run(): array
    {
        $this->ensureDefaults();
        $acc = collect($this->graph->accounts())->firstWhere('role', 'showcase') ?? ($this->graph->accounts()[0] ?? null);
        if (!$acc) return ['error' => 'Bağlı Instagram hesabı yok'];

        $out = [];
        foreach ($this->db->table('framio_social_reference_accounts')->where('active', true)->get() as $ref) {
            $out[$ref->username] = $this->fetch($acc, $ref->username);
            $this->profile($ref->username);
        }
        $this->agendaAlerts();
        return $out;
    }

    protected function fetch(array $acc, string $username): int
    {
        // thumbnail sütunu yoksa sessizce ekle
        try {
            $prefix = $this->db->getTablePrefix();
            $this->db->statement("ALTER TABLE `{$prefix}framio_social_reference_media` ADD COLUMN `thumbnail` TEXT NULL AFTER `permalink`");
        } catch (\Throwable $e) {
        }

        // Business Discovery API'de media_url desteklenir (thumbnail_url isteği bozar, kullanılmaz)
        $fields = "business_discovery.username({$username}){followers_count,media.limit(50){id,caption,like_count,comments_count,media_type,media_product_type,timestamp,permalink,media_url}}";
        $data = $this->graph->get($acc['ig_id'], ['fields' => $fields], $acc['token']);
        $bd = $data['business_discovery'] ?? null;
        if (!$bd) return 0;

        $followers = max(1, (int) ($bd['followers_count'] ?? 1));
        $this->db->table('framio_social_reference_accounts')->where('username', $username)
            ->update(['followers' => $followers, 'updated_at' => Carbon::now()]);

        $n = 0;
        foreach ($bd['media']['data'] ?? [] as $m) {
            $likes = (int) ($m['like_count'] ?? 0); // gizli beğeni sayısında API 0 döner
            $comments = (int) ($m['comments_count'] ?? 0);
            $mType = ($m['media_product_type'] ?? '') === 'REELS' ? 'REELS' : ($m['media_type'] ?? null);
            $mediaUrl = $m['media_url'] ?? null;
            // Video URL'lerini img/background olarak kullanma
            $thumb = ($mediaUrl && $mType !== 'REELS' && $mType !== 'VIDEO' && !str_contains($mediaUrl, '.mp4')) ? $mediaUrl : null;
            $row = [
                'username' => $username,
                'media_type' => $mType,
                'permalink' => $m['permalink'] ?? null,
                'thumbnail' => $thumb,
                'caption' => $m['caption'] ?? null,
                'likes' => $likes,
                'comments' => $comments,
                'er' => round(100 * ($likes + $comments) / $followers, 4),
                'posted_at' => isset($m['timestamp']) ? Carbon::parse($m['timestamp']) : null,
                'fetched_at' => Carbon::now(),
            ];
            $this->db->table('framio_social_reference_media')->updateOrInsert(['media_id' => $m['id']], $row);
            $n++;
        }
        return $n;
    }

    /** En iyi %20 ile genelin kalıp farkını çıkarır */
    public function profile(string $username): ?array
    {
        $rows = $this->db->table('framio_social_reference_media')->where('username', $username)
            ->orderBy('er', 'desc')->get();
        if (count($rows) < 5) return null;

        $top = $rows->take(max(3, (int) ceil(count($rows) * 0.2)));
        $profile = [
            'posts' => count($rows),
            'avg_er' => round($rows->avg('er'), 3),
            'top_er' => round($top->avg('er'), 3),
            'all' => $this->traits($rows),
            'top' => $this->traits($top),
            'top_types' => $top->countBy(fn ($r) => ContentTypeClassifier::classify((string) $r->caption))->sortDesc()->all(),
            'top_formats' => $top->countBy('media_type')->sortDesc()->all(),
            'best_hours' => $top->countBy(fn ($r) => $r->posted_at ? Carbon::parse($r->posted_at)->setTimezone('Europe/Istanbul')->hour : null)
                ->sortDesc()->take(3)->keys()->all(),
        ];
        $profile['summary'] = $this->summary($username, $profile);

        $this->db->table('framio_social_reference_accounts')->where('username', $username)->update([
            'style_profile' => json_encode($profile, JSON_UNESCAPED_UNICODE),
            'analyzed_at' => Carbon::now(),
        ]);
        return $profile;
    }

    protected function traits($rows): array
    {
        $n = max(1, count($rows));
        $len = $q = $tags = $mentions = $sep = $emojiHook = $numHook = 0;
        foreach ($rows as $r) {
            $c = (string) $r->caption;
            $first = trim((string) strtok($c, "\n"));
            $len += mb_strlen($c);
            $q += str_contains(mb_substr($c, -200), '?') ? 1 : 0;
            $tags += preg_match_all('/#\w+/u', $c);
            $mentions += preg_match_all('/@[\w.]+/u', $c);
            $sep += preg_match('/➖|—|•|\n\n/u', $c) ? 1 : 0;
            $emojiHook += preg_match('/[\x{1F300}-\x{1FAFF}]/u', $first) ? 1 : 0;
            $numHook += preg_match('/\d/', $first) ? 1 : 0;
        }
        return [
            'avg_len' => (int) round($len / $n),
            'question_pct' => (int) round(100 * $q / $n),
            'avg_hashtags' => round($tags / $n, 1),
            'avg_mentions' => round($mentions / $n, 1),
            'sectioned_pct' => (int) round(100 * $sep / $n),
            'emoji_hook_pct' => (int) round(100 * $emojiHook / $n),
            'number_hook_pct' => (int) round(100 * $numHook / $n),
        ];
    }

    protected function summary(string $u, array $p): string
    {
        $t = $p['top'];
        $types = implode(', ', array_map([ContentTypeClassifier::class, 'label'], array_slice(array_keys($p['top_types']), 0, 2)));
        $formats = implode('/', array_slice(array_keys($p['top_formats']), 0, 2));
        return "@{$u}: en iyi gönderiler ortalama {$t['avg_len']} karakter, %{$t['question_pct']} soru ile bitiyor, "
            . "%{$t['sectioned_pct']} bölümlü (ayraçlı) yapı, gönderi başına {$t['avg_mentions']} etiket / {$t['avg_hashtags']} hashtag. "
            . "Öne çıkan tipler: {$types}. Format: {$formats}.";
    }

    /** Vitrin açıklamaları için birleşik stil yönergesi (DraftController kullanır) */
    public function combinedGuidance(): string
    {
        $lines = [];
        foreach ($this->db->table('framio_social_reference_accounts')->where('active', true)->whereNotNull('style_profile')->get() as $r) {
            $p = json_decode((string) $r->style_profile, true);
            if (!empty($p['summary'])) $lines[] = '- ' . $p['summary'];
        }
        return $lines
            ? "REFERANS STİL (yalnızca yapı ve ton için; metin kopyalama YASAK):\n" . implode("\n", array_slice($lines, 0, 5))
            : '';
    }

    /** Gündem uyarısı: son 3 günde referanslarda ortalamanın 2 katı ER alan gönderi + arşivde eşleşen aday */
    protected function agendaAlerts(): void
    {
        $hot = $this->db->table('framio_social_reference_media as m')
            ->join('framio_social_reference_accounts as a', 'a.username', '=', 'm.username')
            ->where('m.posted_at', '>=', Carbon::now()->subDays(3))
            ->get(['m.*', 'a.style_profile']);

        foreach ($hot as $m) {
            $p = json_decode((string) $m->style_profile, true);
            if (empty($p['avg_er']) || $m->er < 2 * $p['avg_er']) continue;

            $caption = (string) $m->caption;
            $plates = PlateExtractor::plates($caption);
            $match = $this->db->table('framio_social_candidates')->whereIn('status', ['new'])
                ->where(function ($q) use ($plates, $caption) {
                    foreach ($plates as $pl) $q->orWhere('plate', $pl);
                    foreach (['Travego', 'Tourismo', 'Tourliner', 'Setra', 'Lion', 'Safir', 'Maraton', 'Starliner', 'Cityliner', 'Skyliner',
                              'Actros', 'F-MAX', 'Scania', 'Volvo FH', 'DAF', 'TGX'] as $kw) {
                        if (stripos($caption, $kw) !== false) $q->orWhere('model', 'like', "%{$kw}%");
                    }
                })->orderBy('score', 'desc')->limit(3)->get(['id', 'title', 'score']);

            if ($match->isEmpty()) continue;
            $first = mb_substr(trim((string) strtok($caption, "\n")), 0, 80);
            $this->recs->add('gundem', "Gündem: @{$m->username} gönderisi öne çıktı",
                "\"{$first}\" ortalamanın " . round($m->er / max(0.0001, $p['avg_er']), 1) . " katı etkileşim aldı ({$m->likes} beğeni, {$m->comments} yorum). "
                . 'Arşivde ilgili ' . count($match) . ' aday var; kendi özel karenizle karşılaştırma / geçmiş içeriği önerilir.',
                ['reference' => $m->permalink, 'candidates' => $match->pluck('id')->all()], null, 80, "gundem:{$m->media_id}");
        }
    }
}
