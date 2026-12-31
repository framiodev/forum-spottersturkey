<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\SafeClient as Client;
use Illuminate\Contracts\Mail\Mailer;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Mail\Message;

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
        $apiKey = GeminiKeys::first($this->settings);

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
        $res = $client->post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={$apiKey}", [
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

    /**
     * Günlük / haftalık / aylık büyüme + detaylı Reels (çekim, ses, kurgu, senaryo) bülteni üretir ve e-posta ile gönderir.
     */
    public function sendDigest(string $period = 'daily'): array
    {
        $period = in_array($period, ['daily', 'weekly', 'monthly'], true) ? $period : 'daily';
        $apiKey = GeminiKeys::first($this->settings);
        if ($apiKey === '') {
            throw new \InvalidArgumentException('Gemini API anahtarı tanımlı değil.');
        }

        $context = $this->buildContext();
        $topReels = $this->db->table('framio_social_reference_media')
            ->where('media_type', 'REELS')
            ->orderBy('er', 'desc')
            ->limit(12)
            ->get(['username', 'likes', 'comments', 'er', 'permalink', 'caption'])
            ->map(fn ($m) => [
                'account' => '@' . $m->username,
                'likes' => $m->likes,
                'comments' => $m->comments,
                'er' => $m->er,
                'hook' => mb_substr(trim((string) strtok((string) $m->caption, "\n")), 0, 90),
            ])->all();

        $scope = match ($period) {
            'weekly' => "HAFTALIK BÜLTEN: 1) Bu haftanın büyüme stratejisi (3 madde), 2) Bu hafta çekilecek 3 detaylı REELS senaryosu (@spottersturkey Vitrin ve @spottersturkeycom Yayın için ayrı ayrı).",
            'monthly' => "AYLIK STRATEJİ & PRODÜKSİYON PLANI: 1) @spottersturkey (3-4K hedefi) ve @spottersturkeycom (10K hedefi) için aylık yol haritası, 2) Ay boyunca çekilecek 5 büyük prodüksiyon REELS konsepti + collab fikirleri.",
            default => "GÜNLÜK BÜLTEN: 1) Bugün yapılacak en yüksek etkili 2 büyüme aksiyonu, 2) Bugün/yarın çekilebilecek 1 vurucu REELS fikri.",
        };

        $prompt = "Sen Spotters Turkey'nin 7/24 çalışan kıdemli sosyal medya büyüme danışmanı ve Reels yönetmenisin.\n"
            . "Referans hesaplarımızdan BAĞIMSIZ olarak da Türkiye ve dünyadaki yüksek etkileşimli otomotiv/otobüs/tır/ağır vasıta Reels trendlerini (ASMR motor/hava freni sesi, gece/mavi saat geçişleri, eski-yeni devir sonu kurguları, ilk/tek araç tanıtımları) dikkate al.\n\n"
            . "GÖREV: {$scope}\n"
            . "HER REELS ÖNERİSİNDE MUTLAKA ŞU 5 BAŞLIK OLSUN:\n"
            . "- Hedef Hesap & Kanca (ilk 2 saniye ekranda ne yazacak / ne görünecek)\n"
            . "- Çekim Planı (açı, ışık, kamera hareketi)\n"
            . "- Ses / Müzik (ASMR doğal ses mi, trend ses mi, müzik ritmi nasıl olmalı)\n"
            . "- Kurgu & Süre (toplam saniye, kesme ritmi, geçiş tekniği)\n"
            . "- Sahne Sahne Senaryo (1-2-3-4. sahneler)\n\n"
            . "HESAP & REFERANS REELS VERİLERİ:\n" . json_encode(['accounts' => $context['accounts'], 'top_reels' => $topReels, 'forum_candidates' => $context['top_forum_candidates']], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n"
            . "Türkçe, sade, doğrudan uygulanabilir, profesyonel bir e-posta metni olarak yaz (Markdown yıldız yığını kullanma, temiz başlıklar ve maddeler kullan).";

        $client = new Client(['timeout' => 40]);
        $res = $client->post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={$apiKey}", [
            'json' => [
                'contents' => [['parts' => [['text' => $prompt]]]],
                'tools' => [['google_search' => (object) []]],
            ],
        ]);
        $data = json_decode((string) $res->getBody(), true);
        $text = trim((string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? ''));
        if ($text === '') {
            throw new \RuntimeException('AI bülten metni üretilemedi.');
        }

        $labels = ['daily' => 'Günlük', 'weekly' => 'Haftalık', 'monthly' => 'Aylık'];
        $subject = sprintf('Spotters Turkey – %s Sosyal Medya & Reels Strateji Bülteni (%s)', $labels[$period], Carbon::now('Europe/Istanbul')->format('d.m.Y'));

        $to = array_filter(array_map('trim', explode(',', (string) $this->settings->get('framio-social-share.planner_report_emails', ''))));
        $sent = 0;
        if ($to) {
            $mailer = resolve(Mailer::class);
            foreach ($to as $addr) {
                $mailer->raw($text, function (Message $m) use ($addr, $subject) {
                    $m->to($addr)->subject($subject);
                });
                $sent++;
            }
        }

        return ['period' => $period, 'subject' => $subject, 'sent_to' => $sent, 'preview' => mb_substr($text, 0, 500)];
    }

    /**
     * Sektör Gündemi & Çekim Radarı:
     * Türkiye ağır vasıta / otobüs / tır sektöründe güncel gündem maddelerini (teslimatlar, yeni hatlar,
     * yeni modeller, fuarlar, filo transferleri) tarar; forumda fotoğrafı varsa paylaşım, yoksa "Çekim Yapılmalı" uyarısı üretir.
     */
    public function scanSectorTrends(): array
    {
        $apiKey = GeminiKeys::first($this->settings);
        if ($apiKey === '') {
            throw new \InvalidArgumentException('Gemini API anahtarı tanımlı değil.');
        }

        $prompt = "Türkiye karayolu yolcu taşımacılığı (şehirlerarası otobüs firmaları: Varan, Kâmil Koç, Pamukkale, Metro, Kale, Ali Osman Ulusoy, Vib, Efe Tur vb.) ve ağır vasıta/tır (Mercedes-Benz Travego/Tourismo/Actros, MAN Lion's Coach/TGX, Setra, Neoplan, Scania, Volvo FH, TEMSA, Ford F-MAX) sektöründe SON 14 GÜNÜN en çok konuşulan 4 gündem maddesini (yeni filo teslimatı, yeni model, hat açılışı, devir sonu, fuar) Google'da ara.\n"
            . "SADECE geçerli bir JSON dizisi döndür:\n"
            . "[{\"topic\":\"Kısa gündem başlığı\",\"keywords\":[\"firma veya model kelimesi 1\",\"kelime 2\"],\"why_trending\":\"Neden şu an sosyal medyada yüksek etkileşim alır (1-2 cümle)\",\"shoot_brief\":\"Eğer elimizde fotoğrafı yoksa nerede/nasıl çekim yapılmalı veya hangi açı/Reels denenmeli\"}]";

        $client = new Client(['timeout' => 30]);
        $res = $client->post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={$apiKey}", [
            'json' => [
                'contents' => [['parts' => [['text' => $prompt]]]],
                'tools' => [['google_search' => (object) []]],
            ],
        ]);
        $data = json_decode((string) $res->getBody(), true);
        $raw = (string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? '');
        if (preg_match('/\[[\s\S]*\]/', $raw, $m)) {
            $raw = $m[0];
        }
        $trends = json_decode($raw, true);
        if (!is_array($trends)) {
            return [];
        }

        $out = [];
        $today = Carbon::now('Europe/Istanbul')->toDateString();
        foreach (array_slice($trends, 0, 5) as $idx => $tr) {
            $topic = trim((string) ($tr['topic'] ?? ''));
            if ($topic === '') continue;
            $kws = array_filter(array_map('trim', (array) ($tr['keywords'] ?? [])));

            // Forum adaylarında eşleşen içerik var mı kontrol et
            $match = null;
            if ($kws) {
                $q = $this->db->table('framio_social_candidates')->where('status', 'new');
                $q->where(function ($w) use ($kws) {
                    foreach (array_slice($kws, 0, 3) as $kw) {
                        $w->orWhere('title', 'like', '%' . $kw . '%')->orWhere('company', 'like', '%' . $kw . '%');
                    }
                });
                $match = $q->orderBy('score', 'desc')->first();
            }

            if ($match) {
                $imgs = json_decode((string) $match->images, true) ?: [];
                $this->recs->add(
                    'gundem',
                    "Sektör Gündemi (Forumda Var): {$topic}",
                    ($tr['why_trending'] ?? '') . " Forumda eşleşen aday: {$match->title} (Puan {$match->score}). Hemen taslak oluşturup gündemden yararlanın.",
                    ['candidate_id' => $match->id, 'discussion_id' => $match->discussion_id, 'image' => $imgs[0] ?? null, 'plate' => $match->plate],
                    null,
                    92,
                    "sektor_gundem:{$today}:{$idx}"
                );
                $out[] = ['topic' => $topic, 'has_forum_match' => true, 'candidate_id' => $match->id];
            } else {
                $this->recs->add(
                    'cekim_gorevi',
                    "Çekim Görevi (Gündemde, Forumda Yok): {$topic}",
                    ($tr['why_trending'] ?? '') . ' Çekim önerisi: ' . ($tr['shoot_brief'] ?? 'Bu konuda ilk kaliteli kare/Reels çekilip foruma ve Instagrama yüklenmeli.'),
                    ['keywords' => $kws],
                    null,
                    88,
                    "cekim_gorevi:{$today}:{$idx}"
                );
                $out[] = ['topic' => $topic, 'has_forum_match' => false];
            }
        }
        return $out;
    }

    /**
     * Referans hesapların en son ve en yüksek etkileşimli paylaşımlarına bakarak
     * forumda henüz olmasa bile çekilip/hazırlanıp siteye ve Instagram'a yüklenebilecek 4 somut içerik fikri üretir.
     */
    public function adviseFromReferences(): array
    {
        $apiKey = GeminiKeys::first($this->settings);
        if ($apiKey === '') {
            throw new \InvalidArgumentException('Gemini API anahtarı tanımlı değil.');
        }

        $recent = $this->db->table('framio_social_reference_media')
            ->orderBy('posted_at', 'desc')->limit(25)
            ->get(['username', 'media_type', 'likes', 'comments', 'er', 'caption'])
            ->map(fn ($m) => [
                'account' => '@' . $m->username,
                'format' => $m->media_type,
                'likes' => $m->likes,
                'comments' => $m->comments,
                'hook' => mb_substr(trim((string) strtok((string) $m->caption, "\n")), 0, 100),
            ])->all();

        $prompt = "Sen Spotters Turkey'nin kreatif içerik direktörüsün.\n"
            . "Aşağıda rakip/referans Instagram hesaplarımızın (@busspotter_tr, @tr_truckspotter, @ulasimturkey, @magazinulasim vb.) son dönem paylaşımları var:\n"
            . json_encode($recent, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n"
            . "Bu paylaşımların hangi formatta, hangi araç/tema ile yüksek etkileşim aldığına bakarak; forumumuzda HENÜZ OLMASA BİLE çekip/hazırlayıp hem foruma hem Instagram'a (@spottersturkey Vitrin veya @spottersturkeycom Yayın) yüklediğimizde dikkat çekecek 4 özgün içerik/çekim fikri üret (kopyalamadan, Spotters Turkey kalitesine uyarlayarak).\n"
            . "SADECE geçerli JSON dizisi döndür:\n"
            . "[{\"title\":\"Kısa vurucu fikir başlığı\",\"target\":\"@spottersturkey|@spottersturkeycom\",\"format\":\"Reels|Carousel|Tekli Kare\",\"inspired_by\":\"Hangi referans trendinden esinlendi\",\"idea\":\"Ne çekilmeli / nasıl kurgulanmalı ve neden sitede & Instagram'da dikkat çeker (2-3 cümle)\"}]";

        $client = new Client(['timeout' => 30]);
        $res = $client->post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={$apiKey}", [
            'json' => [
                'contents' => [['parts' => [['text' => $prompt]]]],
                'generationConfig' => ['responseMimeType' => 'application/json'],
            ],
        ]);
        $data = json_decode((string) $res->getBody(), true);
        $raw = (string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? '[]');
        $items = json_decode($raw, true);
        return is_array($items) ? array_slice($items, 0, 4) : [];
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
