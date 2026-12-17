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

    const URBAN_KEYWORDS = [
        'şehiriçi', 'şehir içi', 'belediye otobüs', 'halk otobüs', 'öho', 'özel halk',
        'iett', 'otobüs aş', 'otobüs a.ş', 'ego ', 'eshot', 'burulaş', 'büyükşehir belediyesi',
        'conecto', 'citaro', 'otokar kent', 'bmc procity', 'temsa avenue', 'karsan atak',
        'karsan jest', 'güleryüz cobra', 'lion\'s city', 'lions city', 'citiport', 'novociti', 'akia ultra',
    ];

    public function scanAll(bool $withHash = true): array
    {
        return $this->scan(3650, 5000, $withHash);
    }

    public function scan(int $days = 30, int $limit = 300, bool $withHash = true): array
    {
        $since = Carbon::now()->subDays($days);
        $stats = ['scanned' => 0, 'created' => 0, 'updated' => 0, 'skipped' => 0];
        $lastId = PHP_INT_MAX;
        $remaining = max(1, $limit);

        while ($remaining > 0) {
            $batchSize = min(200, $remaining);
            $rows = $this->db->table('posts as p')
                ->join('discussions as d', 'd.id', '=', 'p.discussion_id')
                ->where('p.type', 'comment')
                ->whereNull('d.hidden_at')
                ->whereNull('p.hidden_at')
                ->where('p.created_at', '>=', $since)
                ->where('p.id', '<', $lastId)
                ->orderBy('p.id', 'desc')
                ->limit($batchSize)
                ->get([
                    'd.id as discussion_id', 'd.title', 'd.comment_count',
                    'd.crosspost_source_platform', 'd.crosspost_sync_key',
                    'p.id as post_id', 'p.user_id', 'p.content', 'p.created_at',
                ]);

            if ($rows->isEmpty()) {
                break;
            }

            foreach ($rows as $r) {
                $lastId = (int) $r->post_id;
                $remaining--;
                $this->processRow($r, $withHash, $stats);
            }

            if ($rows->count() < $batchSize) {
                break;
            }
        }

        return $stats;
    }

    protected function processRow(object $r, bool $withHash, array &$stats): void
    {
        $stats['scanned']++;
        $images = $this->extractImages((string) $r->content);
        if (!$images) {
            $stats['skipped']++;
            return;
        }

        $plainPost = $this->cleanText((string) $r->content);
        $text = $r->title . ' ' . $plainPost;
        $plates = PlateExtractor::plates($text);
        $plate = $plates[0] ?? null;
        $cm = PlateExtractor::companyAndModel($plainPost !== '' ? $plainPost : (string) $r->title);
        if (empty($cm['company']) && empty($cm['model'])) {
            $cm = PlateExtractor::companyAndModel((string) $r->title);
        }
        $hist = $plate ? $this->history->history($plate) : ['firms' => [], 'records' => 0];
        $signals = $this->scorer->storySignals($text);
        $isUrban = $this->isUrban($text);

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
            'is_urban' => $isUrban,
        ]);

        // Yalnızca paylaşım eşiği geçen adaylarda görsel parmak izi hesapla (1800+ arşivde hız için)
        $hash = $existing->image_hash ?? null;
        if (!$hash && $withHash && $result['score'] >= 35) {
            $hash = $this->fingerprint->hashUrl($images[0]);
        }

        $status = $existing->status ?? 'new';
        if ($status === 'new') {
            // 1) Görsel parmak izi ile tekrar kontrolü
            if ($hash) {
                $dup = $this->db->table('framio_social_published')->whereNotNull('image_hash')->get(['image_hash']);
                foreach ($dup as $d) {
                    if (ImageFingerprint::distance($hash, $d->image_hash) <= DuplicateGuard::HASH_THRESHOLD) {
                        $status = 'duplicate';
                        break;
                    }
                }
            }
            // 2) Plaka ile tekrar kontrolü (Instagram'da daha önce paylaşılmış plaka)
            if ($status === 'new' && $plate) {
                $normPlate = preg_replace('/\s+/', '', mb_strtoupper($plate, 'UTF-8'));
                $pubPlates = $this->db->table('framio_social_published')->whereNotNull('plate')->pluck('plate');
                foreach ($pubPlates as $pp) {
                    if (preg_replace('/\s+/', '', mb_strtoupper((string) $pp, 'UTF-8')) === $normPlate) {
                        $status = 'duplicate';
                        break;
                    }
                }
            }
        }

        // Güncel firma kontrolü: aynı plaka daha yeni bir gönderide farklı bir firmada geçtiyse bu gönderinin firması eskimiştir
        $outdatedFirm = false;
        $latestFirm = null;
        if ($plate && !empty($hist['firms']) && count($hist['firms']) > 1 && !empty($cm['company'])) {
            $latestFirm = end($hist['firms']);
            if ($latestFirm && mb_strtolower($latestFirm, 'UTF-8') !== mb_strtolower($cm['company'], 'UTF-8')) {
                $outdatedFirm = true;
            }
        }

        // Dar kadraj kontrolü (yalnızca yüksek puanlı adaylarda, hız için)
        $tightCrop = false;
        if ($withHash && $result['score'] >= 40) {
            $tightCrop = $this->fingerprint->isTightCrop($images[0]);
        }

        // Eski firma veya dar kadraj varsa puanı yeniden hesapla
        if ($outdatedFirm || $tightCrop) {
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
                'is_urban' => $isUrban,
                'outdated_firm' => $outdatedFirm,
                'tight_crop' => $tightCrop,
            ]);
        }

        $why = $this->buildReason($hist['firms'], $signals, $likes, max(0, (int) $r->comment_count - 1), $inPortfolio, $outdatedFirm, $latestFirm, $tightCrop);

        $displayTitle = $this->buildVehicleTitle((string) $r->content, (string) $r->title, $cm['company'] ?? null, $plate, $cm['model'] ?? null);

        $data = [
            'discussion_id' => $r->discussion_id,
            'author_id' => $r->user_id,
            'title' => mb_substr($displayTitle, 0, 255),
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
            'score_breakdown' => json_encode($result['breakdown'] + [
                'firms' => $hist['firms'],
                'is_urban' => $isUrban,
                'outdated_firm' => $outdatedFirm,
                'latest_firm' => $latestFirm,
                'tight_crop' => $tightCrop,
                'why' => $why,
            ], JSON_UNESCAPED_UNICODE),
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

    protected function isUrban(string $text): bool
    {
        $low = mb_strtolower($text, 'UTF-8');
        foreach (self::URBAN_KEYWORDS as $kw) {
            if (str_contains($low, $kw)) {
                return true;
            }
        }
        return false;
    }

    protected function cleanText(string $html): string
    {
        $t = preg_replace('/<(?:br|\/p|\/li|\/div)[^>]*>/i', "\n", $html);
        $t = strip_tags($t);
        $t = html_entity_decode($t, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        // BBCode etiketlerini ve [framio-image ...] / [spotter-image ...] / [upl-image-preview ...] bloklarını temizle
        $t = preg_replace('/\[(?:framio-image|spotter-image|upl-image-preview|img|url)[^\]]*\]/iu', ' ', $t);
        $t = preg_replace('/\[[a-z0-9\-_]+=[^\]]*\]/iu', ' ', $t);
        $t = preg_replace('/\[\/?[a-z0-9=_"#\-\s]{1,30}\]/iu', '', $t);
        $t = preg_replace('/https?:\/\/\S+/iu', '', $t);
        $t = preg_replace('/[ \t]+/', ' ', $t);
        return trim($t);
    }

    protected function buildVehicleTitle(string $postHtml, string $discussionTitle, ?string $company, ?string $plate, ?string $model): string
    {
        $cleanComp = $company ? trim($this->cleanText($company), " -•|*#_>") : null;
        $cleanModel = $model ? trim($this->cleanText($model), " -•|*#_>") : null;
        if ($cleanComp && mb_strlen($cleanComp) > 50) $cleanComp = null;
        if ($cleanModel && mb_strlen($cleanModel) > 50) $cleanModel = null;

        $parts = array_filter([$cleanComp, $plate, $cleanModel]);
        if (count($parts) >= 2) {
            return implode(' · ', $parts);
        }

        $cleanPost = $this->cleanText($postHtml);
        foreach (preg_split('/\r?\n/', $cleanPost) as $line) {
            $line = trim($line, " \t\n\r\0\x0B-•|*#_>:");
            if (mb_strlen($line) >= 6 && mb_strlen($line) <= 100 && !preg_match('/^(?:t\s*r\s*i\s*v\s*i\s*a)$/iu', $line)) {
                return $plate && !str_contains(mb_strtoupper($line, 'UTF-8'), $plate) ? "{$plate} · {$line}" : $line;
            }
        }
        return $plate ? "{$plate} · {$discussionTitle}" : $discussionTitle;
    }

    protected function buildReason(array $firms, array $signals, int $likes, int $replies, bool $inPortfolio, bool $outdatedFirm, ?string $latestFirm, bool $tightCrop): string
    {
        $reasons = [];
        if (count($firms) >= 2) {
            $reasons[] = count($firms) . ' farklı firmada (' . implode(' → ', $firms) . ') el değiştirme hikâyesi var';
        }
        $sigLabels = ['first' => 'ilk/teslimat', 'last' => 'son/veda', 'rare' => 'nadir/özel konfigürasyon', 'transfer' => 'filo transferi', 'milestone' => 'dönüm noktası'];
        $matched = array_values(array_intersect_key($sigLabels, array_flip($signals)));
        if ($matched) {
            $reasons[] = implode(', ', $matched) . ' hikâye sinyalleri taşıyor';
        }
        if ($inPortfolio) {
            $reasons[] = 'portfolyo seçkisinde yer alıyor';
        }
        if ($likes >= 3 || $replies >= 3) {
            $reasons[] = "forumda yüksek ilgi gördü ({$likes} beğeni, {$replies} yanıt)";
        }
        if ($outdatedFirm && $latestFirm) {
            $reasons[] = "dikkat: bu araç daha güncel kayıtlarda {$latestFirm} bünyesinde görünüyor";
        }
        if ($tightCrop) {
            $reasons[] = 'kadraj biraz dar görünüyor';
        }
        return $reasons ? ucfirst(implode('; ', $reasons)) . '.' : 'Arşiv ve etkileşim potansiyeli açısından öne çıkıyor.';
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
