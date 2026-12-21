<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Illuminate\Database\ConnectionInterface;

/**
 * Gün × saat ısı haritası: takipçilerin çevrimiçi olduğu saatler (online_followers, %60)
 * + hesabın kendi gönderilerinin gerçek etkileşimi (%40). Saatler Europe/Istanbul.
 */
class HeatmapService
{
    public function __construct(protected ConnectionInterface $db)
    {
    }

    /** @return array [weekday 1-7][hour 0-23] => 0..100 */
    public function heatmap(string $accountKey): array
    {
        $grid = [];
        for ($d = 1; $d <= 7; $d++) for ($h = 0; $h < 24; $h++) $grid[$d][$h] = 0.0;

        // 1) Çevrimiçi takipçi (son 28 gün ortalaması; API saatleri UTC → +3)
        $rows = $this->db->table('framio_social_account_daily')->where('account_key', $accountKey)
            ->whereNotNull('online_followers')->where('day', '>=', Carbon::now()->subDays(28)->toDateString())->get();
        $online = array_fill(0, 24, 0.0);
        foreach ($rows as $r) {
            foreach ((json_decode((string) $r->online_followers, true) ?: []) as $utcHour => $count) {
                $online[((int) $utcHour + 3) % 24] += (float) $count;
            }
        }
        $maxOnline = max($online) ?: 1;

        // 2) Kendi gönderi performansı (etkileşim / erişim), gün×saat bazında
        $perf = [];
        $media = $this->db->table('framio_social_media_insights')->where('account_key', $accountKey)
            ->whereNotNull('posted_at')->where('posted_at', '>=', Carbon::now()->subDays(180))->get();
        foreach ($media as $m) {
            $t = Carbon::parse($m->posted_at)->setTimezone('Europe/Istanbul');
            $eng = ($m->likes + 2 * $m->comments + 3 * $m->saves + 3 * $m->shares) / max(1, $m->reach ?: 1);
            $perf[$t->dayOfWeekIso][$t->hour][] = $eng;
        }
        $avg = [];
        foreach ($perf as $d => $hours) foreach ($hours as $h => $vals) $avg[$d][$h] = array_sum($vals) / count($vals);
        $maxPerf = 0;
        foreach ($avg as $hours) foreach ($hours as $v) $maxPerf = max($maxPerf, $v);

        for ($d = 1; $d <= 7; $d++) {
            for ($h = 0; $h < 24; $h++) {
                $o = $online[$h] / $maxOnline;
                $p = $maxPerf > 0 && isset($avg[$d][$h]) ? $avg[$d][$h] / $maxPerf : null;
                $grid[$d][$h] = round(100 * ($p === null ? $o : 0.6 * $o + 0.4 * $p));
            }
        }
        return $grid;
    }

    /** En iyi N gün/saat dilimi */
    public function bestSlots(string $accountKey, int $n = 5): array
    {
        $slots = [];
        foreach ($this->heatmap($accountKey) as $d => $hours) {
            foreach ($hours as $h => $v) {
                if ($h < 8) continue; // gece yarısından sonrası öneri dışı
                $slots[] = ['day' => $d, 'hour' => $h, 'score' => $v];
            }
        }
        usort($slots, fn ($a, $b) => $b['score'] <=> $a['score']);
        return array_slice($slots, 0, $n);
    }

    /** Verilen tarihten sonraki, kadans kurallarına uyan ilk boş en iyi dilim */
    public function nextSlot(string $accountKey, string $role, ?string $company = null): Carbon
    {
        $perWeek = $role === 'showcase' ? 2 : 14;
        $heat = $this->heatmap($accountKey);
        $now = Carbon::now('Europe/Istanbul');

        $best = null;
        for ($i = 0; $i < 14 * 24; $i++) {
            $t = $now->copy()->addHours($i + 1)->minute(0)->second(0);
            if ($t->hour < 9 || $t->hour > 22) continue;
            $score = $heat[$t->dayOfWeekIso][$t->hour] ?? 0;
            if ($best && $score <= $best['score']) continue;
            if (!$this->slotFree($accountKey, $t, $perWeek, $company)) continue;
            $best = ['t' => $t, 'score' => $score];
            if ($score >= 90) break;
        }
        return $best['t'] ?? $now->copy()->addDay()->setTime(20, 0);
    }

    protected function slotFree(string $accountKey, Carbon $t, int $perWeek, ?string $company): bool
    {
        $q = $this->db->table('framio_social_queue')->whereIn('status', ['draft', 'pending', 'success'])
            ->where('payload', 'like', '%"igId":"' . $accountKey . '"%');

        // Aynı gün en fazla 1 (vitrin) / 2 (yayın)
        $sameDay = (clone $q)->whereDate('scheduled_at', $t->toDateString())->count();
        if ($sameDay >= ($perWeek <= 3 ? 1 : 2)) return false;

        // Haftalık kadans
        $week = (clone $q)->whereBetween('scheduled_at', [$t->copy()->startOfWeek(), $t->copy()->endOfWeek()])->count();
        if ($week >= $perWeek) return false;

        // Aynı firma 7 gün içinde tekrar edilmez
        if ($company) {
            $c = (clone $q)->whereBetween('scheduled_at', [$t->copy()->subDays(7), $t->copy()->addDays(7)])
                ->where('payload', 'like', '%' . addcslashes($company, '%_') . '%')->count();
            if ($c > 0) return false;
        }
        return true;
    }
}
