<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Illuminate\Database\ConnectionInterface;

class RecommendationRepository
{
    public function __construct(protected ConnectionInterface $db)
    {
    }

    /** Aynı dedupe anahtarı varsa tekrar eklemez */
    public function add(string $type, string $title, string $body = '', array $payload = [], ?string $account = null, int $priority = 50, ?string $dedupe = null): void
    {
        if ($dedupe && $this->db->table('framio_social_recommendations')->where('dedupe_key', $dedupe)->exists()) {
            return;
        }
        $this->db->table('framio_social_recommendations')->insert([
            'type' => $type,
            'account_key' => $account,
            'title' => mb_substr($title, 0, 255),
            'body' => $body,
            'payload' => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            'dedupe_key' => $dedupe,
            'priority' => max(0, min(100, $priority)),
            'status' => 'new',
            'created_at' => Carbon::now(),
            'updated_at' => Carbon::now(),
        ]);
    }
}
