<?php

namespace Framio\SocialShare\Services\Planner;

use Flarum\Settings\SettingsRepositoryInterface;

/**
 * Bir adayın organik etkileşim potansiyelini 0–100 arası puanlar ve hedef hesabı belirler.
 * Ağırlıklar ayarlardan okunur (framio-social-share.planner_weights); 3. aşamada
 * gerçek performansa göre güncellenecek.
 */
class PotentialScorer
{
    const DEFAULT_WEIGHTS = [
        'story' => 35,     // hikâye derinliği
        'visual' => 30,    // görsel kalite (editör işareti + portfolyo + çözünürlük)
        'pattern' => 20,   // referans kalıp uyumu (4. aşamaya kadar içerik tipinden tahmin)
        'forum' => 10,     // forumdaki ilk ilgi
        'fresh' => 5,      // güncellik
    ];

    const STORY_KEYWORDS = [
        'first' => ['ilk ', 'türkiye\'de ilk', 'ilk defa', 'ilk kez', 'lansman', 'teslim'],
        'last' => ['son ', 'veda', 'emekli', 'filodan ayrıl', 'devrin', 'hurda', 'satıldı'],
        'rare' => ['nadir', 'tek ', 'özel sipariş', 'sınırlı', 'prestige', 'egzotik', 'mirrorcam', 'kamera ayna', 'mercekli'],
        'transfer' => ['geçti', 'transfer', 'el değiştir', 'bünyesine katıldı', 'filosuna katıl', 'bireysel'],
        'milestone' => ['100. yıl', 'yıl dönümü', 'kuşağı', 'yatırım'],
    ];

    public function __construct(protected SettingsRepositoryInterface $settings)
    {
    }

    public function weights(): array
    {
        $raw = json_decode((string) $this->settings->get('framio-social-share.planner_weights', ''), true);
        return is_array($raw) ? array_merge(self::DEFAULT_WEIGHTS, $raw) : self::DEFAULT_WEIGHTS;
    }

    public function storySignals(string $text): array
    {
        $text = mb_strtolower($text, 'UTF-8');
        $hits = [];
        foreach (self::STORY_KEYWORDS as $type => $words) {
            foreach ($words as $w) {
                if (str_contains($text, $w)) {
                    $hits[] = $type;
                    break;
                }
            }
        }
        return $hits;
    }

    /**
     * @param array $c aday: plate_firms, plate_records, story_signals[], showcase_flag, in_portfolio,
     *                 image_count, forum_likes, forum_replies, age_days
     */
    public function score(array $c): array
    {
        $w = $this->weights();
        $signals = $c['story_signals'] ?? [];

        // Hikâye: firma değişimi en güçlü sinyal (hayat hikâyesi), ardından ilk/son/nadir
        $firms = (int) ($c['plate_firms'] ?? 0);
        $story = min(1, max(0, ($firms - 1) / 4)) * 0.55
            + min(1, count($signals) / 2) * 0.45;

        // Görsel: optik kalite motoru (0-100) + editör işareti + portfolyo
        $optical = isset($c['optical_score']) ? max(0, min(100, (int) $c['optical_score'])) / 100 : null;
        if (!empty($c['showcase_flag'])) {
            $visual = 1.0;
        } elseif ($optical !== null) {
            $visual = min(1.0, $optical * 0.85 + (!empty($c['in_portfolio']) ? 0.25 : 0));
        } else {
            $visual = (!empty($c['in_portfolio']) ? 0.65 : min(0.55, 0.35 + 0.1 * (int) ($c['image_count'] ?? 1)));
        }

        // Kalıp uyumu: referans analizine kadar, referanslarda iyi giden tiplere sabit ön değer
        $pattern = 0.3;
        if (in_array('last', $signals, true)) $pattern = 1.0;          // "bir devrin sonu"
        elseif ($firms >= 3) $pattern = 0.9;                            // "hayat hikâyesi"
        elseif (in_array('first', $signals, true)) $pattern = 0.8;     // "ilk/tek"
        elseif (in_array('rare', $signals, true)) $pattern = 0.7;

        $forum = min(1, ((int) ($c['forum_likes'] ?? 0) + 2 * (int) ($c['forum_replies'] ?? 0)) / 20);

        $age = (int) ($c['age_days'] ?? 0);
        $fresh = $age <= 3 ? 1 : ($age <= 14 ? 0.5 : 0.1);

        $parts = [
            'story' => round($story * $w['story'], 1),
            'visual' => round($visual * $w['visual'], 1),
            'pattern' => round($pattern * $w['pattern'], 1),
            'forum' => round($forum * $w['forum'], 1),
            'fresh' => round($fresh * $w['fresh'], 1),
        ];
        $total = (int) round(min(100, array_sum($parts) * 100 / max(1, array_sum($w))));
        $isUrban = !empty($c['is_urban']);
        $outdatedFirm = !empty($c['outdated_firm']);
        $tightCrop = !empty($c['tight_crop']);

        if ($isUrban) {
            $total = max(0, $total - 35);
            $parts['urban_penalty'] = -35;
        }
        if ($outdatedFirm) {
            $total = max(0, $total - 20);
            $parts['outdated_firm_penalty'] = -20;
        }
        if ($tightCrop) {
            $total = max(0, $total - 15);
            $parts['tight_crop_penalty'] = -15;
        }

        $target = 'skip';
        $hasStrongStory = $firms >= 2 || count($signals) >= 2;
        if (!$isUrban && !$tightCrop && (
            ($total >= 70 && (!empty($c['showcase_flag']) || !empty($c['in_portfolio'])))
            || ($total >= 55 && $hasStrongStory)
            || !empty($c['showcase_flag'])
        )) {
            $target = 'showcase';
        } elseif ($total >= 35) {
            $target = 'feed';
        }

        return ['score' => $total, 'breakdown' => $parts, 'target' => $target];
    }
}
