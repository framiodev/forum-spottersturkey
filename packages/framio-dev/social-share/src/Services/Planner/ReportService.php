<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use Illuminate\Contracts\Mail\Mailer;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Mail\Message;

/**
 * Haftalık ajans raporu: büyüme, en iyi/en kötü gönderi, içerik tipi performansı,
 * referanslarda öne çıkanlar, gelecek hafta için önerilen takvim.
 */
class ReportService
{
    public function __construct(
        protected ConnectionInterface $db,
        protected GraphClient $graph,
        protected HeatmapService $heatmap,
        protected SettingsRepositoryInterface $settings
    ) {
    }

    public function build(?Carbon $weekStart = null): array
    {
        $start = ($weekStart ?? Carbon::now('Europe/Istanbul')->subWeek())->copy()->startOfWeek();
        $end = $start->copy()->endOfWeek();
        $report = ['week_start' => $start->toDateString(), 'week_end' => $end->toDateString(), 'accounts' => []];

        foreach ($this->graph->accounts() as $acc) {
            $k = $acc['ig_id'];
            $f0 = $this->db->table('framio_social_account_daily')->where('account_key', $k)->where('day', '<=', $start->toDateString())->orderBy('day', 'desc')->value('followers');
            $f1 = $this->db->table('framio_social_account_daily')->where('account_key', $k)->where('day', '<=', $end->toDateString())->orderBy('day', 'desc')->value('followers');
            $posts = $this->db->table('framio_social_media_insights')->where('account_key', $k)->whereBetween('posted_at', [$start, $end])->get();
            $scoreFn = fn ($m) => $m->saves * 3 + $m->shares * 3 + $m->comments * 2 + $m->likes;
            $sorted = $posts->sortByDesc($scoreFn)->values();

            $types = $this->db->table('framio_social_media_insights')->where('account_key', $k)
                ->where('posted_at', '>=', Carbon::now()->subDays(90))->get()->groupBy('content_type')
                ->map(fn ($g) => ['count' => count($g), 'avg_saves' => round($g->avg('saves'), 1), 'avg_reach' => (int) $g->avg('reach'), 'avg_comments' => round($g->avg('comments'), 1)])
                ->sortByDesc('avg_saves')->all();

            $report['accounts'][$k] = [
                'name' => $acc['name'],
                'role' => $acc['role'],
                'followers_start' => (int) $f0,
                'followers_end' => (int) $f1,
                'followers_delta' => (int) $f1 - (int) $f0,
                'posts' => count($posts),
                'reach' => (int) $posts->sum('reach'),
                'saves' => (int) $posts->sum('saves'),
                'comments' => (int) $posts->sum('comments'),
                'best' => $sorted->first() ? $this->brief($sorted->first()) : null,
                'worst' => count($sorted) > 1 ? $this->brief($sorted->last()) : null,
                'content_types' => $types,
                'best_slots' => $this->heatmap->bestSlots($k, 5),
            ];
        }

        $report['references'] = $this->db->table('framio_social_reference_media')->whereBetween('posted_at', [$start, $end])
            ->orderBy('er', 'desc')->limit(5)->get(['username', 'permalink', 'likes', 'comments', 'er', 'caption'])
            ->map(fn ($r) => ['username' => $r->username, 'permalink' => $r->permalink, 'likes' => $r->likes, 'comments' => $r->comments,
                'er' => (float) $r->er, 'type' => ContentTypeClassifier::label(ContentTypeClassifier::classify((string) $r->caption))])->all();

        $report['next_week'] = $this->db->table('framio_social_queue')->whereIn('status', ['draft', 'pending'])
            ->whereBetween('scheduled_at', [$end->copy()->addSecond(), $end->copy()->addWeek()])
            ->orderBy('scheduled_at')->get(['id', 'status', 'scheduled_at', 'payload'])
            ->map(function ($q) {
                $p = json_decode((string) $q->payload, true) ?: [];
                return ['id' => $q->id, 'status' => $q->status, 'at' => $q->scheduled_at, 'target' => $p['planner']['target'] ?? null,
                    'text' => mb_substr((string) ($p['message'] ?? ''), 0, 90)];
            })->all();

        $report['open_recommendations'] = $this->db->table('framio_social_recommendations')->where('status', 'new')
            ->orderBy('priority', 'desc')->limit(8)->get(['type', 'title'])->all();

        $this->db->table('framio_social_reports')->updateOrInsert(
            ['week_start' => $start->toDateString()],
            ['body' => json_encode($report, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), 'created_at' => Carbon::now()]
        );
        return $report;
    }

    public function email(array $report): int
    {
        $to = array_filter(array_map('trim', explode(',', (string) $this->settings->get('framio-social-share.planner_report_emails', ''))));
        if (!$to) return 0;
        $text = $this->toText($report);
        $mailer = resolve(Mailer::class);
        foreach ($to as $addr) {
            $mailer->raw($text, function (Message $m) use ($addr, $report) {
                $m->to($addr)->subject('Spotters Turkey – Haftalık Sosyal Medya Raporu (' . $report['week_start'] . ')');
            });
        }
        return count($to);
    }

    public function toText(array $r): string
    {
        $days = [1 => 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
        $out = "HAFTALIK AJANS RAPORU {$r['week_start']} – {$r['week_end']}\n\n";
        foreach ($r['accounts'] as $a) {
            $out .= "■ {$a['name']} (" . ($a['role'] ?: 'hesap') . ")\n"
                . "  Takipçi: {$a['followers_start']} → {$a['followers_end']} (" . sprintf('%+d', $a['followers_delta']) . ")\n"
                . "  Gönderi: {$a['posts']} | Erişim: {$a['reach']} | Kaydetme: {$a['saves']} | Yorum: {$a['comments']}\n";
            if ($a['best']) $out .= "  En iyi: {$a['best']['title']} ({$a['best']['saves']} kayıt, {$a['best']['reach']} erişim) {$a['best']['permalink']}\n";
            if ($a['worst']) $out .= "  En zayıf: {$a['worst']['title']} ({$a['worst']['reach']} erişim)\n";
            $slots = array_map(fn ($s) => $days[$s['day']] . ' ' . $s['hour'] . ':00', $a['best_slots']);
            $out .= '  En iyi saatler: ' . implode(', ', $slots) . "\n\n";
        }
        if ($r['references']) {
            $out .= "■ Referanslarda öne çıkanlar\n";
            foreach ($r['references'] as $x) $out .= "  @{$x['username']} – {$x['type']} – {$x['likes']} beğeni / {$x['comments']} yorum {$x['permalink']}\n";
            $out .= "\n";
        }
        if ($r['open_recommendations']) {
            $out .= "■ Açık öneriler\n";
            foreach ($r['open_recommendations'] as $x) $out .= "  - {$x->title}\n";
        }
        return $out;
    }

    protected function brief(object $m): array
    {
        return ['title' => mb_substr(trim((string) strtok((string) $m->caption, "\n")) ?: '#' . $m->media_id, 0, 70),
            'permalink' => $m->permalink, 'reach' => $m->reach, 'saves' => $m->saves, 'comments' => $m->comments,
            'type' => ContentTypeClassifier::label((string) $m->content_type)];
    }
}
