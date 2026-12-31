<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use Illuminate\Database\ConnectionInterface;

/**
 * Bağlı hesapların gönderi bazlı istatistiklerini ve hesap düzeyi günlük verilerini toplar.
 * Her gönderi için 24. saat değeri ayrıca saklanır (erken performans sinyali).
 */
class InsightsCollector
{
    const MEDIA_METRICS = ['reach', 'views', 'likes', 'comments', 'saved', 'shares', 'profile_visits', 'follows'];

    /** Instagram'ın istatistik vermediği hesaplar: { ig_id: tarih } */
    const DENIED = 'framio-social-share.planner_insights_denied';

    /** @var array<string, bool> bu çalışmada izni olmadığı anlaşılan hesaplar */
    protected array $denied = [];

    public function __construct(protected GraphClient $graph, protected ConnectionInterface $db, protected SettingsRepositoryInterface $settings)
    {
    }

    public static function isDenied(SettingsRepositoryInterface $settings, string $igId): bool
    {
        return isset((json_decode((string) $settings->get(self::DENIED, '{}'), true) ?: [])[$igId]);
    }

    /** İzin yoksa Sosyal Yönetim'de not görünür; izin gelince kendiliğinden kalkar */
    protected function rememberAccess(string $igId, bool $denied): void
    {
        $all = json_decode((string) $this->settings->get(self::DENIED, '{}'), true) ?: [];
        if (isset($all[$igId]) === $denied) return;
        if ($denied) $all[$igId] = Carbon::now()->toDateString();
        else unset($all[$igId]);
        $this->settings->set(self::DENIED, json_encode((object) $all));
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
            $metrics = $this->mediaInsights($m['id'], $acc, $m['media_product_type'] ?? 'FEED');
            $postedAt = isset($m['timestamp']) ? Carbon::parse($m['timestamp']) : null;
            $existing = $this->db->table('framio_social_media_insights')->where('media_id', $m['id'])->first();
            // Instagram bu kez vermediyse eldeki sayı kalır; sıfırla ezilmez
            $old = fn (string $column) => (int) ($existing->{$column} ?? 0);

            $row = [
                'account_key' => $acc['ig_id'],
                'media_type' => ($m['media_product_type'] ?? '') === 'REELS' ? 'REELS' : ($m['media_type'] ?? null),
                'permalink' => $m['permalink'] ?? null,
                'caption' => $m['caption'] ?? null,
                'thumbnail' => $m['thumbnail_url'] ?? ($m['media_url'] ?? null),
                'posted_at' => $postedAt,
                'reach' => $metrics['reach'] ?? $old('reach'),
                'views' => $metrics['views'] ?? $old('views'),
                'likes' => $metrics['likes'] ?? (int) ($m['like_count'] ?? 0),
                'comments' => $metrics['comments'] ?? (int) ($m['comments_count'] ?? 0),
                'saves' => $metrics['saved'] ?? $old('saves'),
                'shares' => $metrics['shares'] ?? $old('shares'),
                'profile_visits' => $metrics['profile_visits'] ?? $old('profile_visits'),
                'follows' => $metrics['follows'] ?? $old('follows'),
                'content_type' => ContentTypeClassifier::classify((string) ($m['caption'] ?? '')),
                'snapshot_at' => Carbon::now(),
            ];

            // 24. saat anlık görüntüsü: gönderi 20-48 saat arasındayken bir kez yazılır
            if (isset($metrics['reach']) && $postedAt && (!$existing || $existing->reach_24h === null)) {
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
        if ($n) $this->rememberAccess($acc['ig_id'], !empty($this->denied[$acc['ig_id']]));
        return $n;
    }

    protected function mediaInsights(string $mediaId, array $acc, string $productType): array
    {
        // İzin yoksa her gönderi için yeniden sormak yalnız kota harcar
        if (!empty($this->denied[$acc['ig_id']])) return [];
        $token = $acc['token'];
        // Metrik seti medya türüne göre değişir; desteklenmeyen metrik tüm isteği bozduğu için ikiye bölünür
        $sets = [['reach', 'views', 'likes', 'comments', 'saved', 'shares'], ['profile_visits', 'follows']];
        if ($productType === 'STORY') $sets = [['reach', 'views', 'shares']];
        if ($productType === 'REELS') $sets = [['reach', 'views', 'likes', 'comments', 'saved', 'shares']]; // profil ziyareti ve takip Reels'te yok
        $out = [];
        foreach ($sets as $set) {
            $data = $this->graph->get($mediaId . '/insights', ['metric' => implode(',', $set)], $token);
            if (!$data && in_array($this->graph->lastError, [10, 200], true)) {
                $this->denied[$acc['ig_id']] = true;
                return $out;
            }
            // Bir metrik bu medya türünde desteklenmiyorsa istek tümden düşer; metrikleri tek tek dene
            $batches = $data ? [$data] : ($this->graph->lastError !== 100 ? [] : array_filter(array_map(
                fn ($m) => $this->graph->get($mediaId . '/insights', ['metric' => $m], $token), $set)));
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
        // Hesaba ulaşılamadıysa günün satırı yazılmaz; yoksa takipçi sayısı sıfıra düşmüş görünür
        if (!isset($profile['followers_count'])) return false;
        if (!empty($profile['username'])) {
            $this->graph->rememberUsername($acc['ig_id'], (string) $profile['username']);
        }
        $open = empty($this->denied[$acc['ig_id']]);
        $online = !$open ? null : $this->graph->get($acc['ig_id'] . '/insights', ['metric' => 'online_followers', 'period' => 'lifetime'], $acc['token']);
        $reach = !$open ? null : $this->graph->get($acc['ig_id'] . '/insights', ['metric' => 'reach,profile_views', 'period' => 'day', 'metric_type' => 'total_value'], $acc['token']);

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
        return true;
    }
}
