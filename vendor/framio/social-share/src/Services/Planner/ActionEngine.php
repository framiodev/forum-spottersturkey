<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Illuminate\Database\ConnectionInterface;

/**
 * "Performans → aksiyon" kuralları. Paylaşılan içeriklerin istatistiklerini hesap ortalamasıyla
 * karşılaştırır ve Ajans Masası'na öneri üretir. Her gün çalışır; her kural her gönderi için bir kez tetiklenir.
 */
class ActionEngine
{
    public function __construct(
        protected ConnectionInterface $db,
        protected GraphClient $graph,
        protected RecommendationRepository $recs,
        protected HeatmapService $heatmap
    ) {
    }

    public function run(): int
    {
        $before = $this->db->table('framio_social_recommendations')->count();
        foreach ($this->graph->accounts() as $acc) {
            $this->postRules($acc);
            $this->formatRule($acc);
            $this->profileConversionRule($acc);
        }
        $this->dailySuggestion();
        return $this->db->table('framio_social_recommendations')->count() - $before;
    }

    protected function baseline(string $account): array
    {
        $rows = $this->db->table('framio_social_media_insights')->where('account_key', $account)
            ->where('posted_at', '>=', Carbon::now()->subDays(90))->where('posted_at', '<=', Carbon::now()->subDays(2))->get();
        $n = max(1, count($rows));
        return [
            'n' => count($rows),
            'saves' => $rows->sum('saves') / $n,
            'comments' => $rows->sum('comments') / $n,
            'reach' => $rows->sum('reach') / $n,
            'shares' => $rows->sum('shares') / $n,
            'follows' => $rows->sum('follows') / $n,
        ];
    }

    protected function postRules(array $acc): void
    {
        $b = $this->baseline($acc['ig_id']);
        if ($b['n'] < 3) return; // karşılaştırma için yeterli geçmiş yok

        $recent = $this->db->table('framio_social_media_insights')->where('account_key', $acc['ig_id'])
            ->where('posted_at', '>=', Carbon::now()->subDays(10))->where('posted_at', '<=', Carbon::now()->subHours(20))->get();

        foreach ($recent as $m) {
            $label = $this->label($m);
            $p = ['media_id' => $m->media_id, 'permalink' => $m->permalink, 'candidate_id' => $m->candidate_id];

            if ($m->saves >= max(5, 2 * $b['saves'])) {
                $this->recs->add('seri', "Seriye dönüştür: {$label}",
                    "Bu gönderi ortalamanın " . round($m->saves / max(1, $b['saves']), 1) . " katı kaydedildi ({$m->saves}). "
                    . "Aynı firma / model / hikâye tipinde 2-3 devam içeriği planlayın. Adaylar listesinde benzerleri işaretlendi.",
                    $p + ['similar' => $this->similarCandidates($m)], $acc['ig_id'], 85, "seri:{$m->media_id}");
            }

            if ($m->comments >= max(5, 2 * $b['comments'])) {
                $this->recs->add('takip', "Takip gönderisi: {$label}",
                    "Yorumlar ortalamanın üstünde ({$m->comments}). Gelen kutusundaki 'bilgi' yorumlarından bir 'Sizden gelenler' carousel'i "
                    . "hazırlayın ve katkıları ilgili forum konusuna not olarak ekleyin.",
                    $p, $acc['ig_id'], 75, "takip:{$m->media_id}");
            }

            if ($acc['role'] === 'feed' && $m->reach >= 2 * $b['reach'] && ($m->saves + $m->shares) >= 2 * ($b['saves'] + $b['shares'])) {
                $this->recs->add('vitrine_tasi', "Vitrine taşı: {$label}",
                    "Yayın hesabında beklenenin üstünde performans. Vitrin hesabı için farklı formatta (carousel / Reels) "
                    . "ve hikâye odaklı bir taslak hazırlayın. Tekrar koruması 'vitrine taşı' akışında bu görsele izin verir.",
                    $p + ['promotion' => true], $acc['ig_id'], 80, "tasi:{$m->media_id}");
            }

            if ($b['reach'] > 0 && $m->reach < 0.5 * $b['reach'] && $m->posted_at < Carbon::now()->subDays(3)) {
                $t = Carbon::parse($m->posted_at)->setTimezone('Europe/Istanbul');
                $best = $this->heatmap->bestSlots($acc['ig_id'], 1)[0] ?? null;
                $tips = [];
                if ($best && abs($best['hour'] - $t->hour) >= 3) $tips[] = "paylaşım saati ({$t->format('H:i')}) en iyi saatten ({$best['hour']}:00) uzak";
                if (mb_strlen(trim(strtok((string) $m->caption, "\n") ?: '')) > 90) $tips[] = 'ilk satır uzun, kanca zayıf';
                if (!str_contains((string) $m->caption, '?')) $tips[] = 'açıklama soru ile bitmiyor';
                $this->recs->add('dusuk', "Beklenenin altında: {$label}",
                    'Erişim ortalamanın yarısının altında. Olası nedenler: ' . ($tips ? implode(', ', $tips) : 'içerik tipi bu hesapta zayıf') . '.',
                    $p, $acc['ig_id'], 40, "dusuk:{$m->media_id}");
            }
        }
    }

