<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use GuzzleHttp\Client;
use Illuminate\Database\ConnectionInterface;

/**
 * 24/7 marka hesapları içinde yaşayan AI Sosyal Medya Büyüme Danışmanı.
 * Hesap istatistikleri, referans rakipler, gelen kutusu ve forum adaylarını birlikte
 * analiz ederek somut büyüme, Reels, collab, seri, format ve profil önerileri üretir.
 */
class GrowthAdvisorService
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected GraphClient $graph,
        protected RecommendationRepository $recs
    ) {
    }

    public function advise(): array
    {
        $apiKey = trim((string) (
            $this->settings->get('framio-social-share.gemini_api_key', '')
            ?: $this->settings->get('framio-social-share.ai_api_key', '')
        ));

        if ($apiKey === '') {
            throw new \InvalidArgumentException('AI Büyüme Danışmanı için Admin → Framio Social Share ayarlarında Gemini API anahtarı tanımlı olmalı.');
        }

        $context = $this->buildContext();
        $prompt = "Sen Spotters Turkey'nin kıdemli sosyal medya büyüme stratejisti ve ajans direktörüsün.\n"
            . "HEDEFLERİMİZ:\n"
            . "- @spottersturkey (Vitrin): Şu an ~850 takipçi → ivedi hedef 3.000-4.000 sadık, yüksek etkileşimli takipçi. Paylaşım yapmış olmak için değil, sadece en kaliteli fotoğraf ve hikâyeler (haftada 1-2 bile olabilir). Hedef kalite: @busspotter_tr, @ulasimturkey, @tr_truckspotter.\n"
            . "- @spottersturkeycom (Yayın Akışı): Şu an ~4.500 takipçi → kısa sürede 10.000 takipçi barajına ulaşmak, bilinirlik ve düzenli arşiv akışı.\n\n"
            . "CANLI VERİ ÖZETİ (JSON):\n" . json_encode($context, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n"
            . "Bu verilere dayanarak SADECE forumdan paylaşım önerisi değil, gerçek bir sosyal medya danışmanı gibi 5 somut büyüme aksiyonu üret.\n"
            . "Kategoriler: reels, collab, seri, profil, format, reklam.\n"
            . "SADECE geçerli bir JSON dizisi döndür (başka metin yazma):\n"
            . "[{\"title\":\"Kısa vurucu başlık\",\"category\":\"reels|collab|seri|profil|format|reklam\",\"account\":\"@spottersturkey|@spottersturkeycom|Her iki hesap\",\"body\":\"Neden bunu yapmalıyız (veriye dayalı) ve adım adım ne yapılmalı (2-4 cümle)\",\"priority\":85}]";

        $client = new Client(['timeout' => 30]);
        $res = $client->post("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={$apiKey}", [
            'json' => [
                'contents' => [['parts' => [['text' => $prompt]]]],
                'generationConfig' => ['responseMimeType' => 'application/json'],
            ],
        ]);
        $data = json_decode((string) $res->getBody(), true);
        $raw = (string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? '[]');
        $items = json_decode($raw, true);
        if (!is_array($items)) {
            return [];
        }

        $saved = [];
        $today = Carbon::now('Europe/Istanbul')->toDateString();
        foreach (array_slice($items, 0, 6) as $idx => $it) {
            $title = trim((string) ($it['title'] ?? ''));
            $body = trim((string) ($it['body'] ?? ''));
            if ($title === '' || $body === '') continue;
            $cat = (string) ($it['category'] ?? 'danisman');
            $accLabel = (string) ($it['account'] ?? '');
            $fullTitle = $accLabel ? "[{$accLabel}] {$title}" : $title;
            $prio = min(98, max(60, (int) ($it['priority'] ?? 85)));
            $this->recs->add(
                'danisman',
                $fullTitle,
                $body,
                ['category' => $cat, 'account' => $accLabel],
                null,
                $prio,
                "danisman:{$today}:{$idx}:" . substr(md5($title), 0, 6)
            );
            $saved[] = ['title' => $fullTitle, 'category' => $cat, 'body' => $body];
        }
        return $saved;
    }

    protected function buildContext(): array
    {
        $accounts = [];
        foreach ($this->graph->accounts() as $a) {
            $k = $a['ig_id'];
            $last = $this->db->table('framio_social_account_daily')->where('account_key', $k)->orderBy('day', 'desc')->first();
            $topPosts = $this->db->table('framio_social_media_insights')->where('account_key', $k)
                ->orderBy('saves', 'desc')->limit(4)->get(['caption', 'media_type', 'reach', 'likes', 'comments', 'saves', 'posted_at'])
                ->map(fn ($m) => [
                    'hook' => mb_substr(trim((string) strtok((string) $m->caption, "\n")), 0, 70),
                    'type' => $m->media_type, 'reach' => $m->reach, 'likes' => $m->likes, 'comments' => $m->comments, 'saves' => $m->saves,
                ])->all();
            $accounts[] = [
                'name' => '@' . $a['name'],
                'role' => $a['role'],
                'followers' => (int) ($last->followers ?? 0),
                'top_posts' => $topPosts,
            ];
        }

        $refs = $this->db->table('framio_social_reference_accounts')->where('active', true)->get(['username', 'followers', 'avg_er', 'top_er'])
            ->map(function ($r) {
                $top = $this->db->table('framio_social_reference_media')->where('username', $r->username)
                    ->orderBy('er', 'desc')->limit(3)->get(['media_type', 'likes', 'comments', 'caption'])
                    ->map(fn ($m) => [
                        'type' => $m->media_type, 'likes' => $m->likes, 'comments' => $m->comments,
                        'hook' => mb_substr(trim((string) strtok((string) $m->caption, "\n")), 0, 70),
                    ])->all();
                return ['username' => '@' . $r->username, 'followers' => $r->followers, 'top' => $top];
            })->all();

        $topCandidates = $this->db->table('framio_social_candidates')->where('status', 'new')
            ->orderBy('score', 'desc')->limit(6)->get(['title', 'plate', 'company', 'score', 'target', 'plate_firms'])
            ->all();

        $inboxBrands = $this->db->table('framio_social_inbox')->where('status', 'new')
            ->whereIn('category', ['marka', 'soru'])->orderBy('posted_at', 'desc')->limit(5)
            ->get(['username', 'category', 'text'])->all();

        return [
            'accounts' => $accounts,
            'references' => $refs,
            'top_forum_candidates' => $topCandidates,
            'inbox_highlights' => $inboxBrands,
        ];
    }
}
