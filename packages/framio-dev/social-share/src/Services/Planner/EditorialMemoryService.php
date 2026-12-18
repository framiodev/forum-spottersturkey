<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use GuzzleHttp\Client;
use Illuminate\Database\ConnectionInterface;

/**
 * Editörün AI taslakları üzerinde yaptığı manuel revizyonları kaydeder,
 * aradaki farktan üslup/dil/bilgi kuralları çıkarır ve sonraki tüm AI metin
 * üretimlerine (hem Sosyal Yönetim hem forum içi AI Metin Hazırla) hafıza olarak enjekte eder.
 */
class EditorialMemoryService
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings
    ) {
    }

    public function ensureTable(): void
    {
        try {
            $prefix = $this->db->getTablePrefix();
            $this->db->statement("CREATE TABLE IF NOT EXISTS `{$prefix}framio_social_style_memory` (
                `id` INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
                `target` VARCHAR(20) NOT NULL DEFAULT 'showcase',
                `company` VARCHAR(120) NULL,
                `model` VARCHAR(120) NULL,
                `plate` VARCHAR(40) NULL,
                `ai_original` MEDIUMTEXT NOT NULL,
                `editor_final` MEDIUMTEXT NOT NULL,
                `learned_rules` TEXT NULL,
                `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
                INDEX `idx_target_created` (`target`, `created_at`),
                INDEX `idx_company` (`company`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        } catch (\Throwable $e) {
        }
    }

    /**
     * AI'ın ilk metni ile editörün revize ettiği son metin arasında anlamlı fark varsa
     * hafızaya kaydeder ve AI ile 1-2 maddelik üslup/bilgi dersi çıkarır.
     */
    public function recordRevision(
        string $target,
        string $aiOriginal,
        string $editorFinal,
        ?string $company = null,
        ?string $model = null,
        ?string $plate = null
    ): bool {
        $orig = trim(preg_replace('/\s+/', ' ', $aiOriginal));
        $final = trim(preg_replace('/\s+/', ' ', $editorFinal));
        if ($orig === '' || $final === '' || $orig === $final) {
            return false;
        }
        // Çok küçük (1-2 harf) değişiklikleri atla; anlamlı revizyonları öğren
        similar_text($orig, $final, $pct);
        if ($pct > 97.5 && abs(mb_strlen($orig) - mb_strlen($final)) < 12) {
            return false;
        }

        $this->ensureTable();
        $learned = $this->extractLessons($aiOriginal, $editorFinal);

        try {
            $this->db->table('framio_social_style_memory')->insert([
                'target' => $target ?: 'showcase',
                'company' => $company ? mb_substr(trim($company), 0, 120) : null,
                'model' => $model ? mb_substr(trim($model), 0, 120) : null,
                'plate' => $plate ? mb_substr(trim($plate), 0, 40) : null,
                'ai_original' => $aiOriginal,
                'editor_final' => $editorFinal,
                'learned_rules' => $learned,
                'created_at' => Carbon::now('Europe/Istanbul'),
            ]);
            return true;
        } catch (\Throwable $e) {
            return false;
        }
    }

    /**
     * Sonraki AI metin üretimlerine enjekte edilecek editör hafızası bağlamını döndürür.
     */
    public function contextFor(string $target = 'showcase', ?string $company = null): string
    {
        $this->ensureTable();
        try {
            $recent = $this->db->table('framio_social_style_memory')
                ->where('target', $target)
                ->orderBy('id', 'desc')
                ->limit(6)
                ->get(['company', 'model', 'editor_final', 'learned_rules']);

            if ($recent->isEmpty()) {
                // Hedefe özel kayıt yoksa genel son kayıtları al
                $recent = $this->db->table('framio_social_style_memory')
                    ->orderBy('id', 'desc')
                    ->limit(4)
                    ->get(['company', 'model', 'editor_final', 'learned_rules']);
            }
            if ($recent->isEmpty()) {
                return '';
            }

            $parts = [];
            $rules = [];
            foreach ($recent as $r) {
                if (!empty($r->learned_rules)) {
                    $rules[] = '- ' . trim((string) $r->learned_rules);
                }
            }
            if ($rules) {
                $parts[] = "EDİTÖRÜN ÖNCEKİ REVİZYONLARINDAN ÖĞRENİLEN ÜSLUP VE BİLGİ KURALLARI (bunlara mutlaka uy):\n"
                    . implode("\n", array_slice($rules, 0, 5));
            }

            // Editörün bizzat onayladığı son 2 gerçek metin örneği
            $examples = [];
            foreach ($recent->take(2) as $r) {
                $examples[] = "--- Örnek (" . trim(($r->company ?? '') . ' ' . ($r->model ?? '')) . ") ---\n"
                    . mb_substr(trim((string) $r->editor_final), 0, 700);
            }
            if ($examples) {
                $parts[] = "EDİTÖRÜN BİZZAT REVİZE EDİP ONAYLADIĞI SON METİNLER (bu kalemi, ritmi ve dili birebir benimse):\n"
                    . implode("\n\n", $examples);
            }

            // Aynı firma için daha önce yapılmış özel bir düzeltme varsa ekle
            if ($company && mb_strlen(trim($company)) >= 4) {
                $firstWord = strtok(trim($company), ' ');
                if ($firstWord && mb_strlen($firstWord) >= 4) {
                    $firmMem = $this->db->table('framio_social_style_memory')
                        ->where('company', 'like', '%' . $firstWord . '%')
                        ->orderBy('id', 'desc')
                        ->first(['editor_final', 'learned_rules']);
                    if ($firmMem && !empty($firmMem->learned_rules)) {
                        $parts[] = "BU FİRMA ({$company}) İÇİN EDİTÖR HAFIZASI:\n" . trim((string) $firmMem->learned_rules);
                    }
                }
            }

            return implode("\n\n", $parts);
        } catch (\Throwable $e) {
            return '';
        }
    }

    /**
     * Her 24 saatte 1 (veya manuel) kendi hesaplarımızın (son 50 gönderi) ve referans hesaplarımızın
     * (en yüksek etkileşimli 40 gönderi) dilini tarayıp dinamik "Canlı Dil & Üslup Kılavuzu" üretir.
     */
    public function refreshBrandVoice(): array
    {
        $this->ensureTable();
        $out = [];
        $showcaseIg = trim((string) $this->settings->get('framio-social-share.planner_showcase_ig_id', ''));
        $feedIg = trim((string) $this->settings->get('framio-social-share.planner_feed_ig_id', ''));

        // Referans hesapların en yüksek etkileşimli 35 gönderisi
        $refCaptions = $this->db->table('framio_social_reference_media')
            ->whereNotNull('caption')->where('caption', '!=', '')
            ->orderBy('likes', 'desc')->limit(35)
            ->get(['username', 'likes', 'caption']);
        $refBlock = [];
        foreach ($refCaptions as $r) {
            $refBlock[] = "- @{$r->username} ({$r->likes} beğeni): " . mb_substr(trim(preg_replace('/\s+/', ' ', (string) $r->caption)), 0, 220);
        }
        $refText = implode("\n", $refBlock);

        foreach (['showcase' => $showcaseIg, 'feed' => $feedIg] as $target => $igId) {
            $ownQ = $this->db->table('framio_social_media_insights')
                ->whereNotNull('caption')->where('caption', '!=', '');
            if ($igId !== '') {
                $ownQ->where('ig_id', $igId);
            }
            $ownRows = $ownQ->orderBy('posted_at', 'desc')->limit(50)->get(['likes', 'comments', 'caption']);
            if ($ownRows->isEmpty()) continue;

            $ownBlock = [];
            foreach ($ownRows as $o) {
                $ownBlock[] = "- ({$o->likes} beğeni, {$o->comments} yorum): " . mb_substr(trim(preg_replace('/\s+/', ' ', (string) $o->caption)), 0, 240);
            }

            $revRows = $this->db->table('framio_social_style_memory')
                ->where('target', $target)->orderBy('id', 'desc')->limit(10)->pluck('learned_rules')->filter();
            $revText = $revRows->isNotEmpty() ? implode("\n- ", $revRows->all()) : '';

            $roleDesc = $target === 'showcase'
                ? '@spottersturkey (Vitrin — yüksek kalite, derin hikâye, sadık spotter kitlesi)'
                : '@spottersturkeycom (Yayın Akışı — hızlı arşiv, haber, 10K büyüme odaklı)';

            $prompt = "Aşağıda {$roleDesc} hesabımızın son 50 gerçek Instagram gönderisi ile Türkiye'nin en iyi referans spotter hesaplarının en çok etkileşim alan gönderileri yer alıyor.\n"
                . "Bunların TAMAMINI analiz et ve yapay zekanın sonraki gönderilerde birebir uygulayacağı net, somut bir 'CANLI DİL & ÜSLUP KILAVUZU' (en fazla 8-10 kısa madde, Türkçe) çıkar:\n"
                . "1) Bu hesabın gerçek cümle ritmi, tonu ve açılış tarzı nasıl?\n"
                . "2) Hangi bilgi sırasını ve detayları seviyor (firma, devir geçmişi, filo adedi, hat, donanım)?\n"
                . "3) Referans hesaplarda en çok etkileşim getiren anlatım açıları neler?\n"
                . "4) Bu hesapta ASLA kullanılmaması gereken yapay/kalıp ifadeler neler (ör. 'objektifimize takıldı', 'Ankara'da görüntülendi' vb.)?\n\n"
                . "KENDİ HESABIMIZIN SON GÖNDERİLERİ:\n" . implode("\n", array_slice($ownBlock, 0, 40)) . "\n\n"
                . ($refText !== '' ? "REFERANS HESAPLARIN EN İYİ GÖNDERİLERİ:\n" . mb_substr($refText, 0, 4500) . "\n\n" : '')
                . ($revText !== '' ? "EDİTÖRÜN SON REVİZYON KURALLARI:\n- " . $revText : '');

            $guide = $this->callGeminiGuide($prompt);
            if ($guide !== '') {
                $this->settings->set("framio-social-share.learned_voice_{$target}", $guide);
                $this->settings->set("framio-social-share.learned_voice_{$target}_at", Carbon::now('Europe/Istanbul')->toDateTimeString());
                $out[$target] = mb_strlen($guide);
            }
        }
        return $out;
    }

    /** 24 saatte bir güncellenen dinamik dil & üslup kılavuzunu döndürür */
    public function learnedVoice(string $target = 'showcase'): string
    {
        $val = trim((string) $this->settings->get("framio-social-share.learned_voice_{$target}", ''));
        if ($val === '' && $target !== 'showcase') {
            $val = trim((string) $this->settings->get('framio-social-share.learned_voice_showcase', ''));
        }
        return $val !== '' ? "HESAPLARIMIZDAN VE REFERANSLARDAN ÖĞRENİLEN CANLI DİL & ÜSLUP KILAVUZU:\n" . $val : '';
    }

    protected function callGeminiGuide(string $prompt): string
    {
        $http = new Client(['timeout' => 25, 'http_errors' => false]);
        foreach (GeminiKeys::all($this->settings) as $key) {
            try {
                $url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' . urlencode($key);
                $res = $http->post($url, [
                    'json' => [
                        'contents' => [['parts' => [['text' => $prompt]]]],
                        'generationConfig' => ['temperature' => 0.25, 'maxOutputTokens' => 700],
                    ],
                ]);
                if ($res->getStatusCode() < 400) {
                    $data = json_decode((string) $res->getBody(), true);
                    $txt = trim((string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? ''));
                    if (mb_strlen($txt) >= 50) return mb_substr($txt, 0, 1800);
                }
            } catch (\Throwable $e) {
            }
        }
        return '';
    }

    /** İki metni kıyaslayıp 1-2 cümlelik net üslup/bilgi dersi çıkarır */
    protected function extractLessons(string $aiOriginal, string $editorFinal): ?string
    {
        $prompt = "Bir sosyal medya editörü, yapay zekanın yazdığı Instagram taslağını elle revize etti.\n"
            . "İki metni kıyasla ve editörün dil, üslup, ton, uzunluk veya bilgi açısından neyi değiştirdiğini sonraki paylaşımlarda uygulanacak 1-2 kısa, somut kural halinde Türkçe özetle (en fazla 250 karakter).\n\n"
            . "AI İLK METNİ:\n" . mb_substr($aiOriginal, 0, 1200) . "\n\n"
            . "EDİTÖRÜN SON HALİ:\n" . mb_substr($editorFinal, 0, 1200);

        $http = new Client(['timeout' => 12, 'http_errors' => false]);
        foreach (GeminiKeys::all($this->settings) as $key) {
            try {
                $url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=' . urlencode($key);
                $res = $http->post($url, [
                    'json' => [
                        'contents' => [['parts' => [['text' => $prompt]]]],
                        'generationConfig' => ['temperature' => 0.2, 'maxOutputTokens' => 150],
                    ],
                ]);
                if ($res->getStatusCode() < 400) {
                    $data = json_decode((string) $res->getBody(), true);
                    $txt = trim((string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? ''));
                    if ($txt !== '') return mb_substr($txt, 0, 320);
                }
            } catch (\Throwable $e) {
            }
        }
        return null;
    }
}