    protected function formatRule(array $acc): void
    {
        $rows = $this->db->table('framio_social_media_insights')->where('account_key', $acc['ig_id'])
            ->where('posted_at', '>=', Carbon::now()->subDays(60))->get()->groupBy('media_type');
        $score = [];
        foreach ($rows as $type => $items) {
            if (count($items) < 2) continue;
            $score[$type] = $items->avg(fn ($m) => ($m->saves * 3 + $m->shares * 3 + $m->comments * 2 + $m->likes) / max(1, $m->reach));
        }
        if (isset($score['REELS'], $score['CAROUSEL_ALBUM']) && $score['REELS'] > 1.5 * $score['CAROUSEL_ALBUM']) {
            $this->recs->add('format', 'Reels ağırlığını artırın',
                'Son 60 günde Reels, carousel\'e göre ' . round($score['REELS'] / $score['CAROUSEL_ALBUM'], 1) . ' kat daha iyi etkileşim aldı. '
                . 'Özel çekimlerin önce Reels versiyonunu paylaşın.', $score, $acc['ig_id'], 60, 'format:reels:' . Carbon::now()->format('Y-W'));
        } elseif (isset($score['REELS'], $score['CAROUSEL_ALBUM']) && $score['CAROUSEL_ALBUM'] > 1.5 * $score['REELS']) {
            $this->recs->add('format', 'Carousel ağırlığını artırın',
                'Son 60 günde carousel gönderiler Reels\'ten belirgin şekilde iyi gitti. Hikâye anlatan çok kareli formatlara öncelik verin.',
                $score, $acc['ig_id'], 60, 'format:carousel:' . Carbon::now()->format('Y-W'));
        }
    }

    protected function profileConversionRule(array $acc): void
    {
        $rows = $this->db->table('framio_social_media_insights')->where('account_key', $acc['ig_id'])
            ->where('posted_at', '>=', Carbon::now()->subDays(30))->get();
        $reach = $rows->sum('reach');
        $visits = $rows->sum('profile_visits');
        $follows = $rows->sum('follows');
        if ($reach > 1000 && $visits > 0 && $follows / $visits < 0.05) {
            $this->recs->add('profil', 'Profil ziyaretçiyi takipçiye çevirmiyor',
                "Son 30 günde {$visits} profil ziyaretine karşılık {$follows} takip (%" . round(100 * $follows / $visits, 1) . "). "
                . 'Biyografideki vaadi, sabitlenmiş 3 gönderiyi ve öne çıkanları gözden geçirin; açıklamaların sonuna takip çağrısı ekleyin.',
                compact('reach', 'visits', 'follows'), $acc['ig_id'], 70, 'profil:' . $acc['ig_id'] . ':' . Carbon::now()->format('Y-m'));
        }
    }

