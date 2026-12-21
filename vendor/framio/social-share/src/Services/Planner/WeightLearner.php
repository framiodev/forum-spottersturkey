<?php

namespace Framio\SocialShare\Services\Planner;

use Flarum\Settings\SettingsRepositoryInterface;
use Illuminate\Database\ConnectionInterface;

/**
 * Öğrenme döngüsü: Ajans Masası'ndan yayınlanan gönderilerde, puan bileşenlerinin gerçek performansla
 * (kaydetme+paylaşım+yorum / erişim) ilişkisine bakar ve ağırlıkları kademeli (en fazla ±%30) günceller.
 */
class WeightLearner
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected PotentialScorer $scorer
    ) {
    }

    public function learn(int $minSamples = 12): array
    {
        $rows = $this->db->table('framio_social_media_insights as i')
            ->join('framio_social_candidates as c', 'c.id', '=', 'i.candidate_id')
            ->where('i.reach', '>', 0)
            ->get(['c.score_breakdown', 'i.reach', 'i.saves', 'i.shares', 'i.comments']);

        if (count($rows) < $minSamples) {
            return ['updated' => false, 'reason' => 'Yeterli örnek yok (' . count($rows) . "/{$minSamples})."];
        }

        $perf = $rows->map(fn ($r) => ($r->saves * 3 + $r->shares * 3 + $r->comments * 2) / $r->reach)->all();
        $weights = $this->scorer->weights();
        $new = [];

        foreach (array_keys($weights) as $k) {
            $x = $rows->map(fn ($r) => (float) ((json_decode((string) $r->score_breakdown, true) ?: [])[$k] ?? 0))->all();
            $corr = $this->pearson($x, $perf);
            // Pozitif ilişki → ağırlık artar, negatif → azalır; tek seferde en fazla %30
            $new[$k] = max(2, $weights[$k] * (1 + max(-0.3, min(0.3, $corr * 0.5))));
        }

        $sum = array_sum($new);
        $new = array_map(fn ($v) => round(100 * $v / $sum, 1), $new);
        $this->settings->set('framio-social-share.planner_weights', json_encode($new));

        return ['updated' => true, 'samples' => count($rows), 'old' => $weights, 'new' => $new];
    }

    protected function pearson(array $x, array $y): float
    {
        $n = count($x);
        if ($n < 3) return 0;
        $mx = array_sum($x) / $n;
        $my = array_sum($y) / $n;
        $num = $dx = $dy = 0;
        for ($i = 0; $i < $n; $i++) {
            $a = $x[$i] - $mx;
            $b = $y[$i] - $my;
            $num += $a * $b;
            $dx += $a * $a;
            $dy += $b * $b;
        }
        return ($dx > 0 && $dy > 0) ? $num / sqrt($dx * $dy) : 0;
    }
}
