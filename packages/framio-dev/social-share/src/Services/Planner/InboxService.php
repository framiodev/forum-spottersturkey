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

        // Hesap adı + metnin gerçek anlamını AI ile değerlendir (Spotters Turkey'e özel)
        $apiKey = GeminiKeys::first($this->settings);
        if ($apiKey !== '') {
            try {
                $prompt = "Spotters Turkey (Türkiye otobüs, tır, kamyon ve ağır vasıta fotoğrafçılık/arşiv platformu) Instagram hesabına gelen şu etkileşimi HESAP ADINA (@{$user}) ve METNE birlikte bakarak sınıflandır:\n"
                    . "Tür: " . ($kind === 'mention' ? 'Etiketli Gönderi (Mention)' : 'Yorum') . "\n"
                    . "Hesap: @{$user}\n"
                    . "Metin: \"{$text}\"\n\n"
                    . "Kategoriler (sadece tek kelime döndür):\n"
                    . "- marka: Hesap bir otobüs/turizm/lojistik firması, üretici, bayi, filo sahibi veya kaptan/şoför hesabıysa ya da iş birliği/çekim teklifi içeriyorsa.\n"
                    . "- bilgi: Metin gerçekten yeni, değerli bir araç/filo geçmişi, el değiştirme, plaka düzeltmesi veya hat/tarih bilgisi veriyorsa. (Sadece normal fotoğraf künyesi veya övgü bilgi DEĞİLDİR.)\n"
                    . "- soru: Takipçi bizden doğrudan cevap veya çekim/içerik isteği bekleyen gerçek bir soru soruyorsa. (Retorik sorular veya 'Setra / ?' gibi bilinmeyen model yılı işaretleri soru DEĞİLDİR.)\n"
                    . "- spam: Reklam, bot veya alakasız bağlantı.\n"
                    . "- diger: Diğer spotter hesaplarının etiketleri, takipçi övgüleri, selamlar, emojiler.\n"
                    . "Sadece tek kelime döndür: marka, bilgi, soru, spam veya diger";
                $client = new \Framio\SocialShare\Services\SafeClient(['timeout' => 10]);
                $res = $client->post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={$apiKey}", [
                    'json' => ['contents' => [['parts' => [['text' => $prompt]]]]],
                ]);
                $data = json_decode((string) $res->getBody(), true);
                $ans = mb_strtolower(trim((string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? '')), 'UTF-8');
                if (preg_match('/\b(marka|bilgi|soru|spam|diger)\b/', $ans, $m)) {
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
