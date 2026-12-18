<?php

namespace Framio\SocialShare\Services\Planner;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use Illuminate\Database\ConnectionInterface;

/**
 * Birleşik gelen kutusu: bağlı hesapların son gönderilerine gelen yorumlar + hesabın etiketlendiği gönderiler.
 * Yorumlar sınıflandırılır; yanıtlar yalnızca editör onayıyla gönderilir (otomatik yanıt yok).
 */
class InboxService
{
    public function __construct(
        protected ConnectionInterface $db,
        protected GraphClient $graph,
        protected SettingsRepositoryInterface $settings,
        protected RecommendationRepository $recs
    ) {
    }

    public function sync(int $mediaLimit = 15): int
    {
        $n = 0;
        foreach ($this->graph->accounts() as $acc) {
            $media = $this->graph->get($acc['ig_id'] . '/media', ['fields' => 'id,permalink', 'limit' => $mediaLimit], $acc['token']);
            foreach ($media['data'] ?? [] as $m) {
                $comments = $this->graph->paged($m['id'] . '/comments', ['fields' => 'id,text,username,timestamp', 'limit' => 50], $acc['token'], 200);
                foreach ($comments as $c) {
                    $n += $this->store($acc, 'comment', $c['id'], $m['id'], $m['permalink'] ?? null, $c['username'] ?? null, $c['text'] ?? '', $c['timestamp'] ?? null);
                }
            }
            $tags = $this->graph->get($acc['ig_id'] . '/tags', ['fields' => 'id,caption,username,permalink,timestamp', 'limit' => 25], $acc['token']);
            foreach ($tags['data'] ?? [] as $t) {
                $n += $this->store($acc, 'mention', 'tag_' . $t['id'], $t['id'], $t['permalink'] ?? null, $t['username'] ?? null, $t['caption'] ?? '', $t['timestamp'] ?? null);
            }
        }
        // Mevcut yeni kayıtları da güncel kuralla yeniden sınıflandır
        $existing = $this->db->table('framio_social_inbox')->where('status', 'new')->get(['id', 'username', 'text', 'kind', 'category']);
        foreach ($existing as $ex) {
            $newCat = $this->classify($ex->username, (string) $ex->text, (string) $ex->kind);
            if ($newCat !== $ex->category) {
                $this->db->table('framio_social_inbox')->where('id', $ex->id)->update(['category' => $newCat, 'updated_at' => Carbon::now()]);
            }
        }

        return $n;
    }

    protected function store(array $acc, string $kind, string $extId, ?string $mediaId, ?string $permalink, ?string $user, string $text, ?string $ts): int
    {
        if ($this->db->table('framio_social_inbox')->where('external_id', $extId)->exists()) return 0;
        // Kendi hesaplarımızın yorumları kutuya alınmaz
        $own = array_map(fn ($a) => mb_strtolower((string) $a['name']), $this->graph->accounts());
        if ($user && in_array(mb_strtolower($user), $own, true)) return 0;

        $category = $this->classify($user, $text);
        $this->db->table('framio_social_inbox')->insert([
            'account_key' => $acc['ig_id'], 'kind' => $kind, 'external_id' => $extId, 'media_id' => $mediaId,
            'permalink' => $permalink, 'username' => $user, 'text' => $text, 'category' => $category,
            'status' => 'new', 'posted_at' => $ts ? Carbon::parse($ts) : null,
            'created_at' => Carbon::now(), 'updated_at' => Carbon::now(),
        ]);

        if ($category === 'marka') {
            $this->recs->add('isbirligi', "İş birliği fırsatı: @{$user}",
                ($kind === 'mention' ? 'Bu hesap sizi bir gönderisinde etiketledi.' : 'Bu marka/firma hesabı gönderinize yorum yaptı.')
                . ' Collab gönderisi veya özel çekim teklifi için uygun zaman.',
                ['permalink' => $permalink, 'text' => mb_substr($text, 0, 300)], $acc['ig_id'], 85, "isbirligi:{$user}:" . Carbon::now()->format('Y-m'));
        }
        return 1;
    }

