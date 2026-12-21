<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Illuminate\Database\ConnectionInterface;

/**
 * Tekrar paylaşım koruması.
 *  - Aynı görsel (dHash mesafesi <= 6) aynı hesapta  → engellenir
 *  - Aynı görsel diğer hesapta                         → yalnızca "yukarı taşı" ile izinli
 *  - Aynı plaka, aynı hesapta, son 90 gün              → engellenir (hikâye istisnası hariç)
 *  - Aynı forum gönderisi aynı hesapta                 → engellenir
 */
class DuplicateGuard
{
    const HASH_THRESHOLD = 6;
    const PLATE_COOLDOWN_DAYS = 90;

    public function __construct(protected ConnectionInterface $db)
    {
    }

    /**
     * @return array{allowed:bool, reason:?string, match:?object}
     */
    public function check(string $accountKey, ?int $postId, ?string $plate, ?string $imageHash, bool $storyException = false, bool $promotion = false): array
    {
        $table = $this->db->table('framio_social_published');

        if ($postId) {
            $hit = (clone $table)->where('account_key', $accountKey)->where('post_id', $postId)->first();
            if ($hit) {
                return ['allowed' => false, 'reason' => 'Bu forum gönderisi bu hesapta zaten paylaşıldı.', 'match' => $hit];
            }
        }

        if ($imageHash) {
            $prefix = substr($imageHash, 0, 2);
            $rows = (clone $table)->whereNotNull('image_hash')->get(['id', 'account_key', 'image_hash', 'permalink', 'published_at']);
            foreach ($rows as $row) {
                if (ImageFingerprint::distance($imageHash, $row->image_hash) <= self::HASH_THRESHOLD) {
                    if ($row->account_key === $accountKey) {
                        return ['allowed' => false, 'reason' => 'Aynı görsel bu hesapta daha önce paylaşıldı.', 'match' => $row];
                    }
                    if (!$promotion) {
                        return ['allowed' => false, 'reason' => 'Aynı görsel diğer hesapta paylaşıldı; yalnızca "vitrine taşı" akışıyla paylaşılabilir.', 'match' => $row];
                    }
                }
            }
        }

        if ($plate && !$storyException) {
            $since = Carbon::now()->subDays(self::PLATE_COOLDOWN_DAYS);
            $hit = (clone $table)->where('account_key', $accountKey)
                ->where('plate', PlateExtractor::normalize($plate))
                ->where('published_at', '>=', $since)
                ->first();
            if ($hit) {
                return ['allowed' => false, 'reason' => 'Bu plaka son ' . self::PLATE_COOLDOWN_DAYS . ' günde bu hesapta paylaşıldı.', 'match' => $hit];
            }
        }

        return ['allowed' => true, 'reason' => null, 'match' => null];
    }

    public function record(array $data): void
    {
        $this->db->table('framio_social_published')->insert([
            'account_key' => (string) $data['account_key'],
            'media_id' => $data['media_id'] ?? null,
            'queue_id' => $data['queue_id'] ?? null,
            'post_id' => $data['post_id'] ?? null,
            'plate' => !empty($data['plate']) ? PlateExtractor::normalize($data['plate']) : null,
            'image_hash' => $data['image_hash'] ?? null,
            'permalink' => $data['permalink'] ?? null,
            'source' => $data['source'] ?? 'queue',
            'published_at' => $data['published_at'] ?? Carbon::now(),
            'created_at' => Carbon::now(),
        ]);
    }
}
