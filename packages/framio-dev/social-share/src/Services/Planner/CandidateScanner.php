<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Illuminate\Database\ConnectionInterface;
use Psr\Log\LoggerInterface;

/**
 * Forumdaki görselli konuların açılış gönderilerini tarar, adayları puanlar ve
 * framio_social_candidates tablosuna yazar/günceller.
 */
class CandidateScanner
{
    public function __construct(
        protected ConnectionInterface $db,
        protected PlateHistoryService $history,
        protected PotentialScorer $scorer,
        protected ImageFingerprint $fingerprint,
        protected DuplicateGuard $guard,
        protected LoggerInterface $logger
    ) {
    }

    public function scan(int $days = 30, int $limit = 300, bool $withHash = true): array
    {
        $since = Carbon::now()->subDays($days);
        $stats = ['scanned' => 0, 'created' => 0, 'updated' => 0, 'skipped' => 0];

        $rows = $this->db->table('discussions as d')
            ->join('posts as p', function ($j) {
                $j->on('p.discussion_id', '=', 'd.id')->where('p.number', '=', 1);
            })
            ->whereNull('d.hidden_at')
            ->whereNull('p.hidden_at')
            ->where('d.created_at', '>=', $since)
            ->orderBy('d.id', 'desc')
            ->limit($limit)
            ->get([
                'd.id as discussion_id', 'd.title', 'd.comment_count', 'd.created_at',
                'd.crosspost_source_platform', 'd.crosspost_sync_key',
                'p.id as post_id', 'p.user_id', 'p.content',
            ]);

        foreach ($rows as $r) {
            $stats['scanned']++;
            $images = $this->extractImages((string) $r->content);
            if (!$images) {
                $stats['skipped']++;
                continue;
            }

            $text = $r->title . ' ' . strip_tags((string) $r->content);
            $plates = PlateExtractor::plates($text);
            $plate = $plates[0] ?? null;
            $cm = PlateExtractor::companyAndModel((string) $r->title);
            $hist = $plate ? $this->history->history($plate) : ['firms' => [], 'records' => 0];
            $signals = $this->scorer->storySignals($text);

            $existing = $this->db->table('framio_social_candidates')->where('post_id', $r->post_id)->first();
            $showcase = $existing ? (bool) $existing->showcase_flag : false;
            $inPortfolio = $this->isPortfolio($r);

            $likes = $this->postLikes((int) $r->post_id);
            $ageDays = Carbon::parse($r->created_at)->diffInDays(Carbon::now());

            $result = $this->scorer->score([
                'plate_firms' => count($hist['firms']),
                'plate_records' => $hist['records'],
                'story_signals' => $signals,
                'showcase_flag' => $showcase,
                'in_portfolio' => $inPortfolio,
                'image_count' => count($images),
                'forum_likes' => $likes,
                'forum_replies' => max(0, (int) $r->comment_count - 1),
                'age_days' => $ageDays,
            ]);

            $hash = $existing->image_hash ?? null;
            if (!$hash && $withHash) {
                $hash = $this->fingerprint->hashUrl($images[0]);
            }

            $status = $existing->status ?? 'new';
            if ($status === 'new' && $hash) {
                // Herhangi bir hesapta aynı görsel paylaşıldıysa aday "duplicate" işaretlenir
                $dup = $this->db->table('framio_social_published')->whereNotNull('image_hash')->get(['image_hash']);
                foreach ($dup as $d) {
                    if (ImageFingerprint::distance($hash, $d->image_hash) <= DuplicateGuard::HASH_THRESHOLD) {
                        $status = 'duplicate';
                        break;
                    }
                }
            }

            $data = [
                'discussion_id' => $r->discussion_id,
                'author_id' => $r->user_id,
                'title' => mb_substr((string) $r->title, 0, 255),
                'plate' => $plate,
                'company' => $cm['company'],
                'model' => $cm['model'],
                'images' => json_encode($images, JSON_UNESCAPED_SLASHES),
                'image_hash' => $hash,
                'in_portfolio' => $inPortfolio,
                'plate_firms' => count($hist['firms']),
                'plate_records' => $hist['records'],
                'forum_likes' => $likes,
                'forum_replies' => max(0, (int) $r->comment_count - 1),
                'story_signals' => json_encode($signals),
                'score' => $result['score'],
                'score_breakdown' => json_encode($result['breakdown'] + ['firms' => $hist['firms']], JSON_UNESCAPED_UNICODE),
                'target' => $result['target'],
                'status' => $status,
                'post_created_at' => $r->created_at,
                'scanned_at' => Carbon::now(),
                'updated_at' => Carbon::now(),
            ];

            if ($existing) {
                $this->db->table('framio_social_candidates')->where('id', $existing->id)->update($data);
                $stats['updated']++;
            } else {
                $this->db->table('framio_social_candidates')->insert($data + [
                    'post_id' => $r->post_id,
                    'created_at' => Carbon::now(),
                ]);
                $stats['created']++;
            }
        }

        return $stats;
    }

    public function rescore(int $candidateId): void
    {
        $c = $this->db->table('framio_social_candidates')->where('id', $candidateId)->first();
        if (!$c) return;
        $result = $this->scorer->score([
            'plate_firms' => $c->plate_firms,
            'plate_records' => $c->plate_records,
            'story_signals' => json_decode((string) $c->story_signals, true) ?: [],
            'showcase_flag' => (bool) $c->showcase_flag,
            'in_portfolio' => (bool) $c->in_portfolio,
            'image_count' => count(json_decode((string) $c->images, true) ?: []),
            'forum_likes' => $c->forum_likes,
            'forum_replies' => $c->forum_replies,
            'age_days' => $c->post_created_at ? Carbon::parse($c->post_created_at)->diffInDays(Carbon::now()) : 30,
        ]);
        $this->db->table('framio_social_candidates')->where('id', $candidateId)->update([
            'score' => $result['score'],
            'target' => $result['target'],
            'updated_at' => Carbon::now(),
        ]);
    }

    protected function isPortfolio(object $r): bool
    {
        $platform = mb_strtolower((string) ($r->crosspost_source_platform ?? ''), 'UTF-8');
        return str_contains($platform, 'portf') || str_contains($platform, 'spottersturkey');
    }

    protected function postLikes(int $postId): int
    {
        try {
            return (int) $this->db->table('post_likes')->where('post_id', $postId)->count();
        } catch (\Throwable $e) {
            return 0;
        }
    }

    protected function extractImages(string $content): array
    {
        $images = [];
        if (preg_match_all('/<img[^>]+src=["\']?([^"\'>\s]+)/i', $content, $m)) {
            $images = array_merge($images, $m[1]);
        }
        if (preg_match_all('/url=["\']([^"\']+\.(?:jpe?g|png|webp)[^"\']*)["\']/i', $content, $m)) {
            $images = array_merge($images, $m[1]);
        }
        if (preg_match_all('/https?:\/\/[^\s<>"\'\)\]]+\.(?:jpe?g|png|webp)/i', $content, $m)) {
            $images = array_merge($images, $m[0]);
        }
        $images = array_filter($images, fn ($u) => stripos($u, 'emoji') === false && stripos($u, 'avatar') === false);
        return array_values(array_unique($images));
    }
}
