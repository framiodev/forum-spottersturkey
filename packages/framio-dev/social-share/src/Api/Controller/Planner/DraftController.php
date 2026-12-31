<?php

namespace Framio\SocialShare\Api\Controller\Planner;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\AiCaptionService;
use Framio\SocialShare\Services\Planner\DuplicateGuard;
use Framio\SocialShare\Services\Planner\EditorialMemoryService;
use Framio\SocialShare\Services\Planner\GeminiKeys;
use Framio\SocialShare\Services\Planner\HeatmapService;
use Framio\SocialShare\Services\Planner\PlateHistoryService;
use Framio\SocialShare\Services\Planner\ReferenceAnalyzer;
use Framio\SocialShare\Services\SafeClient as Client;
use Illuminate\Database\ConnectionInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * POST /framio/social-planner/drafts            { candidate_id, target?: showcase|feed, scheduled_at?, story_exception?, promotion? }
 *      → tekrar korumasını kontrol eder, açıklama taslağı üretir, kuyruğa status=draft ekler.
 * POST /framio/social-planner/drafts/{id}/approve { message?, scheduled_at? }
 *      → taslağı pending yapar; mevcut ProcessQueueCommand zamanı gelince yayınlar.
 */
class DraftController implements RequestHandlerInterface
{
    const TONES = [
        'showcase' => "HESAP: Vitrin hesabı (@spottersturkey). Okuyucuyu gönderide tutan, doğal ve derinlikli bir spotter hikâyesi yaz. "
            . "İlk satır verilen gerçek bilgilere dayanan güçlü bir kanca olsun; ardından firma/model tarihçesi, güncel gelişmeler ve fotoğraftaki araçla bağını 3 kısa paragrafta anlat; sonda samimi tek bir sohbet sorusu sor.",
        'feed' => "HESAP: Yayın/haber hesabı (@spottersturkeycom). Kısa ve net arşiv/haber dili: firma, model, plaka, konum ve varsa güncel gelişme (2 cümle).",
    ];

    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected DuplicateGuard $guard,
        protected AiCaptionService $ai,
        protected HeatmapService $heatmap,
        protected PlateHistoryService $history,
        protected ReferenceAnalyzer $references,
        protected EditorialMemoryService $memory
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        try {
            $actor = RequestUtil::getActor($request);
            PlannerAccess::assert($actor, $this->settings);

            $params = $request->getAttribute('routeParameters') ?? [];
            return isset($params['id'])
                ? $this->approve((int) $params['id'], (array) $request->getParsedBody())
                : $this->create((array) $request->getParsedBody(), (int) $actor->id);
        } catch (\Throwable $e) {
            return new JsonResponse(['error' => 'Taslak işlemi başarısız: ' . $e->getMessage()], 500);
        }
    }

    protected function create(array $body, int $userId): ResponseInterface
    {
        $c = $this->db->table('framio_social_candidates')->where('id', (int) ($body['candidate_id'] ?? 0))->first();
        if (!$c) return new JsonResponse(['error' => 'Aday bulunamadı.'], 404);

        $target = in_array($body['target'] ?? null, ['showcase', 'feed'], true) ? $body['target'] : ($c->target === 'showcase' ? 'showcase' : 'feed');
        $account = PlannerAccess::account($this->settings, $target);
        if (!$account) {
            return new JsonResponse(['error' => 'Bu hedef için Instagram hesabı ayarlanmamış (planner_' . $target . '_ig_id).'], 422);
        }

        $check = $this->guard->check(
            (string) $account['ig_id'], (int) $c->post_id, $c->plate, $c->image_hash,
            !empty($body['story_exception']), !empty($body['promotion'])
        );
        if (!$check['allowed']) {
            return new JsonResponse(['error' => $check['reason'], 'match' => $check['match']], 409);
        }

        $images = json_decode((string) $c->images, true) ?: [];
        $cleanCompany = trim(ltrim((string) ($c->company ?? ''), "-•* \t\n\r\0\x0B"));
        $cleanModel = trim(ltrim((string) ($c->model ?? ''), "-•* \t\n\r\0\x0B"));
        $rawPostContent = !empty($c->post_id) ? (string) $this->db->table('posts')->where('id', $c->post_id)->value('content') : '';
        $cleanPostText = trim(preg_replace('/\s+/', ' ', html_entity_decode(strip_tags($rawPostContent), ENT_QUOTES | ENT_HTML5, 'UTF-8')));
        if ($cleanModel === '') {
            $haystack = (string) ($c->title ?? '') . ' ' . $cleanPostText;
            if (preg_match('/(?:Neoplan|Mercedes-Benz|Mercedes|MAN|Setra|Temsa|Otokar|Scania|Volvo|DAF|Iveco|Ford|BMC|Isuzu|Karsan)\s+[A-Za-z0-9\'\-\s]{2,32}/iu', $haystack, $mm)) {
                $cleanModel = trim(preg_split('/[|\n•📍]/u', $mm[0])[0], " -–—|•.,");
            }
        }
        $cleanLocation = '';
        if (preg_match('/📍\s*([^\n\r<]{2,40})/u', $rawPostContent, $lm)) {
            $cleanLocation = trim(strip_tags($lm[1]));
        }
        // 1. Aşama: Fotoğrafı Vision (Gemini Vision -> Groq Llama 4 Scout Vision) ile inceleyip nesnel görsel bilgi fişi çıkar
        $visualFactSheet = !empty($images[0]) ? $this->analyzeVisual((string) $images[0]) : null;
        // 1.5 Aşama: Vitrin hesabında firma/model tarihçesi ve güncel sektör gelişmeleri için web araştırması yap
        $webResearch = ($target === 'showcase' && ($cleanCompany !== '' || $cleanModel !== ''))
            ? $this->researchWeb($cleanCompany, $cleanModel, (string) ($c->plate ?? ''))
            : null;
        $fullPrompt = $this->prompt($target, $c, $cleanCompany, $cleanModel, $visualFactSheet, $webResearch, $cleanLocation);
        $caption = '';
        $aiError = null;
        $errors = [];

        // Otomatik Failover Zinciri: 1) Gemini Havuzu → 2) Groq → 3) OpenRouter / AiCaptionService
        $direct = $this->generateWithGemini($fullPrompt, $cleanCompany, $cleanModel, (string) ($c->plate ?? ''), $target);
        if (!empty($direct['caption'])) {
            $caption = $direct['caption'];
        } else {
            if (!empty($direct['error'])) $errors[] = 'Gemini: ' . $direct['error'];
            $groqRes = $this->generateWithGroq($fullPrompt, $cleanCompany, $cleanModel, (string) ($c->plate ?? ''), $target);
            if (!empty($groqRes['caption'])) {
                $caption = $groqRes['caption'];
            } else {
                if (!empty($groqRes['error'])) $errors[] = 'Groq: ' . $groqRes['error'];
                // 3. Yedek: AiCaptionService (OpenRouter dahil)
                try {
                    $gen = $this->ai->generate([
                        'sirket' => $cleanCompany,
                        'plaka' => $c->plate ?? '',
                        'model' => $cleanModel,
                        'images' => [],
                        'length' => $target === 'showcase' ? 'long' : 'short',
                        'custom_prompt' => $fullPrompt,
                    ]);
                    $caption = !empty($gen['success']) ? (string) ($gen['caption'] ?? '') : '';
                    if ($caption === '' && !empty($gen['error'])) {
                        $errors[] = (string) $gen['error'];
                    }
                } catch (\Throwable $e) {
                    $caption = '';
                    $errors[] = $e->getMessage();
                }
            }
        }
        $aiError = $errors ? implode(' | ', $errors) : null;
        if ($caption === '') {
            // Yapay zekâ erişilemezse editörün dolduracağı sade bir başlık + hata nedeni bırakılır
            $caption = trim(($cleanCompany ? $cleanCompany . ($cleanModel ? ' & ' : '') : '') . $cleanModel . ($c->plate ? ' | ' . $c->plate : ''));
            if ($aiError) {
                $caption .= "\n\n[AI Hatası: " . mb_substr($aiError, 0, 220) . ']';
            }
        }

        // Zaman verilmediyse ısı haritası + kadans kurallarına göre en iyi boş dilim önerilir
        $scheduledAt = !empty($body['scheduled_at'])
            ? Carbon::parse($body['scheduled_at'], 'Europe/Istanbul')
            : $this->heatmap->nextSlot((string) $account['ig_id'], $target, $c->company);

        // Canlı veritabanında status sütunu eski ENUM ise 'draft' değerinin boş stringe düşmesini önle
        try {
            $prefix = $this->db->getTablePrefix();
            $this->db->statement("ALTER TABLE `{$prefix}framio_social_queue` MODIFY `status` VARCHAR(20) NOT NULL DEFAULT 'pending'");
        } catch (\Throwable $e) {
        }

        $id = $this->db->table('framio_social_queue')->insertGetId([
            'user_id' => $userId,
            'status' => 'draft',
            'scheduled_at' => $scheduledAt?->toDateTimeString(),
            'payload' => json_encode([
                'platform' => 'instagram',
                'message' => $caption,
                'images' => array_slice($images, 0, 10),
                'igId' => (string) $account['ig_id'],
                'pageId' => $account['page_id'] ?? null,
                // Jeton kuyruğa yazılmaz; ProcessQueueCommand yayın anında AccountTokens'tan çözer.
                'planner' => [
                    'candidate_id' => (int) $c->id,
                    'post_id' => (int) $c->post_id,
                    'plate' => $c->plate,
                    'company' => $cleanCompany ?: $c->company,
                    'model' => $cleanModel ?: $c->model,
                    'image_hash' => $c->image_hash,
                    'target' => $target,
                    'promotion' => !empty($body['promotion']),
                    'ai_original' => $caption,
                ],
            ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            'created_at' => Carbon::now('Europe/Istanbul'),
            'updated_at' => Carbon::now('Europe/Istanbul'),
        ]);

        $this->db->table('framio_social_candidates')->where('id', $c->id)->update(['status' => 'drafted', 'updated_at' => Carbon::now()]);

        return new JsonResponse(['data' => [
            'queue_id' => $id, 'target' => $target, 'message' => $caption, 'images' => $images,
            'scheduled_at' => $scheduledAt?->toDateTimeString(),
            'ai_error' => $aiError,
        ]], 201);
    }

    protected function approve(int $queueId, array $body): ResponseInterface
    {
        $row = $this->db->table('framio_social_queue')->where('id', $queueId)->whereIn('status', ['draft', ''])->first();
        if (!$row) return new JsonResponse(['error' => 'Taslak bulunamadı veya zaten onaylandı.'], 404);

        $payload = json_decode((string) $row->payload, true) ?: [];

        if (($body['action'] ?? '') === 'reject') {
            $this->db->table('framio_social_queue')->where('id', $queueId)->delete();
            if (!empty($payload['planner']['candidate_id'])) {
                $this->db->table('framio_social_candidates')->where('id', $payload['planner']['candidate_id'])
                    ->update(['status' => 'new', 'updated_at' => Carbon::now()]);
            }
            return new JsonResponse(['data' => ['queue_id' => $queueId, 'status' => 'rejected']]);
        }
        if (isset($body['images']) && is_array($body['images'])) {
            $payload['images'] = array_values(array_slice($body['images'], 0, 10));
        }
        // Onaylarken başka hesap seçildiyse (yalnız ayarlardaki hesaplar)
        if (!empty($body['ig_id']) && (string) $body['ig_id'] !== (string) ($payload['igId'] ?? '')) {
            $accounts = json_decode((string) $this->settings->get('framio-social-share.accounts_json', '[]'), true) ?: [];
            $acc = collect($accounts)->first(fn ($a) => (string) ($a['ig_id'] ?? '') === (string) $body['ig_id']);
            if (!$acc) return new JsonResponse(['error' => 'Seçilen hesap ayarlarda bulunamadı.'], 422);
            $payload['igId'] = (string) $acc['ig_id'];
            $payload['pageId'] = $acc['page_id'] ?? null;
        }
        $originalAi = (string) ($payload['planner']['ai_original'] ?? ($payload['message'] ?? ''));
        $learned = false;
        if (isset($body['message'])) {
            $newMsg = (string) $body['message'];
            $payload['message'] = $newMsg;
            // Editör metni elle revize ettiyse aradaki farkı ve yeni üslubu hafızaya öğren
            $pInfo = $payload['planner'] ?? [];
            $learned = $this->memory->recordRevision(
                (string) ($pInfo['target'] ?? 'showcase'),
                $originalAi,
                $newMsg,
                $pInfo['company'] ?? null,
                $pInfo['model'] ?? null,
                $pInfo['plate'] ?? null
            );
        }

        // Onay anında koruma tekrar kontrol edilir (arada başka paylaşım yapılmış olabilir)
        $p = $payload['planner'] ?? [];
        $check = $this->guard->check((string) ($payload['igId'] ?? ''), $p['post_id'] ?? null, $p['plate'] ?? null, $p['image_hash'] ?? null,
            !empty($body['story_exception']), !empty($p['promotion']));
        if (!$check['allowed']) {
            return new JsonResponse(['error' => $check['reason']], 409);
        }

        $scheduled = !empty($body['scheduled_at'])
            ? Carbon::parse($body['scheduled_at'], 'Europe/Istanbul')
            : ($row->scheduled_at ? Carbon::parse($row->scheduled_at, 'Europe/Istanbul') : Carbon::now('Europe/Istanbul'));

        $this->db->table('framio_social_queue')->where('id', $queueId)->update([
            'status' => 'pending',
            'payload' => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            'scheduled_at' => $scheduled->toDateTimeString(),
            'updated_at' => Carbon::now('Europe/Istanbul'),
        ]);

        return new JsonResponse(['data' => [
            'queue_id' => $queueId, 'status' => 'pending', 'scheduled_at' => $scheduled->toDateTimeString(),
            'learned_revision' => $learned,
        ]]);
    }

    /** Sistem talimatını (doğal spotter üslubu + şablon) üretir */
    protected function systemPrompt(string $company, string $model, string $plate, string $target): string
    {
        $handle = $target === 'showcase' ? '@spottersturkey' : '@spottersturkeycom';
        $header = trim($company . ($company && $model ? ' & ' : '') . $model);
        if ($header === '') $header = $plate ?: 'Spotters Turkey';

        $storyStructure = $target === 'showcase'
            ? "VİTRİN HİKÂYE KURGUSU (GÖNDERİDE TUTMA SÜRESİNİ UZATAN 3 KISA PARAGRAF + 1 SORU):\n"
                . "- Paragraf 1 (Güçlü Somut Kanca — 1 cümle): Edebi/masalsı hava durumu tasviri ('sisli sabah', 'farları deliyor' vb.) YASAK! Doğrudan çarpıcı bir sektör gerçeği, rakam veya zıtlıkla gir.\n"
                . "- Paragraf 2 (Tarihçe & Büyük Resim — 2-3 cümle): Firmanın veya modelin Türkiye karayolu ulaşımındaki yeri, büyük filo yatırımları (kaynaklarda varsa adet, yıl, konsept). Kaynakta yoksa kuruluş yılı UYDURMA.\n"
                . "- Paragraf 3 (Güncel Süreç & Fotoğraftaki Araç — 2-3 cümle): Varsa firmanın/aracın güncel durumu (ihale, TMSF, teslimat, el değiştirme) ve bu fotoğraftaki araçla (plaka, çekim yeri/yılı) bağı. Kapanmış veya ihale edilmiş firma için asla 'hâlâ rotalarda / hizmet veriyor' deme.\n"
                . "- Kapanış: Takipçiyi anı veya görüş paylaşmaya davet eden tek bir doğal, samimi soru.\n\n"
                . "HEDEF ÜSLUP VE KALİTE ÖRNEĞİ (bu üslubu, akıcılığı ve ciddiyeti birebir yakala — içeriği kopyalama, sadece yazım kalitesini örnek al):\n"
                . "Bir zamanlar 32 milyon Euro’ya tek kalemde 111 adet Neoplan Tourliner L alan filo, bu yıl çekicilerin sırtında ve hurda fiyatına ihale masasında veda etti.\n\n"
                . "2011’de \"Blue Bus\" konseptiyle 2+1 düzenini Türkiye’ye tanıtan Bursa merkezli Nilüfer Turizm, 111 araçlık o dev teslimatla Neoplan Tourliner L’nin ülkedeki en büyük müşterisi olmuştu. Yıllar boyunca Setra’dan Travego’ya, özellikle de 14 metrelik 3 dingilli Tourliner L’leriyle şehirlerarası yollarda ayrı bir standart koydu.\n\n"
                . "Kayyum sürecinin ardından yıllarca garajlarda yatan filonun hikâyesi ise bu yıl acı bir finalle kapandı. Ağustos 2026’da TMSF tarafından 95 araçlık filo toplam 24,6 milyon TL muhammen bedelle satışa çıkarıldı. 2024 yılında Ankara’da yolda yakaladığımız 16 KN 477 plakalı bu Tourliner L ise o güçlü yıllardan geriye kalan son canlı karelerden biri.\n\n"
                . "Nilüfer Turizm’le yaptığınız en unutulmaz yolculuk hangi hatta ve hangi araçlaydı?"
            : "YAYIN AKISI KURGUSU: 2 net, somut haber/arşiv cümlesi (firma, model, plaka, varsa güncel gelişme ve çekim yeri/yılı).";

        return "Sen Türkiye'nin en seçkin karayolu ulaşım ve otobüs fotoğrafçılığı topluluğu {$handle} için Instagram gönderi metni yazan gerçek bir Türk otobüs spotterı ve ulaşım editörüsün.\n"
            . "TEMEL PRENSİPLER:\n"
            . "1. ASLA BİLGİ UYDURMA: Verilen görsel fişi, forum metni, referanslar ve web araştırmasındaki GERÇEK bilgilere dayan. 'Ankara / 24' veya \"'24\" gibi ifadeler çekim yılıdır (2024).\n"
            . "2. ÖĞRENİLMİŞ DİLE UY: Hesaplarımızdan, referanslardan ve editörün kendi revizyonlarından gözlemlenmiş canlı dil profilini ve üslubu doğal şekilde yansıt.\n"
            . "3. {$storyStructure}\n"
            . "4. Sadece doğrudan Instagram'da paylaşılacak nihai metni yaz; başka hiçbir açıklama ekleme.\n"
            . "5. Şablon:\n"
            . "{$header}\n\n"
            . "[Yukarıdaki kurguya uygun, doğal, derinlikli ve akıcı spotter metni]\n\n"
            . "Daha fazlası için: forum.spottersturkey.com | {$handle}\n\n"
            . "> " . ($company ?: '-') . ($plate ? " | {$plate}" : '') . "\n"
            . ($model ? "> {$model}\n" : '')
            . "\n[En fazla 5 adet ilgili hashtag]";
    }

    /** Doğrudan Groq API (Llama 3.3 70B / GPT-OSS 120B / Qwen 3) ile doğal spotter metni üretir */
    protected function generateWithGroq(string $prompt, string $company, string $model, string $plate, string $target): array
    {
        $rawKeys = (string) $this->settings->get('framio-social-share.groq_api_key', '');
        $keys = array_values(array_filter(array_map('trim', preg_split('/[\r\n,]+/', $rawKeys) ?: [])));
        if (!$keys) {
            return ['caption' => '', 'error' => null];
        }

        $sys = $this->systemPrompt($company, $model, $plate, $target);
        $http = new Client(['timeout' => 25, 'http_errors' => false]);
        $models = [
            'llama-3.3-70b-versatile',
            'meta-llama/llama-4-maverick-17b-128e-instruct',
            'meta-llama/llama-4-scout-17b-16e-instruct',
            'openai/gpt-oss-120b',
        ];
        $lastErr = null;

        foreach ($keys as $key) {
            foreach ($models as $m) {
                try {
                    $res = $http->post('https://api.groq.com/openai/v1/chat/completions', [
                        'headers' => [
                            'Authorization' => 'Bearer ' . $key,
                            'Content-Type' => 'application/json',
                        ],
                        'json' => [
                            'model' => $m,
                            'messages' => [
                                ['role' => 'system', 'content' => $sys],
                                ['role' => 'user', 'content' => $prompt],
                            ],
                            'temperature' => 0.3,
                            'max_tokens' => 2048,
                        ],
                    ]);
                    $status = $res->getStatusCode();
                    $bodyStr = (string) $res->getBody();
                    $data = json_decode($bodyStr, true);
                    if ($status >= 400) {
                        $lastErr = "HTTP {$status} ({$m}): " . ($data['error']['message'] ?? mb_substr($bodyStr, 0, 140));
                        continue;
                    }
                    $finish = (string) ($data['choices'][0]['finish_reason'] ?? '');
                    $text = trim((string) ($data['choices'][0]['message']['content'] ?? ''));
                    // Düşünme etiketlerini temizle
                    $text = trim((string) preg_replace('/<think>[\s\S]*?<\/think>/iu', '', $text));
                    if ($finish === 'length' && mb_strlen($text) < 400) {
                        $lastErr = "Yarıda kesildi ({$m})";
                        continue;
                    }
                    if ($text !== '' && mb_strlen($text) >= 80) {
                        return ['caption' => $text, 'error' => null];
                    }
                    $lastErr = "Boş/kısa yanıt ({$m})";
                } catch (\Throwable $e) {
                    $lastErr = mb_substr($e->getMessage(), 0, 180);
                }
            }
        }
        return ['caption' => '', 'error' => $lastErr];
    }

    /** Doğrudan Gemini 3.5 Flash Lite ile doğal spotter metni üretir */
    protected function generateWithGemini(string $prompt, string $company, string $model, string $plate, string $target): array
    {
        $keys = GeminiKeys::all($this->settings);
        if (!$keys) {
            return ['caption' => '', 'error' => 'Gemini API anahtarı bulunamadı'];
        }

        $sys = $this->systemPrompt($company, $model, $plate, $target);

        $http = new Client(['timeout' => 25, 'http_errors' => false]);
        $lastErr = null;
        $combinedPrompt = $sys . "\n\n---\n\n" . $prompt;
        foreach ($keys as $key) {
            try {
                $url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' . urlencode($key);
                $res = $http->post($url, [
                    'json' => [
                        'contents' => [['parts' => [['text' => $combinedPrompt]]]],
                        'generationConfig' => ['temperature' => 0.3, 'maxOutputTokens' => 1100],
                    ],
                ]);
                $status = $res->getStatusCode();
                $bodyStr = (string) $res->getBody();
                $data = json_decode($bodyStr, true);
                if ($status >= 400) {
                    $lastErr = "HTTP {$status}: " . ($data['error']['message'] ?? mb_substr($bodyStr, 0, 160));
                    continue;
                }
                $text = trim((string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? ''));
                if ($text !== '' && mb_strlen($text) >= 40) {
                    return ['caption' => $text, 'error' => null];
                }
                $lastErr = 'Boş yanıt: ' . mb_substr($bodyStr, 0, 160);
            } catch (\Throwable $e) {
                $lastErr = mb_substr($e->getMessage(), 0, 200);
            }
        }
        return ['caption' => '', 'error' => $lastErr];
    }

    /**
     * 1. Aşama: Fotoğrafı Vision modeliyle (Gemini Vision -> Groq Llama 4 Scout Vision)
     * inceleyip nesnel bir araç & ortam bilgi fişi çıkarır.
     */
    protected function analyzeVisual(string $imageUrl): ?string
    {
        $visionPrompt = "Bu ulaşım/ağır vasıta fotoğrafını bir spotter gözüyle incele ve SADECE gördüğün somut gerçekleri 3 kısa maddede Türkçe yaz:\n"
            . "1) Araç sınıfı ve tipi (ör. 3 dingilli şehirlerarası turizm otobüsü, 2 dingilli şehir içi otobüs, 4x2 çekici vb.)\n"
            . "2) Görünen marka/model, dış renk, firma yazısı/giydirmesi ve belirgin donanım detayı (varsa)\n"
            . "3) Çekim ortamı ve ışık (ör. otoyol/bölünmüş yol, otogar, açık güneşli hava, gece vb.)\n"
            . "Emin olmadığın hiçbir şeyi tahmin etme, sadece fotoğrafta net gördüğünü yaz.";

        $http = new Client(['timeout' => 18, 'http_errors' => false]);

        // 1. Öncelik: Gemini Vision (inline base64)
        $keys = GeminiKeys::all($this->settings);
        if ($keys) {
            try {
                $imgRes = $http->get($imageUrl, ['timeout' => 10]);
                if ($imgRes->getStatusCode() === 200) {
                    $bytes = (string) $imgRes->getBody();
                    if (strlen($bytes) > 500 && strlen($bytes) <= 6 * 1024 * 1024) {
                        $mime = $imgRes->getHeaderLine('Content-Type') ?: 'image/jpeg';
                        $mime = trim(explode(';', $mime)[0]);
                        $b64 = base64_encode($bytes);
                        foreach ($keys as $key) {
                            $url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' . urlencode($key);
                            $res = $http->post($url, [
                                'json' => [
                                    'contents' => [[
                                        'parts' => [
                                            ['text' => $visionPrompt],
                                            ['inline_data' => ['mime_type' => $mime, 'data' => $b64]],
                                        ],
                                    ]],
                                    'generationConfig' => ['temperature' => 0.2, 'maxOutputTokens' => 260],
                                ],
                            ]);
                            if ($res->getStatusCode() < 400) {
                                $data = json_decode((string) $res->getBody(), true);
                                $txt = trim((string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? ''));
                                if (mb_strlen($txt) >= 25) return $txt;
                            }
                        }
                    }
                }
            } catch (\Throwable $e) {
            }
        }

        // 2. Yedek: Groq Llama 4 Scout Vision (doğrudan URL ile çok hızlı)
        $rawGroq = (string) $this->settings->get('framio-social-share.groq_api_key', '');
        $groqKeys = array_values(array_filter(array_map('trim', preg_split('/[\r\n,]+/', $rawGroq) ?: [])));
        foreach ($groqKeys as $gKey) {
            try {
                $res = $http->post('https://api.groq.com/openai/v1/chat/completions', [
                    'headers' => [
                        'Authorization' => 'Bearer ' . $gKey,
                        'Content-Type' => 'application/json',
                    ],
                    'json' => [
                        'model' => 'meta-llama/llama-4-scout-17b-16e-instruct',
                        'messages' => [[
                            'role' => 'user',
                            'content' => [
                                ['type' => 'text', 'text' => $visionPrompt],
                                ['type' => 'image_url', 'image_url' => ['url' => $imageUrl]],
                            ],
                        ]],
                        'temperature' => 0.2,
                        'max_tokens' => 260,
                    ],
                ]);
                if ($res->getStatusCode() < 400) {
                    $data = json_decode((string) $res->getBody(), true);
                    $txt = trim((string) ($data['choices'][0]['message']['content'] ?? ''));
                    if (mb_strlen($txt) >= 25) return $txt;
                }
            } catch (\Throwable $e) {
            }
        }

        return null;
    }

    /**
     * 1.5 Aşama: Firma & model tarihçesi, büyük filo yatırımları ve güncel gelişmeler için
     * canlı web araştırması yapar (Google News TR RSS [kotasız] + Gemini Google Search + Groq Compound).
     */
    protected function researchWeb(string $company, string $model, string $plate): ?string
    {
        $q = trim("{$company} {$model} {$plate}");
        if ($q === '') return null;

        $http = new Client(['timeout' => 15, 'http_errors' => false]);
        $blocks = [];

        // 0. Kotasız & Hızlı Canlı Haber/Arşiv Taraması (Google News TR RSS)
        if ($company !== '') {
            $queries = array_filter([
                trim("\"{$company}\" " . ($model !== '' ? "\"{$model}\"" : 'otobüs') . ' adet OR filo OR yatırım'),
                trim("\"{$company}\" otobüs TMSF OR ihale OR hurda OR teslimat"),
            ]);
            $newsLines = [];
            $seenTitles = [];
            foreach ($queries as $nq) {
                try {
                    $rssUrl = 'https://news.google.com/rss/search?q=' . urlencode($nq) . '&hl=tr&gl=TR&ceid=TR:tr';
                    $res = $http->get($rssUrl, ['timeout' => 8]);
                    if ($res->getStatusCode() === 200) {
                        $xml = @simplexml_load_string((string) $res->getBody());
                        if ($xml && isset($xml->channel->item)) {
                            $count = 0;
                            foreach ($xml->channel->item as $item) {
                                $title = trim(strip_tags((string) $item->title));
                                $pub = trim((string) $item->pubDate);
                                $year = preg_match('/\b(20\d{2})\b/', $pub, $ym) ? $ym[1] : '';
                                if ($title === '' || isset($seenTitles[$title])) continue;
                                $seenTitles[$title] = true;
                                $newsLines[] = '- ' . ($year ? "[{$year}] " : '') . $title;
                                if (++$count >= 5) break;
                            }
                        }
                    }
                } catch (\Throwable $e) {
                }
            }
            if ($newsLines) {
                $blocks[] = "CANLI HABER / BASIN ARŞİVİ (Google News TR):\n" . implode("\n", array_slice($newsLines, 0, 8));
            }
        }

        $prompt = "Türkiye karayolu ulaşım / otobüs / ağır vasıta sektörü için şu firma ve araç hakkında doğrulanmış web araştırması yap: \"{$q}\".\n"
            . "Özellikle şu bilgileri (varsa) somut tarih ve rakamlarla 4-6 madde halinde özetle:\n"
            . "1) Firmanın tarihçesi, bu modelle yaptığı büyük filo yatırımları (adet, yıl, konsept)\n"
            . "2) Son 1-2 yıldaki güncel gelişmeler (yeni teslimat, el değiştirme, kayyum/TMSF ihalesi, kapanış, hurda/satış vb.)\n"
            . "3) Bu plaka veya araçla ilgili bilinen özel bir bilgi.\n"
            . "Sadece gerçek ve doğrulanmış bilgileri yaz; uydurma.";

        // 1. Öncelik: Gemini Google Search Grounding
        $aiSummary = null;
        foreach (GeminiKeys::all($this->settings) as $key) {
            try {
                $url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' . urlencode($key);
                $res = $http->post($url, [
                    'json' => [
                        'contents' => [['parts' => [['text' => $prompt]]]],
                        'tools' => [['google_search' => (object) []]],
                    ],
                ]);
                if ($res->getStatusCode() < 400) {
                    $data = json_decode((string) $res->getBody(), true);
                    $txt = trim((string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? ''));
                    if (mb_strlen($txt) >= 40) {
                        $aiSummary = mb_substr($txt, 0, 1200);
                        break;
                    }
                }
            } catch (\Throwable $e) {
            }
        }

        // 2. Yedek: Groq Compound (yerleşik canlı web arama destekli)
        if (!$aiSummary) {
            $rawGroq = (string) $this->settings->get('framio-social-share.groq_api_key', '');
            $groqKeys = array_values(array_filter(array_map('trim', preg_split('/[\r\n,]+/', $rawGroq) ?: [])));
            foreach ($groqKeys as $gKey) {
                try {
                    $res = $http->post('https://api.groq.com/openai/v1/chat/completions', [
                        'headers' => [
                            'Authorization' => 'Bearer ' . $gKey,
                            'Content-Type' => 'application/json',
                        ],
                        'json' => [
                            'model' => 'groq/compound',
                            'messages' => [['role' => 'user', 'content' => $prompt]],
                            'temperature' => 0.2,
                            'max_tokens' => 600,
                        ],
                    ]);
                    if ($res->getStatusCode() < 400) {
                        $data = json_decode((string) $res->getBody(), true);
                        $txt = trim((string) ($data['choices'][0]['message']['content'] ?? ''));
                        if (mb_strlen($txt) >= 40) {
                            $aiSummary = mb_substr($txt, 0, 1200);
                            break;
                        }
                    }
                } catch (\Throwable $e) {
                }
            }
        }

        if ($aiSummary) {
            $blocks[] = "WEB ARAŞTIRMASI ÖZETİ:\n" . $aiSummary;
        }

        return $blocks ? implode("\n\n", $blocks) : null;
    }

    /** Hesap tonu + görsel analiz fişi + web araştırması + forum gönderi metni/trivia + plaka geçmişi + referans stil yönergesi */
    protected function prompt(string $target, object $c, string $cleanCompany = '', string $cleanModel = '', ?string $visualFactSheet = null, ?string $webResearch = null, string $cleanLocation = ''): string
    {
        $parts = [self::TONES[$target]];
        $parts[] = 'ARAÇ BİLGİLERİ: Başlık=' . (string) ($c->title ?? '')
            . ' | Firma=' . ($cleanCompany ?: (string) ($c->company ?? ''))
            . ' | Model=' . ($cleanModel ?: (string) ($c->model ?? ''))
            . ' | Plaka=' . (string) ($c->plate ?? '')
            . ($cleanLocation !== '' ? ' | Konum/Yıl=📍 ' . $cleanLocation : '');
        if ($visualFactSheet) {
            $parts[] = "FOTOĞRAFTAN DOĞRULANMIŞ GÖRSEL BİLGİ FİŞİ (buna sadık kal):\n" . $visualFactSheet;
        }
        if ($webResearch) {
            $parts[] = "İNTERNET ARAŞTIRMASI (FİRMA TARİHÇESİ, BÜYÜK FİLO YATIRIMLARI VE GÜNCEL GELİŞMELER — bunları doğal hikâyeye yedir):\n" . $webResearch;
        }
        // Forum gönderisinin kendi metnini (trivia, hikâye, konum notları) ekle
        if (!empty($c->post_id)) {
            $rawPost = (string) $this->db->table('posts')->where('id', $c->post_id)->value('content');
            if ($rawPost !== '') {
                $clean = html_entity_decode(strip_tags($rawPost), ENT_QUOTES | ENT_HTML5, 'UTF-8');
                $clean = preg_replace('/\[(?:framio-image|spotter-image|upl-image-preview|img|url)[^\]]*\]/iu', ' ', $clean);
                $clean = preg_replace('/\[\/?[a-z0-9=_"#\-\s]{1,30}\]/iu', '', $clean);
                $clean = trim(preg_replace('/\s+/', ' ', $clean));
                if (mb_strlen($clean) >= 15) {
                    $parts[] = 'FORUM GÖNDERİSİNDEKİ GERÇEK BİLGİ / TRIVIA: ' . mb_substr($clean, 0, 800);
                }
            }
        }
        if ($c->plate) {
            $h = $this->history->history($c->plate);
            if (count($h['firms']) >= 2) {
                $parts[] = 'PLAKA GEÇMİŞİ (forumda doğrulanmış): bu araç sırasıyla ' . implode(' → ', $h['firms'])
                    . ' firmalarında görüldü' . ($h['first_year'] ? " ({$h['first_year']}–{$h['last_year']})" : '')
                    . '. Hikâyeyi bu sıraya dayandır; listede olmayan firma veya tarih ekleme.';
            }
        }
        if ($target === 'showcase') {
            $g = $this->references->combinedGuidance();
            if ($g) $parts[] = $g;
        }

        // Referans hesaplarda aynı plaka veya aynı firma ile ilgili yüksek etkileşimli gönderileri bağlam olarak ekle
        $searchCompany = $cleanCompany !== '' ? $cleanCompany : trim(ltrim((string) ($c->company ?? ''), "-•* \t\n\r\0\x0B"));
        $refQuery = $this->db->table('framio_social_reference_media');
        $hasFilter = false;
        $refQuery->where(function ($w) use ($c, $searchCompany, &$hasFilter) {
            if (!empty($c->plate)) {
                $w->orWhere('caption', 'like', '%' . $c->plate . '%');
                $hasFilter = true;
            }
            if ($searchCompany !== '' && mb_strlen($searchCompany, 'UTF-8') >= 4) {
                $firstWord = strtok($searchCompany, ' ');
                if ($firstWord && mb_strlen($firstWord, 'UTF-8') >= 4) {
                    $w->orWhere('caption', 'like', '%' . $firstWord . '%');
                    $hasFilter = true;
                }
            }
        });
        if ($hasFilter) {
            $refMatches = $refQuery->orderBy('likes', 'desc')->limit(3)->get(['username', 'likes', 'caption']);
            if ($refMatches->isNotEmpty()) {
                $lines = [];
                foreach ($refMatches as $rm) {
                    $lines[] = "- @{$rm->username} ({$rm->likes} beğeni): " . mb_substr(trim(preg_replace('/\s+/', ' ', (string) $rm->caption)), 0, 450);
                }
                $parts[] = "REFERANS HESAPLARDA BU FİRMA/ARAÇLA İLGİLİ PAYLAŞIMLAR (cümleleri kopyalamadan sadece gerçek bilgileri ve doğal spotter üslubunu referans al):\n" . implode("\n", $lines);
            }
        }

        // Kendi hesabımızın en çok etkileşim alan 2 gönderisini üslup örneği olarak ekle
        $ownStyle = $this->db->table('framio_social_media_insights')
            ->whereNotNull('caption')->where('caption', '!=', '')
            ->orderBy('likes', 'desc')->limit(2)->pluck('caption');
        if ($ownStyle->isNotEmpty()) {
            $styleLines = [];
            foreach ($ownStyle as $oc) {
                $styleLines[] = '- ' . mb_substr(trim(preg_replace('/\s+/', ' ', (string) $oc)), 0, 260);
            }
            $parts[] = "KENDİ HESABIMIZIN GERÇEK ÜSLUP ÖRNEKLERİ (bu tonda ve ciddiyette yaz):\n" . implode("\n", $styleLines);
        }

        // 24 saatte bir kendi hesaplarımızdan ve referanslardan öğrenilen Canlı Dil & Üslup Kılavuzu
        $voiceCtx = $this->memory->learnedVoice($target);
        if ($voiceCtx !== '') {
            $parts[] = $voiceCtx;
        }

        // Editörün önceki manuel revizyonlarından öğrenilen üslup ve bilgi hafızasını ekle
        $memCtx = $this->memory->contextFor($target, $searchCompany !== '' ? $searchCompany : null);
        if ($memCtx !== '') {
            $parts[] = $memCtx;
        }

        $parts[] = "DOĞAL İNSAN DİLİ KURALI: Yapay zeka tarafından yazıldığı belli olan klişe süslü ifadeleri ('göz kamaştırıyor', 'yollara damgasını vuruyor', 'efsanevi', 'büyüleyici', 'unutulmaz', 'dikkatleri üzerine çekiyor') ASLA kullanma. Gerçek bir Türk otobüs/ağır vasıta fotoğrafçısının (spotter) sade, bilgili, samimi ve özgün üslubuyla yaz.";

        return implode("\n\n", $parts);
    }
}
