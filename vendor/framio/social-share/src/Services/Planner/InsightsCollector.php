<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Illuminate\Database\ConnectionInterface;

/**
 * Bağlı hesapların gönderi bazlı istatistiklerini ve hesap düzeyi günlük verilerini toplar.
 * Her gönderi için 24. saat değeri ayrıca saklanır (erken performans sinyali).
 */
class InsightsCollector
{
    const MEDIA_METRICS = ['reach', 'views', 'likes', 'comments', 'saved', 'shares', 'profile_visits', 'follows'];

    public function __construct(protected GraphClient $graph, protected ConnectionInterface $db)
    {
    }

    public function collectAll(int $mediaLimit = 200): array
    {
        $stats = [];
        foreach ($this->graph->accounts() as $acc) {
            $stats[$acc['ig_id']] = [
                'media' => $this->collectMedia($acc, $mediaLimit),
                'account' => $this->collectAccount($acc),
            ];
        }
        return $stats;
    }

    public function collectMedia(array $acc, int $limit): int
    {
        $media = $this->graph->paged($acc['ig_id'] . '/media', [
            'fields' => 'id,caption,media_type,media_product_type,permalink,timestamp,thumbnail_url,media_url,like_count,comments_count',
            'limit' => 50,
        ], $acc['token'], $limit);

        $n = 0;
        foreach ($media as $m) {
            $metrics = $this->mediaInsights($m['id'], $acc['token'], $m['media_product_type'] ?? 'FEED');
            $postedAt = isset($m['timestamp']) ? Carbon::parse($m['timestamp']) : null;
            $existing = $this->db->table('framio_social_media_insights')->where('media_id', $m['id'])->first();

            $row = [
                'account_key' => $acc['ig_id'],
                'media_type' => ($m['media_product_type'] ?? '') === 'REELS' ? 'REELS' : ($m['media_type'] ?? null),
                'permalink' => $m['permalink'] ?? null,
                'caption' => $m['caption'] ?? null,
                'thumbnail' => $m['thumbnail_url'] ?? ($m['media_url'] ?? null),
                'posted_at' => $postedAt,
                'reach' => $metrics['reach'] ?? 0,
                'views' => $metrics['views'] ?? 0,
                'likes' => $metrics['likes'] ?? (int) ($m['like_count'] ?? 0),
                'comments' => $metrics['comments'] ?? (int) ($m['comments_count'] ?? 0),
                'saves' => $metrics['saved'] ?? 0,
                'shares' => $metrics['shares'] ?? 0,
                'profile_visits' => $metrics['profile_visits'] ?? 0,
                'follows' => $metrics['follows'] ?? 0,
                'content_type' => ContentTypeClassifier::classify((string) ($m['caption'] ?? '')),
                'snapshot_at' => Carbon::now(),
            ];

            // 24. saat anlık görüntüsü: gönderi 20-48 saat arasındayken bir kez yazılır
            if ($postedAt && (!$existing || $existing->reach_24h === null)) {
                $hours = $postedAt->diffInHours(Carbon::now());
                if ($hours >= 20 && $hours <= 48) {
                    $row['reach_24h'] = $row['reach'];
                    $row['saves_24h'] = $row['saves'];
                }
            }

            // Ajans Masası kuyruğundan geldiyse eşleştir
            $pub = $this->db->table('framio_social_published')->where('media_id', $m['id'])->first();
            if ($pub && $pub->queue_id) {
                $row['queue_id'] = $pub->queue_id;
                $q = $this->db->table('framio_social_queue')->where('id', $pub->queue_id)->first();
                $p = $q ? (json_decode((string) $q->payload, true)['planner'] ?? []) : [];
                $row['candidate_id'] = $p['candidate_id'] ?? null;
            }

            if ($existing) {
                $this->db->table('framio_social_media_insights')->where('id', $existing->id)->update($row);
            } else {
                $this->db->table('framio_social_media_insights')->insert($row + ['media_id' => $m['id']]);
            }
            $n++;
        }
        return $n;
    }

    protected function mediaInsights(string $mediaId, string $token, string $productType): array
    {
        // Metrik seti medya türüne göre değişir; desteklenmeyen metrik tüm isteği bozduğu için ikiye bölünür
        $sets = [['reach', 'views', 'likes', 'comments', 'saved', 'shares'], ['profile_visits', 'follows']];
        if ($productType === 'STORY') $sets = [['reach', 'views', 'shares']];
        $out = [];
        foreach ($sets as $set) {
            $data = $this->graph->get($mediaId . '/insights', ['metric' => implode(',', $set)], $token);
            // Bir metrik bu medya türünde desteklenmiyorsa istek tümden düşer; metrikleri tek tek dene
            $batches = $data ? [$data] : array_filter(array_map(
                fn ($m) => $this->graph->get($mediaId . '/insights', ['metric' => $m], $token), $set));
            foreach ($batches as $b) {
                foreach ($b['data'] ?? [] as $d) {
                    $out[$d['name']] = (int) ($d['values'][0]['value'] ?? ($d['total_value']['value'] ?? 0));
                }
            }
        }
        return $out;
    }

    public function collectAccount(array $acc): bool
    {
        $profile = $this->graph->get($acc['ig_id'], ['fields' => 'followers_count,username'], $acc['token']);
        if (!empty($profile['username'])) {
            $this->graph->rememberUsername($acc['ig_id'], (string) $profile['username']);
        }
        $online = $this->graph->get($acc['ig_id'] . '/insights', ['metric' => 'online_followers', 'period' => 'lifetime'], $acc['token']);
        $reach = $this->graph->get($acc['ig_id'] . '/insights', ['metric' => 'reach,profile_views', 'period' => 'day', 'metric_type' => 'total_value'], $acc['token']);

        $vals = [];
        foreach ($reach['data'] ?? [] as $d) {
            $vals[$d['name']] = (int) ($d['total_value']['value'] ?? ($d['values'][0]['value'] ?? 0));
        }
        $onlineMap = $online['data'][0]['values'][0]['value'] ?? null;

        $this->db->table('framio_social_account_daily')->updateOrInsert(
            ['account_key' => $acc['ig_id'], 'day' => Carbon::now('Europe/Istanbul')->toDateString()],
            [
                'followers' => (int) ($profile['followers_count'] ?? 0),
                'reach' => $vals['reach'] ?? 0,
                'profile_views' => $vals['profile_views'] ?? 0,
                'online_followers' => $onlineMap ? json_encode($onlineMap) : null,
            ]
        );
        return (bool) $profile;
    }
}