    public function classify(?string $user, string $text, string $kind = 'comment'): string
    {
        $t = mb_strtolower(trim($text), 'UTF-8');
        $brands = array_filter(array_map('trim', explode(',', mb_strtolower((string) $this->settings->get('framio-social-share.planner_brand_accounts',
            'varanturkiye,kaleseyahat,kamilkoccom,pamukkaleturizm,metroturizm,mercedesbenzotobus,mercedesbenzturk,man_turkiye,mankamyonotobus,temsa,scaniatr,volvotrucksturkiye,dafturkiye,fordtrucks,neoplan,setra'), 'UTF-8'))));
        if ($user && in_array(mb_strtolower($user), $brands, true)) return 'marka';
        if ($t === '' || mb_strlen($t) < 4) return 'diger';
        if (preg_match('/(https?:\/\/|takip et|takibe|dm at|kazan|bit\.ly|çekiliş)/u', $t) && !PlateExtractor::plates($text)) return 'spam';

        // Metnin gerçek anlamını AI ile değerlendir (sadece plaka/kelime eşleşmesine göre değil)
        $apiKey = GeminiKeys::first($this->settings);
        if ($apiKey !== '') {
            try {
                $prompt = "Spotters Turkey Instagram hesabına gelen şu " . ($kind === 'mention' ? 'etiketli gönderi açıklamasını' : 'yorumu') . " sınıflandır:\n\"{$text}\"\n\n"
                    . "Kategoriler:\n"
                    . "- bilgi: SADECE gerçekten yeni, değerli bir araç/filo geçmişi, el değiştirme, teknik/tarihi bilgi veya düzeltme içeriyorsa. (Sadece 'Firma Model Plaka Şehir' künyesi veya 'Eline sağlık / Maşallah' gibi normal metinler bilgi DEĞİLDİR, diger'dir.)\n"
                    . "- soru: SADECE takipçi bize doğrudan bir soru soruyorsa. ('Setra S517 HD / ?' gibi bilinmeyen model yılı için konulan '?' soru DEĞİLDİR!)\n"
                    . "- spam: Reklam/spam ise.\n"
                    . "- diger: Normal paylaşım künyesi, övgü, selam, emoji veya genel etiket.\n"
                    . "Sadece tek kelime döndür: bilgi, soru, spam veya diger";
                $client = new \GuzzleHttp\Client(['timeout' => 10]);
                $res = $client->post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={$apiKey}", [
                    'json' => ['contents' => [['parts' => [['text' => $prompt]]]]],
                ]);
                $data = json_decode((string) $res->getBody(), true);
                $ans = mb_strtolower(trim((string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? '')), 'UTF-8');
                if (preg_match('/\b(bilgi|soru|spam|diger)\b/', $ans, $m)) {
                    // Etiketli gönderilerde '?' genellikle bilinmeyen model yılıdır, soru sayma
                    if ($kind === 'mention' && $m[1] === 'soru') return 'diger';
                    return $m[1];
                }
            } catch (\Throwable $e) {
            }
        }

        if ($kind === 'comment' && str_contains($t, '?')) return 'soru';
        return 'diger';
    }

    public function reply(int $id, string $message): bool
    {
        $row = $this->db->table('framio_social_inbox')->where('id', $id)->first();
        if (!$row || $row->kind !== 'comment') return false;
        $acc = $this->graph->account((string) $row->account_key);
        if (!$acc) return false;
        $ok = (bool) $this->graph->post($row->external_id . '/replies', ['message' => $message], $acc['token']);
        if ($ok) {
            $this->db->table('framio_social_inbox')->where('id', $id)->update(['status' => 'replied', 'reply_text' => $message, 'updated_at' => Carbon::now()]);
        }
        return $ok;
    }
}
