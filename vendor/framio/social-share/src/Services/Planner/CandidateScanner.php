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
                    'p.id as post_id', 'p.number as post_number', 'p.user_id', 'p.content', 'p.created_at',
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
        $replies = ((int) ($r->post_number ?? 1) === 1) ? max(0, (int) $r->comment_count - 1) : 0;
        $ageDays = Carbon::parse($r->created_at)->diffInDays(Carbon::now());
        $photoYear = $this->extractPhotoYear($plainPost, (string) $r->created_at);
        $currentYear = (int) Carbon::now('Europe/Istanbul')->year;
        // İçinde bulunduğumuz yıl ve 1 yıl öncesi = Güncel; 2 yıl ve daha eski = Arşiv
        $isArchive = $photoYear <= ($currentYear - 2);

        // Optik kalite ve dar kadraj analizi
        $optical = $withHash ? $this->fingerprint->opticalQuality($images[0]) : ['score' => null, 'tier' => null, 'tight_crop' => false, 'note' => null];
        $tightCrop = (bool) $optical['tight_crop'];

        $result = $this->scorer->score([
            'plate_firms' => count($hist['firms']),
            'plate_records' => $hist['records'],
            'story_signals' => $signals,
            'showcase_flag' => $showcase,
            'in_portfolio' => $inPortfolio,
            'image_count' => count($images),
            'forum_likes' => $likes,
            'forum_replies' => $replies,
            'age_days' => $ageDays,
            'is_urban' => $isUrban,
            'optical_score' => $optical['score'],
            'tight_crop' => $tightCrop,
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
            // 2) Plaka ile tekrar kontrolü (framio_social_published + framio_social_media_insights caption'ları)
            if ($status === 'new' && $plate) {
                $normPlate = preg_replace('/\s+/', '', mb_strtoupper($plate, 'UTF-8'));
                $pubPlates = $this->db->table('framio_social_published')->whereNotNull('plate')->pluck('plate');
                foreach ($pubPlates as $pp) {
                    if (preg_replace('/\s+/', '', mb_strtoupper((string) $pp, 'UTF-8')) === $normPlate) {
                        $status = 'duplicate';
                        break;
                    }
                }
                if ($status === 'new') {
                    $captions = $this->db->table('framio_social_media_insights')->whereNotNull('caption')->pluck('caption');
                    foreach ($captions as $cap) {
                        if (str_contains(preg_replace('/\s+/', '', mb_strtoupper((string) $cap, 'UTF-8')), $normPlate)) {
                            $status = 'duplicate';
                            break;
                        }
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

        // Eski firma varsa puanı yeniden hesapla
        if ($outdatedFirm) {
            $result = $this->scorer->score([
                'plate_firms' => count($hist['firms']),
                'plate_records' => $hist['records'],
                'story_signals' => $signals,
                'showcase_flag' => $showcase,
                'in_portfolio' => $inPortfolio,
                'image_count' => count($images),
                'forum_likes' => $likes,
                'forum_replies' => $replies,
                'age_days' => $ageDays,
                'is_urban' => $isUrban,
                'optical_score' => $optical['score'],
                'outdated_firm' => $outdatedFirm,
                'tight_crop' => $tightCrop,
            ]);
        }

        $why = $this->buildReason($plainPost, $hist['firms'], $signals, $likes, $replies, $inPortfolio, $outdatedFirm, $latestFirm, $optical, $isArchive);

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
                'is_archive' => $isArchive,
                'outdated_firm' => $outdatedFirm,
                'latest_firm' => $latestFirm,
                'tight_crop' => $tightCrop,
                'optical_score' => $optical['score'],
                'optical_tier' => $optical['tier'],
                'optical_note' => $optical['note'],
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

    protected function extractPhotoYear(string $text, string $fallbackCreatedAt): int
    {
        $currentYear = (int) Carbon::now('Europe/Istanbul')->year;
        // 1) Künyedeki "/ '26", "/'25", "'24" gibi kısa yıl formatları
        if (preg_match('/(?:\/|\s)[\'’](\d{2})\b/u', $text, $m)) {
            $yy = (int) $m[1];
            $yr = $yy <= ($currentYear % 100) + 1 ? 2000 + $yy : 1900 + $yy;
            if ($yr >= 1950 && $yr <= $currentYear + 1) {
                return $yr;
            }
        }
        // 2) Künyedeki 4 haneli yıllar (ör. 2026, 2025, 2018) — TRIVIA içindeki eski yıllar yerine en güncel çekim yılını al
        if (preg_match_all('/\b(19[5-9]\d|20[0-3]\d)\b/', $text, $ms)) {
            $years = array_map('intval', $ms[1]);
            $valid = array_filter($years, fn ($y) => $y <= $currentYear + 1);
            if ($valid) {
                return max($valid);
            }
        }
        return (int) Carbon::parse($fallbackCreatedAt)->year;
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
        // BBCode ve Markdown işaretlerini (###, **, _, >) temizle
        $t = preg_replace('/\[(?:framio-image|spotter-image|upl-image-preview|img|url)[^\]]*\]/iu', ' ', $t);
        $t = preg_replace('/\[[a-z0-9\-_]+=[^\]]*\]/iu', ' ', $t);
        $t = preg_replace('/\[\/?[a-z0-9=_"#\-\s]{1,30}\]/iu', '', $t);
        $t = preg_replace('/https?:\/\/\S+/iu', '', $t);
        $t = preg_replace('/^\s*#{1,6}\s*/mu', '', $t);
        $t = preg_replace('/^\s*>\s*/mu', '', $t);
        $t = str_replace(['**', '__', '*', '`'], '', $t);
        $t = preg_replace('/(?:^|\s)_+|_+(?:\s|$)/u', ' ', $t);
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

    protected function buildReason(string $plainPost, array $firms, array $signals, int $likes, int $replies, bool $inPortfolio, bool $outdatedFirm, ?string $latestFirm, array $optical, bool $isArchive): string
    {
        $reasons = [];
        if (count($firms) >= 2) {
            $reasons[] = count($firms) . ' farklı firmada (' . implode(' → ', $firms) . ') el değiştirme geçmişi var';
        }
        $sigLabels = ['first' => 'ilk/teslimat', 'last' => 'son/veda', 'rare' => 'özel/nadir donanım', 'transfer' => 'filo transferi', 'milestone' => 'dönüm noktası'];
        $matched = array_values(array_intersect_key($sigLabels, array_flip($signals)));
        if ($matched) {
            $reasons[] = implode(', ', $matched) . ' detayı içeriyor';
        }
        if ($inPortfolio) {
            $reasons[] = 'portfolyo seçkisinde';
        }
        if ($likes >= 2 || $replies >= 3) {
            $reasons[] = "forumda ilgi gördü ({$likes} beğeni" . ($replies ? ", {$replies} yanıt" : '') . ')';
        }
        if ($optical['score'] !== null && $optical['score'] >= 80) {
            $reasons[] = "optik kalitesi yüksek ({$optical['score']}/100)";
        } elseif ($optical['score'] !== null && $optical['score'] < 50) {
            $reasons[] = "optik kalite düşük ({$optical['score']}/100: {$optical['note']})";
        }
        if ($outdatedFirm && $latestFirm) {
            $reasons[] = "dikkat: güncel kayıtlarda {$latestFirm} bünyesinde";
        }
        // Gönderinin kendi kısa notunu da ekle (her kart birbirinden farklı ve özel olsun)
        $snippet = mb_substr(trim(preg_replace('/\s+/', ' ', $plainPost)), 0, 110);
        if (mb_strlen($snippet) >= 20) {
            $reasons[] = 'Not: "' . $snippet . (mb_strlen($plainPost) > 110 ? '…' : '') . '"';
        }
        $prefix = $isArchive ? '[Arşiv] ' : '[Güncel] ';
        $joined = $reasons ? implode(' · ', $reasons) : 'Arşiv/yayın potansiyeli taşıyor.';
        $firstChar = mb_strtoupper(mb_substr($joined, 0, 1, 'UTF-8'), 'UTF-8');
        if ($firstChar === 'I' && str_starts_with($joined, 'i')) $firstChar = 'İ';
        return $prefix . $firstChar . mb_substr($joined, 1, null, 'UTF-8');
    }

    /**
     * Gemini Vision ile henüz değerlendirilmemiş adayları kademeli (rate-limit dostu, çoklu anahtar rotasyonlu) puanlar.
     * Hem gerçek optik puanı hem de insan gibi 2 cümlelik editör açıklamasını ve hedef hesap önerisini kaydeder.
     */
    public function evaluateVisionBatch(array|string $apiKeys, int $limit = 25): array
    {
        $keys = is_array($apiKeys) ? array_values(array_filter($apiKeys)) : ($apiKeys !== '' ? [$apiKeys] : []);
        if (!$keys) {
            return ['evaluated' => 0, 'rate_limited' => false, 'error' => 'Gemini API anahtarı bulunamadı.'];
        }

        $rows = $this->db->table('framio_social_candidates')
            ->where('status', 'new')
            ->where(function ($q) {
                $q->whereNull('score_breakdown')
                  ->orWhere('score_breakdown', 'not like', '%"optical_engine":"vision"%');
            })
            ->orderBy('score', 'desc')
            ->limit($limit)
            ->get();

        $done = 0;
        $rateLimited = false;
        $lastError = null;
        $keyIdx = 0;

        foreach ($rows as $c) {
            $imgs = json_decode((string) $c->images, true) ?: [];
            if (empty($imgs[0])) continue;

            // Gönderinin temiz metnini bağlam olarak ver (editör gibi yorumlayabilsin)
            $rawPost = (string) $this->db->table('posts')->where('id', $c->post_id)->value('content');
            $ctx = trim($c->title . ' — ' . $this->cleanText($rawPost));

            $v = null;
            while ($keyIdx < count($keys)) {
                $v = $this->fingerprint->visionQuality($imgs[0], $keys[$keyIdx], $ctx);
                if (!empty($v['rate_limited'])) {
                    $keyIdx++;
                    continue;
                }
                break;
            }
            if ($keyIdx >= count($keys)) {
                $rateLimited = true;
                break;
            }
            if (!$v || !isset($v['score'])) {
                if (!empty($v['error'])) $lastError = $v['error'];
                continue;
            }

            $bd = json_decode((string) $c->score_breakdown, true) ?: [];
            $bd['optical_score'] = $v['score'];
            $bd['optical_tier'] = $v['tier'];
            $bd['optical_note'] = $v['note'];
            $bd['optical_engine'] = 'vision';
            $bd['tight_crop'] = (bool) $v['tight_crop'];
            if (!empty($v['why'])) {
                $prefix = !empty($bd['is_archive']) ? '[Arşiv] ' : '[Güncel] ';
                $bd['why'] = $prefix . $v['why'];
            }

            $result = $this->scorer->score([
                'plate_firms' => $c->plate_firms,
                'plate_records' => $c->plate_records,
                'story_signals' => json_decode((string) $c->story_signals, true) ?: [],
                'showcase_flag' => (bool) $c->showcase_flag,
                'in_portfolio' => (bool) $c->in_portfolio,
                'image_count' => count($imgs),
                'forum_likes' => $c->forum_likes,
                'forum_replies' => $c->forum_replies,
                'age_days' => $c->post_created_at ? Carbon::parse($c->post_created_at)->diffInDays(Carbon::now()) : 30,
                'is_urban' => !empty($bd['is_urban']),
                'outdated_firm' => !empty($bd['outdated_firm']),
                'optical_score' => $v['score'],
                'tight_crop' => (bool) $v['tight_crop'],
            ]);

            // Hedef hesap kararında editör Vision önerisini de dikkate al (optik < 75 ise vitrine çıkmasın)
            $target = $result['target'];
            if (!empty($v['recommended_target']) && empty($c->showcase_flag)) {
                if ($v['recommended_target'] === 'showcase' && $v['score'] >= 78 && empty($bd['is_urban']) && empty($v['tight_crop'])) {
                    $target = 'showcase';
                } elseif ($v['recommended_target'] === 'feed' && $target === 'showcase') {
                    $target = 'feed';
                } elseif ($v['recommended_target'] === 'skip' && $v['score'] < 50) {
                    $target = 'skip';
                }
            }

            $merged = array_merge($bd, $result['breakdown']);
            $this->db->table('framio_social_candidates')->where('id', $c->id)->update([
                'score' => $result['score'],
                'target' => $target,
                'score_breakdown' => json_encode($merged, JSON_UNESCAPED_UNICODE),
                'updated_at' => Carbon::now(),
            ]);
            $done++;
            usleep(1200000);
        }

        return ['evaluated' => $done, 'rate_limited' => $rateLimited, 'error' => $done === 0 ? $lastError : null];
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

        // 1. Önce [spotter-image ...] / [framio-image ...] / <SPOTTER-IMAGE> / <FRAMIO-IMAGE> etiketlerinden her etiket için TEK url al
        if (preg_match_all('/(?:<|\[)(?:spotter-image|framio-image|upl-image-preview)\b[^>\]\r\n]*\burl=["\']([^"\']+)["\']/i', $content, $m)) {
            $images = array_merge($images, $m[1]);
        }

        // 2. Yoksa forumdaki "Sosyal Medyada Paylaş" ile aynı mantık: önce <a href>, yoksa <img src>
        if (!$images && preg_match_all('/<a[^>]+href=["\']([^"\']+\.(?:jpe?g|png|webp)(?:\?[^"\']*)?)["\']/i', $content, $m)) {
            $images = array_merge($images, $m[1]);
        }
        if (!$images && preg_match_all('/<img[^>]+src=["\']?([^"\'>\s]+)/i', $content, $m)) {
            $images = array_merge($images, $m[1]);
        }
        if (!$images && preg_match_all('/https?:\/\/[^\s<>"\'\)\]]+\.(?:jpe?g|png|webp)/i', $content, $m)) {
            $images = array_merge($images, $m[0]);
        }

        $images = array_filter($images, fn ($u) => stripos($u, 'emoji') === false && stripos($u, 'avatar') === false);
        $seen = [];
        $unique = [];
        foreach ($images as $u) {
            $path = strtok($u, '?');
            $name = rawurldecode(basename((string) $path));
            $key = mb_strtolower(preg_replace('/(_thumb|_wm|_preview|-1024|-1920)(?=\.\w+$)/i', '', $name), 'UTF-8');
            if (!isset($seen[$key])) {
                $seen[$key] = true;
                $unique[] = $u;
            }
        }
        return $unique;
    }
}