    /** Her gün, her hesap için en yüksek puanlı aday + en iyi saat (bayat/duplicate önerileri temizler) */
    protected function dailySuggestion(): void
    {
        // Daha önce önerilip sonradan duplicate/published olmuş veya başlığı eski olan önerileri temizle
        $openDaily = $this->db->table('framio_social_recommendations')
            ->where('status', 'new')->where('type', 'gunun_onerisi')->get();
        foreach ($openDaily as $rec) {
            $p = json_decode((string) $rec->payload, true) ?: [];
            $cid = (int) ($p['candidate_id'] ?? 0);
            $cand = $cid ? $this->db->table('framio_social_candidates')->where('id', $cid)->first() : null;
            if (!$cand || $cand->status !== 'new' || str_contains((string) $rec->title, '[framio-image') || str_contains((string) $rec->title, '[spotter-image')) {
                $this->db->table('framio_social_recommendations')->where('id', $rec->id)->delete();
            }
        }

        foreach (['showcase', 'feed'] as $role) {
            $acc = collect($this->graph->accounts())->firstWhere('role', $role);
            if (!$acc) continue;
            if ($role === 'showcase') {
                // Vitrin hesabı "paylaşım yapmış olmak için" zorlanmaz: son 3 günde planlı/paylaşılmış gönderi varsa önerme
                $recentShowcase = $this->db->table('framio_social_queue')
                    ->whereIn('status', ['draft', 'pending', 'success'])
                    ->where('payload', 'like', '%"igId":"' . $acc['ig_id'] . '"%')
                    ->where('scheduled_at', '>=', Carbon::now('Europe/Istanbul')->subDays(3))
                    ->exists();
                if ($recentShowcase) continue;
            }
            $c = $this->db->table('framio_social_candidates')->where('status', 'new')->where('target', $role)
                ->when($role === 'showcase', fn ($q) => $q->where('score', '>=', 55))
                ->orderBy('score', 'desc')->first();
            if (!$c) continue;
            $slot = $this->heatmap->nextSlot($acc['ig_id'], $role, $c->company);
            $imgs = json_decode((string) $c->images, true) ?: [];
            $bd = json_decode((string) $c->score_breakdown, true) ?: [];
            $why = !empty($bd['why']) ? (' ' . $bd['why']) : '';
            $this->recs->add('gunun_onerisi',
                ($role === 'showcase' ? 'Vitrin' : 'Yayın') . " hesabı için önerilen: " . ($c->title ?: '#' . $c->post_id),
                "Puan {$c->score}. Önerilen zaman: " . $slot->locale('tr')->isoFormat('dddd HH:mm') . ".{$why}",
                [
                    'candidate_id' => $c->id,
                    'discussion_id' => $c->discussion_id,
                    'target' => $role,
                    'scheduled_at' => $slot->toDateTimeString(),
                    'image' => $imgs[0] ?? null,
                    'plate' => $c->plate,
                    'company' => $c->company,
                    'model' => $c->model,
                    'score' => $c->score,
                ],
                $acc['ig_id'], 90, "gunun:{$role}:" . Carbon::now('Europe/Istanbul')->toDateString());
        }
    }

    protected function similarCandidates(object $m): array
    {
        $c = $m->candidate_id ? $this->db->table('framio_social_candidates')->where('id', $m->candidate_id)->first() : null;
        if (!$c) return [];
        return $this->db->table('framio_social_candidates')->where('status', 'new')->where('id', '!=', $c->id)
            ->where(function ($q) use ($c) {
                if ($c->company) $q->orWhere('company', $c->company);
                if ($c->model) $q->orWhere('model', $c->model);
            })->orderBy('score', 'desc')->limit(5)->pluck('id')->all();
    }

    protected function label(object $m): string
    {
        $first = trim((string) strtok((string) $m->caption, "\n"));
        return $first !== '' ? mb_substr($first, 0, 70) : ('#' . $m->media_id);
    }
}
