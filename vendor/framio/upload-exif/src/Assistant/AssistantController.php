<?php

namespace Framio\UploadExif\Assistant;

use Carbon\Carbon;
use Flarum\Discussion\Discussion;
use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\User;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;
use Laminas\Diactoros\Response;
use Laminas\Diactoros\Response\JsonResponse;
use Laminas\Diactoros\Stream;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Framio Asistan:
 *   POST /framio-assistant/parse  {text}                       → komutun anlamı (plaka, adet, işlem)
 *   POST /framio-assistant/route  {brand, model, company}      → başlık önerileri (öğrenilen önce)
 *   POST /framio-assistant/learn  {brand, model, company, discussion_id} → onaylanan paylaşımı öğren
 *   POST /framio-assistant/forget                              → öğrenilenleri sıfırla
 */
class AssistantController implements RequestHandlerInterface
{
    public function __construct(protected ConnectionInterface $db, protected SettingsRepositoryInterface $settings, protected Era $era, protected \Framio\UploadExif\Ai\VisionAnalyzer $ai)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();
        $body = (array) ($request->getParsedBody() ?: []);
        $path = $request->getUri()->getPath();

        $this->ai->pick = ((string) Arr::get($body, 'ai_pick', '')) ?: null;

        return match (true) {
            str_ends_with($path, '/canon') => new JsonResponse($this->canon((string) Arr::get($body, 'brand', ''), (string) Arr::get($body, 'model', ''))),
            str_ends_with($path, '/parse') => new JsonResponse($this->understand($actor, (string) Arr::get($body, 'text', ''), (string) Arr::get($body, 'context', ''), (array) Arr::get($body, 'history', []), (array) Arr::get($body, 'card', []))),
            str_ends_with($path, '/targets') => new JsonResponse($this->targets($actor, $body)),
            str_ends_with($path, '/route') => new JsonResponse($this->route($actor, $body)),
            str_ends_with($path, '/learn') => new JsonResponse($this->learn($actor, $body)),
            str_ends_with($path, '/forget') => new JsonResponse($this->forget($actor)),
            str_ends_with($path, '/conversations') && $request->getMethod() === 'GET' => new JsonResponse($this->conversations($actor)),
            str_ends_with($path, '/conversations') && $request->getMethod() === 'DELETE' => new JsonResponse($this->deleteConversation($actor, (int) Arr::get($request->getQueryParams(), 'id'))),
            str_ends_with($path, '/conversations') => new JsonResponse($this->updateConversation($actor, $body)),
            str_ends_with($path, '/history') && $request->getMethod() === 'GET' => new JsonResponse($this->history($actor, (int) Arr::get($request->getQueryParams(), 'limit', 60), (bool) Arr::get($request->getQueryParams(), 'mark'), (int) Arr::get($request->getQueryParams(), 'conversation'))),
            str_ends_with($path, '/history') && $request->getMethod() === 'DELETE' => new JsonResponse($this->clearHistory($actor)),
            str_ends_with($path, '/history') => new JsonResponse($this->remember($actor, $body)),
            str_ends_with($path, '/schedule') && $request->getMethod() === 'GET' => new JsonResponse($this->schedule($actor)),
            str_ends_with($path, '/schedule') => new JsonResponse($this->plan($actor, $body)),
            str_ends_with($path, '/schedule/cancel') => new JsonResponse($this->cancel($actor, $body)),
            str_ends_with($path, '/seen') => new JsonResponse($this->seen($actor, (array) Arr::get($body, 'names', []))),
            str_ends_with($path, '/tts') => $this->tts($actor, (string) Arr::get($body, 'text', ''), (string) Arr::get($body, 'voice', '')),
            str_ends_with($path, '/models') => new JsonResponse($this->models($actor, (string) Arr::get($body, 'key', ''))),
            str_ends_with($path, '/live-cfg') => new JsonResponse($this->liveCfg($actor)),
            str_ends_with($path, '/tool') => new JsonResponse($this->runTool($actor, (string) Arr::get($body, 'name', ''), (array) Arr::get($body, 'args', []))),
            default => new JsonResponse(['error' => 'Bilinmeyen işlem'], 404),
        };
    }

    /**
     * Yazılan ya da tahmin edilen marka/modeli forumda TANIMLI ada eşler: "Mercedes Turizme 16" → "Mercedes-Benz" + "Tourismo 16 RHD".
     * Kaynak: forumdaki künyelerin model adları + admin eşleştirme listesi. Sayılar (16, 15, 516) birebir tutmalı.
     */
    public function canon(string $brand, string $model): array
    {
        $fold = fn ($s) => trim(preg_replace('/[^a-z0-9]+/', ' ', strtr(mb_strtolower((string) $s, 'UTF-8'), ['ç' => 'c', 'ğ' => 'g', 'ı' => 'i', 'ö' => 'o', 'ş' => 's', 'ü' => 'u', 'i̇' => 'i'])));
        $known = resolve(\Framio\UploadExif\Ai\VisionHistory::class)->knownModels(200);
        foreach ((array) json_decode((string) $this->settings->get('framio-upload-exif.assistant_model_map'), true) as $r) {
            if (!empty($r['brand']) && !empty($r['model'])) $known[$r['brand']][] = $r['model'];
        }
        if (!$known) return ['brand' => $brand, 'model' => $model, 'matched' => false];

        // Marka: en yakın tanımlı marka
        $fb = $fold($brand);
        $bestBrand = null;
        $bestB = 0;
        foreach (array_keys($known) as $kb) {
            $f = $fold($kb);
            $sc = $f === $fb ? 1 : (str_contains($f, $fb) || ($fb !== '' && str_contains($fb, $f)) ? 0.9 : 1 - levenshtein($f, $fb) / max(1, max(strlen($f), strlen($fb))));
            if ($sc > $bestB) {
                $bestB = $sc;
                $bestBrand = $kb;
            }
        }
        // Model marka adıyla yazıldıysa ayıkla
        $fm = $fold($model);
        foreach (array_keys($known) as $kb) {
            if (str_starts_with($fm, $fold($kb) . ' ')) $fm = trim(substr($fm, strlen($fold($kb))));
        }
        $pool = $bestB >= 0.6 ? [$bestBrand => $known[$bestBrand]] : $known;
        $nums = fn ($s) => preg_match_all('/\d+/', $s, $m) ? $m[0] : [];
        $want = $nums($fm);
        $best = null;
        $bestS = 0;
        foreach ($pool as $kb => $models) {
            foreach (array_unique($models) as $km) {
                $fk = $fold($km);
                $kn = $nums($fk);
                // Yazılan sayılar tanımlı adda da olmalı (16 ↔ "Tourismo 16 RHD"; 15 ≠ 16)
                if ($want && array_diff($want, $kn)) continue;
                $words = array_values(array_filter(explode(' ', preg_replace('/\d+/', ' ', $fm)), fn ($w) => strlen($w) > 1));
                $kw = array_values(array_filter(explode(' ', preg_replace('/\d+/', ' ', $fk)), fn ($w) => strlen($w) > 1));
                if (!$words) continue;
                $sum = 0;
                foreach ($words as $w) {
                    $m = 0;
                    foreach ($kw as $k) {
                        $m = max($m, $k === $w ? 1 : (str_starts_with($k, $w) || str_starts_with($w, $k) ? 0.85 : 1 - levenshtein($w, $k) / max(strlen($w), strlen($k))));
                    }
                    $sum += $m;
                }
                $sc = $sum / count($words);
                // Daha kısa ve tam karşılayan ad (varyantsız) eşitlikte önce; sayı da tutuyorsa öne
                $sc += ($want && !array_diff($want, $kn)) ? 0.05 : 0;
                if ($sc > $bestS) {
                    $bestS = $sc;
                    $best = [$kb, $km];
                }
            }
        }
        if ($best && $bestS >= 0.62) return ['brand' => $best[0], 'model' => $best[1], 'matched' => true, 'score' => round($bestS, 2)];

        return ['brand' => $bestB >= 0.6 ? $bestBrand : $brand, 'model' => $model, 'matched' => false];
    }

    /** Admin'deki "Marka | Model → tartışma" listesi: en uzun (en özel) model eşleşmesi kazanır */
    public function mappedDiscussion(string $brand, string $model): ?int
    {
        $rows = json_decode((string) $this->settings->get('framio-upload-exif.assistant_model_map'), true);
        if (!is_array($rows) || trim($model) === '') return null;
        $fold = fn ($s) => trim(preg_replace('/[^a-z0-9]+/', ' ', strtr(mb_strtolower((string) $s, 'UTF-8'), ['ç' => 'c', 'ğ' => 'g', 'ı' => 'i', 'ö' => 'o', 'ş' => 's', 'ü' => 'u', 'i̇' => 'i'])));
        $b = $fold($brand);
        $m = $fold($model);
        // "Mercedes-Benz Tourismo 16" gibi markalı yazım da kabul edilir
        if ($b !== '' && str_starts_with($m, $b . ' ')) $m = trim(substr($m, strlen($b)));
        $best = null;
        $bestLen = 0;
        foreach ($rows as $r) {
            $rb = $fold($r['brand'] ?? '');
            $rm = $fold($r['model'] ?? '');
            if ($rm === '' || ($rb !== '' && $b !== '' && $rb !== $b && !str_contains($b, $rb) && !str_contains($rb, $b))) continue;
            if (($m === $rm || str_starts_with($m . ' ', $rm . ' ')) && strlen($rm) > $bestLen) {
                $id = $this->discussionIdOf((string) ($r['discussion'] ?? ''));
                if ($id) {
                    $best = $id;
                    $bestLen = strlen($rm);
                }
            }
        }

        return $best;
    }

    /** "123", "/d/123-baslik", "https://site/d/123-baslik/5" → 123 */
    protected function discussionIdOf(string $v): ?int
    {
        $v = trim($v);
        if (preg_match('#/d/(\d+)#', $v, $m) || preg_match('/^(\d+)/', $v, $m)) return (int) $m[1];

        return null;
    }

    /** Öğrenmenin otomatiğe geçtiği onay sayısı (admin ayarı, varsayılan 3) */
    protected function autoAfter(): int
    {
        return max(2, (int) ($this->settings->get('framio-upload-exif.assistant_auto_after') ?: 3));
    }

    // ── Komutu anlama (kural tabanlı: hızlı, ücretsiz, Türkçe) ─────────────────

    public function parse(string $text): array
    {
        $raw = trim($text);
        $t = mb_strtolower(str_replace(['I', 'İ'], ['ı', 'i'], $raw), 'UTF-8');

        $words = ['sıfır' => 0, 'bir' => 1, 'iki' => 2, 'üç' => 3, 'dört' => 4, 'beş' => 5, 'altı' => 6, 'yedi' => 7, 'sekiz' => 8, 'dokuz' => 9, 'on' => 10];

        // Plaka: "06 ABC 123", "06abc123", "06 A B C 123"
        $plate = null;
        $up = mb_strtoupper(str_replace(['i', 'ı'], ['İ', 'I'], $raw), 'UTF-8');
        if (preg_match('/\b(\d{2})\s*((?:[A-ZÇĞİÖŞÜ]\s*){1,3})\s*(\d{2,5})\b/u', $up, $m)) {
            $plate = $m[1] . ' ' . preg_replace('/\s+/u', '', $m[2]) . ' ' . $m[3];
        }

        // Adet: "3 fotoğraf", "son üç", "hepsini"
        $count = null;
        if (preg_match('/(?<![\d\'’])(\d{1,3})\s*(?:tane|adet|fotoğraf|foto|görsel|resim|poz)/u', $t, $m) && !preg_match('/^(19|20)\d{2}$/', $m[1])) {
            $count = (int) $m[1];
        } elseif (preg_match('/\b(' . implode('|', array_keys($words)) . ')\s*(?:tane|adet|fotoğraf|foto|görsel|resim)/u', $t, $m)) {
            $count = $words[$m[1]];
        }
        if (preg_match('/\b(hepsi|hepsini|tümü|tümünü|bütün)/u', $t)) {
            $count = 0; // hepsi
        }

        $action = 'search';
        if (preg_match('/(paylaş|gönder|yükle|yolla|post|at\b|ekle)/u', $t)) $action = 'share';
        if (preg_match('/(iptal|vazgeç|dur\b|durdur|kapat)/u', $t)) $action = 'cancel';
        if (preg_match('/^(evet|tamam|olur|onayla|paylaş|gönder)\b/u', $t) && !$plate) $action = 'confirm';
        if (preg_match('/^(hayır|yok|istemiyorum)\b/u', $t)) $action = 'cancel';
        if (preg_match('/(klasör|klasörü)\s*(bağla|seç|değiştir)/u', $t)) $action = 'folder';
        if (preg_match('/(yardım|neler yapabilirsin|ne yapabilirsin)/u', $t)) $action = 'help';

        // Bölüm ipucu: "şehiriçi", "şehirlerarası", "turizm" vb.
        $tag = null;
        foreach ($this->db->table('tags')->whereNull('parent_id')->get(['slug', 'name']) as $tg) {
            $first = mb_strtolower(Str::before((string) $tg->name, ' '), 'UTF-8');
            if (mb_strlen($first) > 4 && str_contains($t, $first)) {
                $tag = $tg->slug;
                break;
            }
        }

        // Dosya adı araması: plaka yoksa tırnak içindeki ya da "adlı/isimli" sonrası ifade
        $query = $plate;
        if (!$query && preg_match('/["“”]([^"“”]{2,60})["“”]/u', $raw, $m)) $query = trim($m[1]);
        if (!$query && preg_match('/(?:adlı|isimli|içinde)\s+(.{2,60}?)(?:\s+(?:fotoğraf|foto|görsel|dosya)|$)/u', $raw, $m)) $query = trim($m[1]);

        // Planlama: "7 gün boyunca günde 10", "her gün saat 12'de", "2026 çekimlerinden", "Drive'dan"
        $days = preg_match('/(\d{1,2})\s*gün/u', $t, $m) ? (int) $m[1] : null;
        $perDay = preg_match('/günde\s*(\d{1,3})/u', $t, $m) ? (int) $m[1] : null;
        $time = null;
        if (preg_match('/saat\s*(\d{1,2})(?:[:.](\d{2}))?/u', $t, $m)) {
            $time = sprintf('%02d:%02d', min(23, (int) $m[1]), (int) ($m[2] ?? 0));
        } elseif (preg_match('/öğle(?:n|yin)?/u', $t)) {
            $time = '12:00';
        } elseif (preg_match('/akşam/u', $t)) {
            $time = '19:00';
        } elseif (preg_match('/sabah/u', $t)) {
            $time = '09:00';
        }
        $shotYear = preg_match('/\b(19\d{2}|20\d{2})(?:\s*|\'?\s*(?:te|ta|de|da|’te|’de)?\s*)(?:çekim|yılı|yılında|tarihli|fotoğraf|foto|poz|görsel)/u', $t, $m) ? (int) $m[1] : null;
        $source = str_contains($t, 'drive') ? 'drive' : (preg_match('/(klasör|masaüstü|bilgisayar)/u', $t) ? 'local' : null);
        if (preg_match('/(?<![\d\'’])(\d{1,3})\s*(?:farklı)?\s*(?:poz|fotoğraf|foto|görsel)/u', $t, $m)) $count = (int) $m[1];
        $diverse = (bool) preg_match('/farklı/u', $t);
        $notify = (bool) preg_match('/(haber ver|bildir|söyle)/u', $t);
        $today = (bool) preg_match('/\bbugün/u', $t);

        if ($action === 'share' && !$plate && ($count > 1 || $count === 0 || $days || $perDay || $time || $shotYear || preg_match('/(planla|zamanla|her gün|yeni fotoğraf)/u', $t))) {
            $action = $days || $perDay || $time || preg_match('/(planla|zamanla|her gün)/u', $t) ? 'plan' : 'batch';
        }
        if (preg_match('/(planla|zamanla)/u', $t) && $action === 'search') $action = 'plan';
        if (preg_match('/(planlarım|planlanan|zamanlanmış|sıradaki paylaşım)/u', $t)) $action = 'schedule_list';
        if (preg_match('/(planı|planları|zamanlanmışları)\s*(iptal|sil|durdur)/u', $t)) $action = 'schedule_cancel';

        return ['action' => $action, 'plate' => $plate, 'query' => $query, 'count' => $count, 'tag' => $tag, 'text' => $raw,
            'days' => $days, 'per_day' => $perDay, 'time' => $time, 'shot_year' => $shotYear, 'source' => $source,
            'diverse' => $diverse, 'notify' => $notify, 'today' => $today];
    }

    /**
     * Komutu yapay zekayla anlar (karmaşık, çok koşullu istekler için); yapay zeka yoksa ya da yanıt
     * vermezse kural tabanlı ayrıştırıcı kullanılır. Plaka her zaman kural tabanlı okunur (kesin).
     * $context: asistanın o an sorduğu soru (cevap mı yeni komut mu ayırt etmek için)
     */
    public function understand(User $actor, string $text, string $context = '', array $history = [], array $card = []): array
    {
        $base = $this->parse($text);
        $candidates = $this->ai->candidates($actor);
        if (!$candidates || mb_strlen(trim($text)) < 3) return $base + ['ai' => false];

        $sections = [];
        foreach ($this->db->table('tags')->orderBy('position')->get(['id', 'name', 'slug', 'parent_id']) as $t) {
            if ($t->parent_id) continue;
            $era = $this->era->tagEra((int) $t->id);
            $sections[] = $t->name . ($era ? ' (' . ($era === Era::CURRENT ? 'Güncel' : 'Arşiv') . ')' : '');
        }
        $year = (int) Carbon::now()->format('Y');

        $system = "Bir ulaşım fotoğrafı forumunun Türkçe asistanısın. Kullanıcının son mesajını aşağıdaki JSON şemasına çevir. Bugün: " . Carbon::now()->format('d.m.Y') . ".\n"
            . "Forum bölümleri: " . implode('; ', $sections) . ".\n"
            . "Güncel/Arşiv kuralı: çekim yılı {$year} ya da " . ($year - 1) . " ise Güncel, daha eskiyse Arşiv.\n"
            . "Sen konuşmayı bağlamıyla anlayan, akıllı ve doğal konuşan bir asistansın (Gemini/ChatGPT/Claude gibi). Önceki mesajlara bak: kullanıcı önceki bir işe atıfta bulunuyor, düzeltme yapıyor ya da soru soruyor olabilir.\n"
            . "'Leb demeden leblebiyi anla': kullanıcının asıl niyetini yarım cümleden, kısaltmadan, yazım hatasından ve önceki mesajlardan çıkar; makul varsayılanları kendin doldur, gereksiz soru sorma. Yalnızca gerçekten belirsiz ve sonucu değiştiren bir bilgi eksikse sor.\n"
            . "reply alanı her zaman sıcak, doğal, akıcı ve insan gibi olsun; robotik kalıplar, gereksiz özür ve madde işareti kullanma. Kullanıcıya 'siz' diye hitap et.\n"
            . "JSON alanları (bilinmeyeni null bırak):\n"
            . "{\"action\": \"share (tek araç/plaka) | batch (birden çok fotoğraf hemen) | plan (ileri tarihe zamanla) | search | schedule_list | schedule_cancel | folder | help | cancel | confirm | answer | correct (bekleyen karttaki bilgiyi düzeltme) | chat (soru, sohbet, açıklama isteği — iş değil)\",\n"
            . " \"items\": kullanıcı TEK mesajda birbirinden farklı birden çok belirli iş istiyorsa (ör. \"Antalya'dan bir Travego paylaş, ayrıca Esenler'den bir Tourismo 15 paylaş\") her biri için [{\"count\": 1, \"brand\": null, \"model\": null, \"company\": null, \"location\": null, \"shot_year\": null, \"note\": \"ör. eski kasa, rastgele\"}] — o zaman action=\"multi\"; tek iş ise null,\n"
            . " ÖNEMLİ: per_topic ve topics_scope YALNIZCA kullanıcı açıkça 'her başlığa / her markaya birer' gibi bir dağıtım istediğinde dolar; belirli bir model ya da araç istendiğinde (\"bir Travego paylaş\") per_topic=null, topics_scope=null, filters.model doldurulur, section=null.\n"
            . " \"corrections\": {\"company\": null, \"plate\": null, \"brand\": null, \"model\": null, \"location\": null, \"topic_hint\": \"istenen başlık/bölüm ipucu ya da null\"},\n"
            . " \"reply\": \"action chat ise kullanıcıya verilecek doğal, bilgili, kısa Türkçe yanıt; correct ise yaptığını anlatan kısa cümle; değilse null\",\n"
            . " \"count\": sayı ya da null, \"per_topic\": her hedef başlığa kaç adet (\"her başlıkta 1'er\" → 1) ya da null,\n"
            . " \"section\": hedef bölüm ipucu (ör. \"otobüs\", \"kamyon\", \"şehiriçi\") ya da null, \"era\": \"current\" | \"archive\" | null (\"güncel başlıklar\" → current),\n"
            . " \"topics_scope\": \"brand_topics\" (her markanın alt başlıkları) | \"one_topic\" | null, \"topic_name\": belirli başlık adı ya da null,\n"
            . " \"location\": çekim yeri filtresi (ör. \"Esenler Otogarı, İstanbul\") ya da null, \"shot_year\": çekim yılı ya da null,\n"
            . " \"source\": \"drive\" | \"local\" | null, \"only_new\": daha önce paylaşılmamış olanlar mı (true/false),\n"
            . " \"filters\": {\"company\": null, \"plate\": null, \"brand\": null, \"model\": null} (\"fark etmez\" denenler null; model varyantıyla birlikte yazılır: \"yeni kasa 16 SHD Travego\" → model \"Travego 16 SHD\"; firma adı tam: \"Metro Turizm\"),\n"
            . " \"per_post\": bir mesajda kaç poz/kare olsun (\"tek kare\", \"sadece 1 fotoğraf\" → 1; belirtilmediyse null),\n"
            . " \"note\": kasa/nesil gibi ek ayrıntı (ör. \"yeni kasa\", \"eski kasa\") ya da null,\n"
            . " \"auto\": kullanıcı soru sorulmadan/otomatik yapılmasını istiyorsa true, \"diverse\": her fotoğraf farklı araç olsun mu,\n"
            . " \"days\": null, \"per_day\": null, \"time\": \"HH:MM\" ya da null, \"notify\": haber verilsin mi,\n"
            . " \"answer\": {\"any\": soru serbest bırakıldıysa (\"fark etmez\", \"sen seç\", \"otomatik\") true, \"yes\": onay (\"evet\", \"başla\") true, \"no\": ret true, \"value\": verilen değer ya da null}}\n"
            . "SADECE geçerli JSON döndür.";

        // Gerçek çok turlu sohbet geçmişi (son 12 mesaj)
        $messages = [];
        foreach (array_slice($history, -12) as $m) {
            $content = trim(mb_substr((string) ($m['text'] ?? ''), 0, 500));
            if ($content === '') continue;
            $messages[] = [
                'role' => ($m['who'] ?? '') === 'me' ? 'user' : 'assistant',
                'content' => $content,
            ];
        }

        $extra = [];
        if ($card) {
            $extra[] = 'Şu an onay bekleyen fotoğraf kartı: ' . json_encode($card, JSON_UNESCAPED_UNICODE)
                . ' (Kullanıcı bu karttaki bir bilgiyi düzeltiyorsa action="correct" yap ve corrections alanına YALNIZCA değişen alanları yaz.)';
        }
        if ($context) {
            $extra[] = 'Az önce sorduğun soru: "' . $context . '". Mesaj bu soruya bir CEVAP ise action="answer" yap ve answer alanını doldur; yeni ve tam bir istekse cevap sayma.';
        }
        $userPrompt = ($extra ? implode("\n", $extra) . "\n\n" : '') . $text;

        // 1) Gemini Native Function Calling + Agent Loop (aktif soru-cevap bağlamı $context yokken çalışır)
        if ($context === '') {
            $agentSystem = "Sen Ulaşım Arşiv forumunun (Framio Asistan) akıllı, sıcak, deneyimli ve doğal Türkçe yapay zeka asistanısın.\n"
                . $this->liveContext($actor) . "\n"
                . "Konuşma ve Karar Kuralları:\n"
                . "- Kullanıcıya 'siz' diye hitap et; 2-3 cümlelik doğal, akıcı ve insan gibi yanıt ver. Robotik menüler veya madde listeleri kurma.\n"
                . "- Bilgi sorusu, forumda plaka/başlık sorgusu, plan kontrolü veya çoklu/marka bazlı paylaşım isteklerinde ÖNCE ilgili salt-okunur aracı (get_section_topics, search_forum, find_topic, list_schedule) sessizce çağır ve forumdaki GERÇEK marka adlarını, bölüm adlarını ve tartışma sayılarını gör.\n"
                . "- Çoklu / toplu paylaşım veya planlama isteğinde (ör. '5 ana marka konusu içindeki bütün tartışmalara birer mesaj hazırla'):\n"
                . "  1) Önce get_section_topics çağırarak ilgili bölümdeki gerçek markaları ve toplam tartışma sayısını öğren.\n"
                . "  2) Eğer bölüm, hangi markalar olduğu veya kartların tek tek onaylanıp onaylanmayacağı gibi sonucu değiştiren bir detay belirsizse, HEMEN batch_share çağırma; bunun yerine önce kullanıcıya ne anladığını (ör. 2025-2026 Güncel kuralı), forumda bulduğun gerçek marka adlarını ve toplam tartışma sayısını doğal bir dille özetle ve eksik 1-2 noktayı tek cümlede sor.\n"
                . "  3) ÖNEMLİ: Kullanıcı bölüm adı (Şehirlerarası, Turizm, Şehiriçi, Kamyon vb.) belirtmediyse ve get_section_topics birden fazla bölüm döndürdüyse, tek bir bölümü varsayma; uygun bölümleri kısaca sayıp hangisinde (veya hepsinde mi) işlem yapacağını sor.\n"
                . "  4) Kullanıcı onayladığında veya tüm detayları baştan net verdiyse doğrudan batch_share / plan_schedule / share_photo aracını çağır.\n"
                . "- Tek plaka/araç paylaşımı, kart düzeltme, onaylama, iptal veya klasör bağlama gibi net komutlarda gereksiz soru sormadan doğrudan ilgili işlem aracını çağır.";

            $toolRes = $this->ai->completeWithTools(
                $candidates,
                $userPrompt,
                $this->toolDeclarations(),
                $agentSystem,
                $messages,
                fn (string $name, array $args) => $this->executeServerTool($actor, $name, $args)
            );
            if ($toolRes) {
                $meta = ['trace' => $toolRes['trace'] ?? [], 'model' => $toolRes['model'] ?? ''];
                if ($toolRes['type'] === 'text' && $toolRes['text'] !== '') {
                    return ['action' => 'chat', 'reply' => $toolRes['text'], 'ai' => true, 'agent' => true] + $meta + $base;
                }
                if ($toolRes['type'] === 'action' && !empty($toolRes['name'])) {
                    return $this->mapToolToIntent($toolRes['name'], (array) ($toolRes['args'] ?? []), (string) ($toolRes['text'] ?? ''), $base) + $meta;
                }
            }
        }

        // 2) Yedek: diğer sağlayıcılar (OpenAI/Claude/Groq vb.) için çok turlu yapılandırılmış JSON
        $j = $this->ai->completeJson($candidates, $userPrompt, 8, $system, $messages);
        if (!$j) return $base + ['ai' => false, 'agent_error' => $this->ai->lastToolError];

        $intent = $base;
        $action = (string) ($j['action'] ?? '');
        $intent['corrections'] = array_filter((array) ($j['corrections'] ?? []), fn ($v) => is_string($v) && trim($v) !== '');
        $intent['reply'] = is_string($j['reply'] ?? null) ? trim($j['reply']) : '';
        if ($action === 'multi' && !empty($j['items']) && is_array($j['items'])) {
            $items = [];
            foreach (array_slice($j['items'], 0, 10) as $it) {
                if (!is_array($it)) continue;
                $items[] = [
                    'count' => max(1, min(20, (int) ($it['count'] ?? 1))),
                    'brand' => is_string($it['brand'] ?? null) ? $it['brand'] : null,
                    'model' => is_string($it['model'] ?? null) ? $it['model'] : null,
                    'company' => is_string($it['company'] ?? null) ? $it['company'] : null,
                    'location' => is_string($it['location'] ?? null) ? $it['location'] : null,
                    'shot_year' => !empty($it['shot_year']) ? (int) $it['shot_year'] : null,
                    'note' => is_string($it['note'] ?? null) ? $it['note'] : null,
                ];
            }
            if ($items) return ['action' => 'multi', 'items' => $items, 'reply' => $intent['reply'], 'source' => $j['source'] ?? null, 'ai' => true] + $base;
        }
        if (in_array($action, ['correct', 'chat'], true)) {
            return ['action' => $action, 'corrections' => $intent['corrections'], 'reply' => $intent['reply'], 'ai' => true] + $base;
        }
        if (in_array($action, ['share', 'batch', 'plan', 'search', 'schedule_list', 'schedule_cancel', 'folder', 'help', 'cancel', 'confirm', 'answer'], true)) {
            // Tek plaka verildiyse "share" kalır (kural tabanlı okuma kesin)
            $intent['action'] = $base['plate'] && in_array($action, ['batch', 'search'], true) ? $base['action'] : $action;
        }
        foreach (['count', 'days', 'per_day'] as $k) {
            if (isset($j[$k]) && is_numeric($j[$k])) $intent[$k] = (int) $j[$k];
        }
        if (!empty($j['time']) && preg_match('/^\d{1,2}:\d{2}$/', (string) $j['time'])) $intent['time'] = (string) $j['time'];
        if (!empty($j['shot_year'])) $intent['shot_year'] = (int) $j['shot_year'];
        if (in_array($j['source'] ?? null, ['drive', 'local'], true)) $intent['source'] = $j['source'];
        foreach (['notify', 'diverse', 'auto', 'only_new'] as $k) {
            if (isset($j[$k])) $intent[$k] = (bool) $j[$k];
        }
        $intent['per_topic'] = isset($j['per_topic']) && is_numeric($j['per_topic']) ? max(1, (int) $j['per_topic']) : null;
        $intent['section'] = $j['section'] ?? null;
        $intent['era'] = in_array($j['era'] ?? null, ['current', 'archive'], true) ? $j['era'] : null;
        $intent['topics_scope'] = $j['topics_scope'] ?? null;
        $intent['topic_name'] = $j['topic_name'] ?? null;
        $intent['location'] = $j['location'] ?? null;
        $intent['note'] = is_string($j['note'] ?? null) ? trim($j['note']) : null;
        $intent['per_post'] = isset($j['per_post']) && is_numeric($j['per_post']) ? max(1, min(10, (int) $j['per_post'])) : null;
        $intent['filters'] = array_filter((array) ($j['filters'] ?? []), fn ($v) => is_string($v) && trim($v) !== '');
        $intent['answer'] = (array) ($j['answer'] ?? []);
        $intent['ai'] = true;

        // Plaka yokken çok koşullu bir paylaşım isteği her zaman çoklu iştir (tek araç "share" değil)
        if (in_array($intent['action'], ['share', 'search'], true) && !$intent['plate']
            && ($intent['per_topic'] || $intent['topics_scope'] === 'brand_topics' || ($intent['count'] ?? 0) > 1 || $intent['shot_year'] || $intent['location'] || ($intent['auto'] ?? false) && $intent['action'] === 'share')) {
            $intent['action'] = ($intent['days'] || $intent['per_day'] || $intent['time']) ? 'plan' : 'batch';
        }
        // Yeni bir istekte "answer" yorumu gereksiz
        if ($intent['action'] !== 'answer') $intent['answer'] = [];
        if ($this->ai->lastToolError) $intent['agent_error'] = $this->ai->lastToolError;

        return $intent;
    }

    /**
     * Hedef başlıklar: "güncel otobüs başlıklarında her markanın alt başlıkları" → o bölümdeki (ve dönemdeki)
     * marka etiketlerinin altındaki fotoğraf başlıkları. "Diğer Konular" gibi genel etiketler dışarıda kalır.
     */
    public function targets(User $actor, array $body): array
    {
        $section = mb_strtolower(str_replace(['I', 'İ'], ['ı', 'i'], (string) Arr::get($body, 'section', '')), 'UTF-8');
        $stop = ['fotoğrafları', 'fotoğraf', 'fotoğraflar', 'araçları', 'bölümü', 'konuları', 'güncel', 'arşiv', 'hakkında'];
        $words = array_values(array_filter(preg_split('/[\s,]+/u', $section), fn ($w) => mb_strlen($w) > 3 && !in_array($w, $stop, true)));
        $era = Arr::get($body, 'era');
        $tags = $this->db->table('tags')->get(['id', 'name', 'slug', 'parent_id'])->keyBy('id');
        $lower = fn ($v) => mb_strtolower(str_replace(['I', 'İ'], ['ı', 'i'], (string) $v), 'UTF-8');
        $rootOf = function ($id) use ($tags, &$rootOf) {
            $t = $tags[$id] ?? null;
            return $t && $t->parent_id ? $rootOf($t->parent_id) : $id;
        };

        $tagIds = [];
        foreach ($tags as $t) {
            if (!$t->parent_id) continue; // marka/alt etiketler
            $name = $lower($t->name);
            if (preg_match('/(diğer konu|sohbet|haber|arşiv içerik)/u', $name)) continue;
            $root = $tags[$rootOf($t->id)] ?? null;
            $rootName = $lower($root->name ?? '');
            if ($words && !collect($words)->every(fn ($w) => str_contains($rootName, mb_substr($w, 0, 6)))) continue;
            if ($era && $this->era->tagEra((int) $t->id) !== $era && !($era === Era::CURRENT && $this->era->tagEra((int) $t->id) === null)) continue;
            $tagIds[] = (int) $t->id;
        }
        if (!$tagIds) return ['topics' => []];

        $rows = $this->db->table('discussions')->join('discussion_tag', 'discussion_tag.discussion_id', '=', 'discussions.id')
            ->whereIn('discussion_tag.tag_id', $tagIds)->whereNull('discussions.hidden_at')
            ->select('discussions.id', 'discussions.title', 'discussion_tag.tag_id')->orderBy('discussions.id')->get();
        $out = [];
        foreach ($rows as $r) {
            if (isset($out[$r->id])) continue;
            if (!$this->describe((int) $r->id, $actor)) continue;
            if ($era && $this->era->ofDiscussion((int) $r->id) !== $era) continue;
            $rootTag = $tags[$rootOf($r->tag_id)] ?? null;
            $out[$r->id] = ['discussion_id' => (int) $r->id, 'title' => $r->title, 'brand' => $tags[$r->tag_id]->name ?? '', 'section' => $rootTag->name ?? '', 'section_slug' => $rootTag->slug ?? ''];
        }

        // Birden çok bölüm eşleştiyse (ör. "otobüs" → Şehirlerarası + Turizm) hangisi olduğu sorulabilsin
        $sections = [];
        $brands = [];
        foreach ($out as $t) {
            $sections[$t['section_slug']] = ['slug' => $t['section_slug'], 'name' => $t['section'], 'count' => ($sections[$t['section_slug']]['count'] ?? 0) + 1];
            $bk = $t['section_slug'] . '|' . $t['brand'];
            $brands[$bk] = ['brand' => $t['brand'], 'section' => $t['section'], 'count' => ($brands[$bk]['count'] ?? 0) + 1];
        }
        $brandList = array_values($brands);
        usort($brandList, fn ($a, $b) => $b['count'] <=> $a['count']);

        return ['topics' => array_values($out), 'sections' => array_values($sections), 'brands' => $brandList, 'total_topics' => count($out)];
    }

    // ── Başlık önerisi ───────────────────────────────────────────────────────

    protected function keys(array $body): array
    {
        $brand = trim((string) Arr::get($body, 'brand', ''));
        $model = trim((string) Arr::get($body, 'model', ''));
        $company = trim((string) Arr::get($body, 'company', ''));
        $keys = [];
        if ($brand && $model) $keys[] = 'model:' . Str::slug($brand . ' ' . $model);
        if ($brand) $keys[] = 'brand:' . Str::slug($brand);
        if ($company) $keys[] = 'company:' . Str::slug($company);

        return array_values(array_filter($keys, fn ($k) => !str_ends_with($k, ':')));
    }

    protected function describe(int $discussionId, User $actor): ?array
    {
        $d = Discussion::whereVisibleTo($actor)->find($discussionId);
        if (!$d || $d->is_locked || $d->hidden_at) return null;
        if (!$actor->can('reply', $d)) return null;

        $tagRows = $this->db->table('discussion_tag')
            ->join('tags', 'tags.id', '=', 'discussion_tag.tag_id')
            ->where('discussion_tag.discussion_id', $d->id)
            ->get(['tags.name', 'tags.parent_id', 'tags.color', 'tags.position'])
            ->all();

        usort($tagRows, function ($a, $b) {
            $pa = empty($a->parent_id) ? 0 : 1;
            $pb = empty($b->parent_id) ? 0 : 1;
            if ($pa !== $pb) return $pa <=> $pb;
            return ((int) ($a->position ?? 0)) <=> ((int) ($b->position ?? 0));
        });

        $tags = [];
        foreach ($tagRows as $tr) {
            $tags[] = [
                'name' => (string) $tr->name,
                'is_child' => !empty($tr->parent_id),
                'color' => (string) ($tr->color ?? ''),
            ];
        }

        return [
            'discussion_id' => (int) $d->id,
            'title' => (string) $d->title,
            'url' => '/d/' . $d->id . '-' . $d->slug,
            'tags' => $tags,
        ];
    }

    public function route(User $actor, array $body): array
    {
        $out = [];
        $auto = false;

        // 0) Yönetici eşleştirmesi (Marka + Model → tartışma): en güvenilir kaynak
        if ($mapped = $this->mappedDiscussion((string) Arr::get($body, 'brand', ''), (string) Arr::get($body, 'model', ''))) {
            if ($d = $this->describe($mapped, $actor)) $out[] = $d + ['reason' => 'admin'];
        }

        // 1) Kullanıcının öğrendikleri (en özelden genele: model → marka → firma)
        $wantEra = $this->era->enabled() ? $this->era->forYear((int) Arr::get($body, 'year') ?: null) : null;
        foreach ($this->keys($body) as $key) {
            if ($wantEra) $key .= '@' . $wantEra;
            $r = $this->db->table('framio_assistant_routes')->where('user_id', $actor->id)->where('route_key', $key)->first();
            if ($r && ($d = $this->describe((int) $r->discussion_id, $actor))) {
                $learned = (int) $r->hits >= $this->autoAfter() && str_starts_with($key, 'model:');
                $out[] = $d + ['reason' => $learned ? 'learned' : 'history', 'hits' => (int) $r->hits];
                $auto = $auto || $learned;
                break;
            }
        }

        // 2) Forum: bu model/marka fotoğraflarının en çok paylaşıldığı başlıklar
        if ($this->db->getSchemaBuilder()->hasTable('framio_seo_entities')) {
            $brand = trim((string) Arr::get($body, 'brand', ''));
            $model = trim((string) Arr::get($body, 'model', ''));
            // 0) Konunun devamı: bu plaka daha önce paylaşıldıysa aynı başlık; ardından aynı firmanın aynı modeli
            $plate = Str::slug(preg_replace('/\s+/', ' ', strtoupper(trim((string) Arr::get($body, 'plate', '')))));
            $company = trim((string) Arr::get($body, 'company', ''));
            if ($plate !== '') {
                $rows = $this->db->table('framio_seo_entities')->where('type', 'plate')->where('slug', $plate)
                    ->groupBy('discussion_id')->selectRaw('discussion_id, COUNT(DISTINCT post_id) as n, MAX(post_id) as last')
                    ->orderByDesc('n')->orderByDesc('last')->limit(3)->get();
                foreach ($rows as $row) {
                    if (collect($out)->contains('discussion_id', (int) $row->discussion_id)) continue;
                    if ($d = $this->describe((int) $row->discussion_id, $actor)) $out[] = $d + ['reason' => 'plate', 'count' => (int) $row->n];
                }
            }
            if ($company !== '' && $brand) {
                $ids = $this->db->table('framio_seo_entities')->where('type', 'company')->where('slug', Str::slug($company))->pluck('post_id');
                $q = $this->db->table('framio_seo_entities')->whereIn('post_id', $ids)
                    ->where('type', $model ? 'model' : 'brand')->where('slug', Str::slug($model ? $brand . ' ' . $model : $brand))
                    ->groupBy('discussion_id')->selectRaw('discussion_id, COUNT(DISTINCT post_id) as n')->orderByDesc('n')->limit(2)->get();
                foreach ($q as $row) {
                    if (collect($out)->contains('discussion_id', (int) $row->discussion_id)) continue;
                    if ($d = $this->describe((int) $row->discussion_id, $actor)) $out[] = $d + ['reason' => $model ? 'model' : 'brand', 'count' => (int) $row->n];
                }
            }
            foreach ([['model', $brand && $model ? Str::slug($brand . ' ' . $model) : null], ['brand', $brand ? Str::slug($brand) : null]] as [$type, $slug]) {
                if (!$slug) continue;
                $rows = $this->db->table('framio_seo_entities')->where('type', $type)->where('slug', $slug)
                    ->groupBy('discussion_id')->selectRaw('discussion_id, COUNT(DISTINCT post_id) as n')
                    ->orderByDesc('n')->limit(5)->get();
                foreach ($rows as $row) {
                    if (collect($out)->contains('discussion_id', (int) $row->discussion_id)) continue;
                    if ($d = $this->describe((int) $row->discussion_id, $actor)) {
                        $out[] = $d + ['reason' => $type, 'count' => (int) $row->n];
                    }
                }
                if (count($out) >= 4) break;
            }
        }

        // Model biliniyorsa başlık adı modeli içermeli (ör. Tourismo fotoğrafı EGO ya da Travego başlığına önerilmez);
        // uyan başlık yoksa başlık adlarında model aranır
        $modelName = trim((string) Arr::get($body, 'model', ''));
        if ($modelName !== '') {
            $key = mb_strtolower(preg_split('/\s+/', $modelName)[0], 'UTF-8');
            if (mb_strlen($key) >= 3) {
                $out = array_values(array_filter($out, fn ($s) => $s['reason'] === 'admin' || str_contains(mb_strtolower($s['title'], 'UTF-8'), $key)));
                if (!$out) {
                    $ids = $this->db->table('discussions')->whereNull('hidden_at')
                        ->where('title', 'like', '%' . $key . '%')->orderByDesc('comment_count')->limit(6)->pluck('id');
                    foreach ($ids as $id) {
                        if ($d = $this->describe((int) $id, $actor)) $out[] = $d + ['reason' => 'title'];
                    }
                }
                $auto = $auto && (bool) $out;
            }
        }

        // Güncel / Arşiv: çekim yılına göre doğru döneme ait aynı adlı başlık kullanılır
        $want = $this->era->forYear((int) Arr::get($body, 'year') ?: null);
        if ($want && $this->era->enabled()) {
            $fixed = [];
            foreach ($out as $sug) {
                $era = $this->era->ofDiscussion($sug['discussion_id']);
                if ($era && $era !== $want) {
                    $mirror = $this->era->counterpart($sug['discussion_id'], $want, (string) Arr::get($body, 'brand', ''));
                    $sug = $mirror && ($d = $this->describe($mirror, $actor)) ? $d + ['reason' => $sug['reason'], 'era_moved' => true] : null;
                    if ($sug && $sug['reason'] === 'learned') $auto = $auto && true;
                }
                if ($sug && !collect($fixed)->contains('discussion_id', $sug['discussion_id'])) {
                    $sug['era'] = $want;
                    $fixed[] = $sug;
                }
            }
            $out = $fixed;
            if (!$out) $auto = false;
        }

        // Klasör yolu ipucu ("…/Şehirlerarası Otobüsler"): o bölümdeki başlıklar öne alınır
        $hint = mb_strtolower(str_replace(['I', 'İ'], ['ı', 'i'], (string) Arr::get($body, 'hint', '')), 'UTF-8');
        $words = array_values(array_filter(preg_split('/[\s\/_.-]+/u', $hint), fn ($w) => mb_strlen($w) > 3 && !preg_match('/^\d+$/', $w)));
        if ($words && count($out) > 1) {
            foreach ($out as $i => &$sug) {
                $names = mb_strtolower(str_replace(['I', 'İ'], ['ı', 'i'], implode(' ', $this->db->table('discussion_tag')->join('tags', 'tags.id', '=', 'discussion_tag.tag_id')
                    ->where('discussion_tag.discussion_id', $sug['discussion_id'])->pluck('tags.name')->all())), 'UTF-8');
                $sug['_score'] = count(array_filter($words, fn ($w) => str_contains($names, mb_substr($w, 0, 6)))) * 10 - $i;
            }
            unset($sug);
            usort($out, fn ($a, $b) => $b['_score'] <=> $a['_score']);
            $out = array_map(function ($x) { unset($x['_score']); return $x; }, $out);
        }

        return ['suggestions' => array_slice($out, 0, 5), 'auto' => $auto, 'auto_after' => $this->autoAfter(), 'era' => $want];
    }

    // ── Öğrenme ──────────────────────────────────────────────────────────────

    public function learn(User $actor, array $body): array
    {
        $discussionId = (int) Arr::get($body, 'discussion_id');
        if (!$discussionId || !$this->describe($discussionId, $actor)) {
            return ['ok' => false];
        }
        foreach ($this->keys($body) as $key) {
            // Güncel ve Arşiv için ayrı öğrenilir
            if ($e = $this->era->ofDiscussion($discussionId)) $key .= '@' . $e;
            $r = $this->db->table('framio_assistant_routes')->where('user_id', $actor->id)->where('route_key', $key)->first();
            if ($r && (int) $r->discussion_id === $discussionId) {
                $this->db->table('framio_assistant_routes')->where('id', $r->id)->update(['hits' => $r->hits + 1, 'updated_at' => Carbon::now()]);
            } elseif ($r) {
                // Farklı başlık seçildi: öğrenme baştan başlar (yanlış otomatikleşme olmasın)
                $this->db->table('framio_assistant_routes')->where('id', $r->id)->update(['discussion_id' => $discussionId, 'hits' => 1, 'updated_at' => Carbon::now()]);
            } else {
                $this->db->table('framio_assistant_routes')->insert(['user_id' => $actor->id, 'route_key' => $key, 'discussion_id' => $discussionId, 'hits' => 1, 'updated_at' => Carbon::now()]);
            }
        }

        return ['ok' => true];
    }

    // ── Sohbet geçmişi ───────────────────────────────────────────────────────

    public function history(User $actor, int $limit, bool $mark = false, int $conversation = 0): array
    {
        $limit = max(10, min(500, $limit));
        $q = $this->db->table('framio_assistant_messages')->where('user_id', $actor->id);
        // Sohbet seçilmediyse (yeni sohbet) yalnızca okunmamış bildirimler döner
        $conversation ? $q->where('conversation_id', $conversation) : $q->where('role', 'notice')->where('seen', false);
        $rows = $q->orderByDesc('id')->limit($limit)->get(['id', 'role', 'text', 'seen', 'created_at'])->reverse()->values();
        $unseen = $this->db->table('framio_assistant_messages')->where('user_id', $actor->id)->where('seen', false)->count();
        // Görüntülenen bildirimler okundu sayılır
        if ($mark) {
            $this->db->table('framio_assistant_messages')->where('user_id', $actor->id)->where('seen', false)->update(['seen' => true]);
        }

        return ['messages' => $rows->map(fn ($r) => ['id' => (int) $r->id, 'role' => $r->role, 'text' => $r->text, 'seen' => (bool) $r->seen, 'at' => $r->created_at])->all(), 'unseen' => $unseen];
    }

    public function remember(User $actor, array $body): array
    {
        $role = in_array(Arr::get($body, 'role'), ['me', 'bot'], true) ? Arr::get($body, 'role') : 'bot';
        $text = mb_substr(trim((string) Arr::get($body, 'text', '')), 0, 2000);
        if ($text === '') return ['ok' => false];
        $now = Carbon::now();
        $conv = (int) Arr::get($body, 'conversation_id');
        if ($conv && !$this->db->table('framio_assistant_conversations')->where('id', $conv)->where('user_id', $actor->id)->exists()) $conv = 0;
        if (!$conv) {
            // İlk mesaj yeni sohbeti açar; başlık kullanıcının ilk cümlesidir
            $conv = (int) $this->db->table('framio_assistant_conversations')->insertGetId([
                'user_id' => $actor->id, 'title' => mb_substr(preg_replace('/\s+/', ' ', $text), 0, 80), 'created_at' => $now, 'updated_at' => $now,
            ]);
        } else {
            $this->db->table('framio_assistant_conversations')->where('id', $conv)->update(['updated_at' => $now]);
        }
        $this->db->table('framio_assistant_messages')->insert(['user_id' => $actor->id, 'conversation_id' => $conv, 'role' => $role, 'text' => $text, 'seen' => true, 'created_at' => $now]);

        return ['ok' => true, 'conversation_id' => $conv];
    }

    // ── Sohbet listesi: başa tutturma, arşiv, silme ─────────────────────────

    public function conversations(User $actor): array
    {
        $rows = $this->db->table('framio_assistant_conversations')->where('user_id', $actor->id)
            ->orderByDesc('pinned')->orderByDesc('updated_at')->limit(300)->get();

        return ['conversations' => $rows->map(fn ($r) => [
            'id' => (int) $r->id, 'title' => $r->title, 'pinned' => (bool) $r->pinned, 'archived' => (bool) $r->archived, 'at' => $r->updated_at,
        ])->all()];
    }

    public function updateConversation(User $actor, array $body): array
    {
        $q = $this->db->table('framio_assistant_conversations')->where('id', (int) Arr::get($body, 'id'))->where('user_id', $actor->id);
        $set = [];
        foreach (['pinned', 'archived'] as $k) {
            if (Arr::has($body, $k)) $set[$k] = (bool) Arr::get($body, $k);
        }
        if (Arr::has($body, 'title') && trim((string) Arr::get($body, 'title')) !== '') $set['title'] = mb_substr(trim((string) Arr::get($body, 'title')), 0, 120);

        return ['ok' => $set ? (bool) $q->update($set) : false];
    }

    public function deleteConversation(User $actor, int $id): array
    {
        $own = $this->db->table('framio_assistant_conversations')->where('id', $id)->where('user_id', $actor->id);
        if (!$own->exists()) return ['ok' => false];
        $this->db->table('framio_assistant_messages')->where('user_id', $actor->id)->where('conversation_id', $id)->delete();
        $own->delete();

        return ['ok' => true];
    }

    public function clearHistory(User $actor): array
    {
        return ['ok' => true, 'removed' => $this->db->table('framio_assistant_messages')->where('user_id', $actor->id)->delete()];
    }

    // ── Planlı paylaşımlar ───────────────────────────────────────────────────

    public function schedule(User $actor): array
    {
        $rows = $this->db->table('framio_assistant_schedule')->where('user_id', $actor->id)->where('status', 'pending')->orderBy('publish_at')->limit(300)->get();
        $byDay = [];
        foreach ($rows as $r) {
            $day = Carbon::parse($r->publish_at)->timezone($this->tz())->format('d.m.Y H:i');
            $byDay[$day] = ($byDay[$day] ?? 0) + 1;
        }

        return ['pending' => count($rows), 'slots' => $byDay];
    }

    protected function tz(): string
    {
        return (string) ($this->settings->get('framio-custom-homepage.explore_timezone') ?: 'Europe/Istanbul');
    }

    /** items: [{discussion_id, content, label, publish_at (ISO, yerel saat)}] */
    public function plan(User $actor, array $body): array
    {
        $items = (array) Arr::get($body, 'items', []);
        $planId = substr(sha1($actor->id . microtime()), 0, 12);
        $n = 0;
        foreach (array_slice($items, 0, 500) as $it) {
            $did = (int) ($it['discussion_id'] ?? 0);
            $content = trim((string) ($it['content'] ?? ''));
            if (!$did || $content === '' || !$this->describe($did, $actor)) continue;
            try {
                $at = Carbon::parse((string) ($it['publish_at'] ?? ''), $this->tz())->utc();
            } catch (\Throwable $e) {
                continue;
            }
            $this->db->table('framio_assistant_schedule')->insert([
                'user_id' => $actor->id, 'plan' => $planId, 'discussion_id' => $did, 'content' => $content,
                'label' => mb_substr((string) ($it['label'] ?? ''), 0, 190), 'publish_at' => $at, 'status' => 'pending', 'created_at' => Carbon::now(),
            ]);
            $n++;
        }

        return ['ok' => $n > 0, 'plan' => $planId, 'count' => $n] + $this->schedule($actor);
    }

    public function cancel(User $actor, array $body): array
    {
        $q = $this->db->table('framio_assistant_schedule')->where('user_id', $actor->id)->where('status', 'pending');
        if ($plan = Arr::get($body, 'plan')) $q->where('plan', $plan);

        return ['ok' => true, 'cancelled' => $q->update(['status' => 'cancelled'])];
    }

    /** Daha önce yüklenmiş dosya adları ("yeni fotoğraf" komutunda tekrar paylaşılmasın) */
    public function seen(User $actor, array $names): array
    {
        $norm = fn ($n) => mb_strtolower(preg_replace('/\.[a-z0-9]+$/i', '', basename((string) $n)), 'UTF-8');
        $wanted = [];
        foreach (array_slice($names, 0, 2000) as $n) $wanted[$norm($n)] = $n;
        if (!$wanted) return ['seen' => []];

        // 1) İstenen dosya adlarıyla eşleşen yüklemelerin (id => normName) haritası
        $candidates = [];
        $this->db->table('framio_media_images')
            ->where('user_id', $actor->id)
            ->select(['id', 'filename'])
            ->orderBy('id')
            ->chunk(1000, function ($rows) use (&$candidates, $wanted, $norm) {
                foreach ($rows as $r) {
                    $k = $norm($r->filename);
                    if (isset($wanted[$k])) {
                        $candidates[(int) $r->id] = $k;
                    }
                }
            });

        if (!$candidates) return ['seen' => []];

        // 2) Yalnızca aktif (gizlenmemiş) bir tartışma gönderisinde gerçekten yer alan görselleri say
        $have = [];
        foreach (array_chunk(array_keys($candidates), 40) as $idChunk) {
            $posts = $this->db->table('posts')
                ->join('discussions', 'discussions.id', '=', 'posts.discussion_id')
                ->whereNull('posts.hidden_at')
                ->whereNull('discussions.hidden_at')
                ->where('posts.type', 'comment')
                ->where(function ($q) use ($idChunk) {
                    foreach ($idChunk as $id) {
                        $q->orWhere('posts.content', 'like', '%id="' . $id . '"%')
                          ->orWhere('posts.content', 'like', '%id=' . $id . ' %')
                          ->orWhere('posts.content', 'like', '%id=' . $id . ']%');
                    }
                })
                ->select(['posts.content'])
                ->get();

            foreach ($posts as $p) {
                if (preg_match_all('/\bid=["\']?(\d+)["\']?/i', (string) $p->content, $m)) {
                    foreach ($m[1] as $foundId) {
                        $fid = (int) $foundId;
                        if (isset($candidates[$fid])) {
                            $have[$candidates[$fid]] = true;
                        }
                    }
                }
            }
        }

        return ['seen' => array_values(array_map(fn ($k) => $wanted[$k], array_keys(array_intersect_key($wanted, $have))))];
    }

    public function forget(User $actor): array
    {
        $n = $this->db->table('framio_assistant_routes')->where('user_id', $actor->id)->delete();

        return ['ok' => true, 'removed' => $n];
    }

    /** Doğal Türkçe sesli yanıt (TTS): Gemini / OpenAI anahtarıyla ses üretir; başarısızsa 204 döner (tarayıcı yedeği) */
    public function tts(User $actor, string $text, string $voice = ''): ResponseInterface
    {
        $candidates = $this->ai->candidates($actor);
        $res = $this->ai->synthesizeSpeech($candidates, $text, $voice);
        if (!$res || empty($res['audio'])) {
            return new Response('php://temp', 204);
        }

        $stream = new Stream('php://temp', 'wb+');
        $stream->write($res['audio']);
        $stream->rewind();

        return new Response($stream, 200, [
            'Content-Type' => $res['mime'],
            'Cache-Control' => 'private, max-age=86400',
            'X-Framio-TTS' => $res['provider'],
        ]);
    }

    /** Kullanıcının kendi Gemini anahtarıyla erişebildiği modelleri listeler */
    public function models(User $actor, string $testKey = ''): array
    {
        $key = trim($testKey) ?: $this->ai->personalGeminiKey($actor);
        if (!$key) {
            return ['has_key' => false, 'chat' => [], 'live' => [], 'tts' => [], 'saved_model' => (string) $actor->getPreference('framio_personal_ai_model')];
        }
        $list = $this->ai->listGeminiModels($key);

        return [
            'has_key' => true,
            'chat' => $list['chat'],
            'live' => $list['live'],
            'tts' => $list['tts'],
            'saved_model' => (string) $actor->getPreference('framio_personal_ai_model'),
        ];
    }

    /**
     * Gemini Live API (canlı sesli sohbet) yapılandırması.
     * Yalnızca kullanıcının kendi Gemini API anahtarı kullanılır (site anahtarı tarayıcıya gönderilmez).
     */
    public function liveCfg(User $actor): array
    {
        $key = $this->ai->personalGeminiKey($actor);
        if (!$key) {
            return [
                'ok' => false,
                'need_key' => true,
                'error' => 'Canlı sesli asistan için önce kendi Google Gemini API anahtarınızı ekleyin.',
            ];
        }
        $model = $this->ai->pickLiveModel($key);
        if (!$model) {
            return [
                'ok' => false,
                'error' => 'Bu Gemini API anahtarı canlı sesli (Live) bir modele erişemiyor.',
            ];
        }

        $system = "Sen Ulaşım Arşiv forumunun (Framio Asistan) doğal, sıcak, deneyimli ve bilgili Türkçe sesli asistanısın.\n"
            . $this->liveContext($actor) . "\n"
            . "Kullanıcıya 'siz' diye hitap et. Yanıtların 2-3 cümlelik doğal insan konuşması gibi akıcı ve net olsun. "
            . "Çoklu veya marka bazlı paylaşım istendiğinde önce get_section_topics aracını sessizce çağırıp forumdaki gerçek marka adlarını ve tartışma sayılarını gör; kullanıcı bölüm belirtmediyse ve birden fazla bölüm varsa tek bir bölümü varsaymadan uygun bölümleri kısaca sayıp hangisinde (veya hepsinde mi) işlem yapacağını sor, onay gelince işlemi başlat.";

        return [
            'ok' => true,
            'model' => $model,
            'url' => 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=' . rawurlencode($key),
            'system' => $system,
            'tools' => $this->toolDeclarations(),
        ];
    }

    /** Canlı bağlam: kullanıcının bekleyen planları, son yüklemeleri, öğrenilen rotaları ve forum bölümleri */
    protected function liveContext(User $actor): string
    {
        $year = (int) Carbon::now()->format('Y');
        $sections = [];
        foreach ($this->db->table('tags')->orderBy('position')->get(['id', 'name', 'parent_id']) as $t) {
            if ($t->parent_id) continue;
            $era = $this->era->tagEra((int) $t->id);
            $sections[] = $t->name . ($era ? ' (' . ($era === Era::CURRENT ? 'Güncel' : 'Arşiv') . ')' : '');
        }

        $sched = $this->schedule($actor);
        $learned = $this->db->table('framio_assistant_routes')->where('user_id', $actor->id)->count();
        $wm = (string) ($actor->getPreference('framio_assistant_watermark') ?: 'none');

        $recent = [];
        if ($this->db->getSchemaBuilder()->hasTable('framio_media_images')) {
            $recent = $this->db->table('framio_media_images')->where('user_id', $actor->id)
                ->orderByDesc('id')->limit(5)->pluck('filename')->all();
        }

        $lines = [
            'Bugün: ' . Carbon::now()->format('d.m.Y H:i') . ' (' . $this->tz() . ').',
            'Kullanıcı: ' . $actor->username . ' | Filigran tercihi: ' . $wm . ' | Öğrenilmiş rota sayısı: ' . $learned . '.',
            'Bekleyen planlı paylaşım: ' . (int) ($sched['pending'] ?? 0) . ' adet' . (!empty($sched['slots']) ? ' (ilk zamanlar: ' . implode(', ', array_slice(array_keys($sched['slots']), 0, 4)) . ')' : '') . '.',
            'Güncel/Arşiv kuralı: çekim yılı ' . $year . ' veya ' . ($year - 1) . ' ise Güncel, daha eskiyse Arşiv.',
            'Forum bölümleri: ' . implode('; ', $sections) . '.',
        ];
        if ($recent) {
            $lines[] = 'Kullanıcının son yüklediği dosyalar: ' . implode(', ', $recent) . '.';
        }

        return implode("\n", $lines);
    }

    /** Hem metin agent döngüsü hem Gemini Live API için ortak araç tanımları */
    public function toolDeclarations(): array
    {
        return [
            [
                'name' => 'search_forum',
                'description' => 'Forumda plaka, firma, marka, model veya başlık adına göre daha önce paylaşılmış konuları ve gönderi sayılarını arar (salt-okunur).',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'query' => ['type' => 'STRING', 'description' => 'Aranacak plaka (ör. 34 ABC 123), firma, model veya başlık kelimesi'],
                    ],
                    'required' => ['query'],
                ],
            ],
            [
                'name' => 'find_topic',
                'description' => 'Verilen araç bilgileri (marka, model, plaka, firma, çekim yılı) için forumdaki en uygun Güncel veya Arşiv başlık önerilerini bulur (salt-okunur).',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'brand' => ['type' => 'STRING', 'description' => 'Araç markası (ör. Mercedes-Benz)'],
                        'model' => ['type' => 'STRING', 'description' => 'Araç modeli (ör. Travego 16 SHD)'],
                        'plate' => ['type' => 'STRING', 'description' => 'Plaka (varsa)'],
                        'company' => ['type' => 'STRING', 'description' => 'Firma adı (varsa)'],
                        'year' => ['type' => 'INTEGER', 'description' => 'Çekim yılı (ör. 2026)'],
                    ],
                ],
            ],
            [
                'name' => 'list_schedule',
                'description' => 'Kullanıcının bekleyen planlı (zamanlanmış) paylaşımlarını listeler (salt-okunur).',
            ],
            [
                'name' => 'get_section_topics',
                'description' => 'Belirli bir forum bölümündeki ve dönemdeki (current/archive) marka alt başlıklarını listeler (salt-okunur).',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'section' => ['type' => 'STRING', 'description' => 'Bölüm ipucu (ör. otobüs, şehirlerarası, kamyon)'],
                        'era' => ['type' => 'STRING', 'description' => 'current veya archive'],
                    ],
                ],
            ],
            [
                'name' => 'share_photo',
                'description' => 'Tek bir araç veya plaka fotoğrafını bağlı klasörden/Drive\'dan bulup paylaşım akışını başlatır.',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'plate' => ['type' => 'STRING', 'description' => 'Araç plakası'],
                        'query' => ['type' => 'STRING', 'description' => 'Dosya adı veya arama ifadesi'],
                        'brand' => ['type' => 'STRING'],
                        'model' => ['type' => 'STRING'],
                        'company' => ['type' => 'STRING'],
                        'location' => ['type' => 'STRING'],
                        'shot_year' => ['type' => 'INTEGER'],
                        'topic_name' => ['type' => 'STRING'],
                        'source' => ['type' => 'STRING', 'description' => 'drive veya local'],
                        'per_post' => ['type' => 'INTEGER'],
                    ],
                ],
            ],
            [
                'name' => 'batch_share',
                'description' => 'Birden çok fotoğrafı hemen toplu olarak seçip paylaşır.',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'count' => ['type' => 'INTEGER', 'description' => 'Toplam fotoğraf sayısı'],
                        'per_topic' => ['type' => 'INTEGER', 'description' => 'Her başlığa kaç fotoğraf'],
                        'section' => ['type' => 'STRING'],
                        'era' => ['type' => 'STRING', 'description' => 'current veya archive'],
                        'topics_scope' => ['type' => 'STRING', 'description' => 'brand_topics veya one_topic'],
                        'brand' => ['type' => 'STRING'],
                        'model' => ['type' => 'STRING'],
                        'company' => ['type' => 'STRING'],
                        'location' => ['type' => 'STRING'],
                        'shot_year' => ['type' => 'INTEGER'],
                        'source' => ['type' => 'STRING', 'description' => 'drive veya local'],
                        'only_new' => ['type' => 'BOOLEAN'],
                        'diverse' => ['type' => 'BOOLEAN'],
                        'auto' => ['type' => 'BOOLEAN'],
                        'note' => ['type' => 'STRING'],
                        'per_post' => ['type' => 'INTEGER'],
                    ],
                ],
            ],
            [
                'name' => 'plan_schedule',
                'description' => 'Fotoğrafları ileri tarihlere ve belirli saatlere bölerek zamanlar.',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'count' => ['type' => 'INTEGER'],
                        'days' => ['type' => 'INTEGER', 'description' => 'Kaç gün boyunca'],
                        'per_day' => ['type' => 'INTEGER', 'description' => 'Günde kaç fotoğraf'],
                        'time' => ['type' => 'STRING', 'description' => 'HH:MM saat (ör. 12:00)'],
                        'section' => ['type' => 'STRING'],
                        'era' => ['type' => 'STRING'],
                        'brand' => ['type' => 'STRING'],
                        'model' => ['type' => 'STRING'],
                        'company' => ['type' => 'STRING'],
                        'location' => ['type' => 'STRING'],
                        'shot_year' => ['type' => 'INTEGER'],
                        'source' => ['type' => 'STRING'],
                        'only_new' => ['type' => 'BOOLEAN'],
                        'diverse' => ['type' => 'BOOLEAN'],
                        'notify' => ['type' => 'BOOLEAN'],
                    ],
                ],
            ],
            [
                'name' => 'cancel_schedule',
                'description' => 'Kullanıcının bekleyen planlı paylaşımlarını iptal eder.',
            ],
            [
                'name' => 'correct_card',
                'description' => 'Şu an onay bekleyen fotoğraf kartındaki marka, model, firma, plaka, yer veya başlık bilgisini düzeltir.',
                'parameters' => [
                    'type' => 'OBJECT',
                    'properties' => [
                        'company' => ['type' => 'STRING'],
                        'plate' => ['type' => 'STRING'],
                        'brand' => ['type' => 'STRING'],
                        'model' => ['type' => 'STRING'],
                        'location' => ['type' => 'STRING'],
                        'topic_hint' => ['type' => 'STRING'],
                        'reply' => ['type' => 'STRING', 'description' => 'Kullanıcıya düzeltmeyi bildiren kısa Türkçe cümle'],
                    ],
                ],
            ],
            [
                'name' => 'connect_folder',
                'description' => 'Kullanıcının fotoğraf klasörü veya Google Drive kaynağı bağlama ekranını açar.',
            ],
            [
                'name' => 'confirm_action',
                'description' => 'Onay bekleyen mevcut işlemi veya fotoğraf kartını onaylar.',
            ],
            [
                'name' => 'cancel_action',
                'description' => 'Devam eden veya onay bekleyen işlemi iptal eder.',
            ],
        ];
    }

    /** Salt-okunur sunucu araçlarını çalıştırır; istemci/yazma aracıysa null döner */
    protected function executeServerTool(User $actor, string $name, array $args): ?array
    {
        if ($name === 'list_schedule') {
            return $this->schedule($actor);
        }
        if ($name === 'find_topic') {
            return $this->route($actor, $args);
        }
        if ($name === 'get_section_topics') {
            return $this->targets($actor, $args);
        }
        if ($name === 'search_forum') {
            $q = trim((string) ($args['query'] ?? ''));
            if ($q === '') return ['matches' => []];
            $matches = [];
            if ($this->db->getSchemaBuilder()->hasTable('framio_seo_entities')) {
                $slug = Str::slug($q);
                $rows = $this->db->table('framio_seo_entities')
                    ->where('slug', 'like', '%' . $slug . '%')
                    ->groupBy('discussion_id', 'type')
                    ->selectRaw('discussion_id, type, COUNT(DISTINCT post_id) as posts')
                    ->orderByDesc('posts')->limit(6)->get();
                foreach ($rows as $r) {
                    if ($d = $this->describe((int) $r->discussion_id, $actor)) {
                        $matches[] = $d + ['match_type' => $r->type, 'posts' => (int) $r->posts];
                    }
                }
            }
            if (count($matches) < 5) {
                $ids = $this->db->table('discussions')->whereNull('hidden_at')
                    ->where('title', 'like', '%' . $q . '%')->orderByDesc('comment_count')->limit(5)->pluck('id');
                foreach ($ids as $id) {
                    if (collect($matches)->contains('discussion_id', (int) $id)) continue;
                    if ($d = $this->describe((int) $id, $actor)) {
                        $matches[] = $d + ['match_type' => 'title'];
                    }
                }
            }

            return ['query' => $q, 'count' => count($matches), 'matches' => $matches];
        }

        return null;
    }

    /** Canlı sesli oturumdan gelen salt-okunur araç çağrısını çalıştırır */
    public function runTool(User $actor, string $name, array $args): array
    {
        $res = $this->executeServerTool($actor, $name, $args);

        return $res !== null ? ['ok' => true, 'result' => $res] : ['ok' => false, 'client_action' => true];
    }

    /** İstemci araç çağrısını AssistantPanel'in beklediği intent formatına çevirir */
    protected function mapToolToIntent(string $name, array $args, string $reply, array $base): array
    {
        $intent = $base;
        $intent['ai'] = true;
        $intent['agent'] = true;
        $intent['reply'] = $reply;

        if ($name === 'correct_card') {
            $r = is_string($args['reply'] ?? null) ? trim($args['reply']) : $reply;
            unset($args['reply']);
            return ['action' => 'correct', 'corrections' => array_filter($args, fn ($v) => is_string($v) && trim($v) !== ''), 'reply' => $r, 'ai' => true, 'agent' => true] + $base;
        }
        if ($name === 'cancel_schedule') return ['action' => 'schedule_cancel'] + $intent;
        if ($name === 'connect_folder') return ['action' => 'folder'] + $intent;
        if ($name === 'confirm_action') return ['action' => 'confirm'] + $intent;
        if ($name === 'cancel_action') return ['action' => 'cancel'] + $intent;

        $intent['action'] = match ($name) {
            'share_photo' => 'share',
            'batch_share' => 'batch',
            'plan_schedule' => 'plan',
            default => 'chat',
        };
        foreach (['plate', 'query', 'section', 'era', 'topics_scope', 'topic_name', 'location', 'source', 'note', 'time'] as $k) {
            if (!empty($args[$k]) && is_string($args[$k])) $intent[$k] = trim($args[$k]);
        }
        foreach (['count', 'days', 'per_day', 'shot_year', 'per_topic', 'per_post'] as $k) {
            if (isset($args[$k]) && is_numeric($args[$k])) $intent[$k] = (int) $args[$k];
        }
        foreach (['only_new', 'diverse', 'auto', 'notify'] as $k) {
            if (isset($args[$k])) $intent[$k] = (bool) $args[$k];
        }
        $filters = [];
        foreach (['brand', 'model', 'company', 'plate'] as $k) {
            if (!empty($args[$k]) && is_string($args[$k])) $filters[$k] = trim($args[$k]);
        }
        if ($filters) $intent['filters'] = $filters;

        return $intent;
    }
}
