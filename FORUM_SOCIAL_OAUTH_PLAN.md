# Forum Çoklu Kullanıcı Sosyal Medya OAuth & Paylaşım Mimarisi (`framio-social-share`)

Bu doküman, `portfolyo.spottersturkey.com` üzerinde başarıyla kurulan **resmi Meta (Facebook & Instagram) + Threads OAuth** ve **gruplanmış hesap yönetimi** mantığının, `forum.spottersturkey.com` (Flarum) üzerinde **tüm üyelere açık ve kullanıcı bazlı izole** şekilde uygulanması için teknik tasarım planıdır.

---

## 1. Temel Hedef & Yetkilendirme Kuralı

- Her forum üyesi, kendi **Facebook Sayfalarını**, bunlara bağlı **Instagram (İşletme / İçerik Üretici)** hesaplarını ve **Threads** hesaplarını tek tıkla (popup penceresi ile) foruma bağlayabilir.
- **Kesin İzolasyon (`user_id`):** Her üye yalnızca **kendi eklediği** hesapları görür, sıralar, varsayılan yapar, siler ve paylaşım ekranında seçer. Backend tarafında tüm okuma/silme/paylaşım uçlarında `account.user_id === $actor->id` doğrulaması zorunludur (IDOR koruması).
- **Meta App Modu Notu:**
  - *Geliştirme (In Development)* modunda yalnızca Meta App Roles → Tester olarak eklenen üyeler bağlanabilir.
  - **Tüm forum üyelerinin** davet olmadan bağlanabilmesi için uygulamanın Meta App Review'dan geçip **Live (Canlı)** moda alınması gerekir (yalnızca şu 6+2 izinle başvurulur: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`, `business_management`, `threads_basic`, `threads_content_publish`).

---

## 2. Veritabanı Şeması (`framio_user_social_accounts`)

Mevcut admin/marka hesaplarına ek olarak (veya onunla birleşik) üye bazlı tablo:

| Sütun | Tip | Açıklama |
|---|---|---|
| `id` | `BIGINT UNSIGNED PK` | Kayıt ID |
| `user_id` | `INT UNSIGNED INDEX` | Flarum `users.id` (hesabın sahibi) |
| `platform` | `ENUM('facebook','instagram','threads')` | Platform türü |
| `account_id` | `VARCHAR(128)` | Facebook Page ID / IG Business ID / Threads User ID |
| `page_id` | `VARCHAR(128) NULL` | Bağlı Facebook Page ID (FB & IG gruplaması için) |
| `ig_user_id` | `VARCHAR(128) NULL` | Instagram Business Account ID |
| `account_name` | `VARCHAR(255)` | Sayfa adı veya `@kullaniciadi` |
| `profile_picture_url` | `TEXT NULL` | Profil fotoğrafı URL |
| `access_token` | `TEXT` | Şifrelenmiş (`encrypt`) kalıcı Page Token veya Threads Token |
| `token_expires_at` | `TIMESTAMP NULL` | FB/IG Page Token için `NULL` (Sınırsız/Kalıcı), Threads için +60 gün |
| `is_default` | `TINYINT(1) DEFAULT 0` | Gönderi paylaşırken otomatik seçili gelsin mi? |
| `sort_order` | `INT DEFAULT 0` | Kullanıcının özel kart sıralaması |
| `created_at` / `updated_at` | `TIMESTAMP` | Zaman damgaları |

- **Unique Index:** `(user_id, platform, account_id)` — aynı kullanıcı aynı hesabı tekrar bağlarsa yeni satır açmaz, token ve profil bilgisini günceller.

---

## 3. Resmi OAuth Akışları (Popup + `postMessage`)

### A) Facebook & Instagram (`Meta ile Bağlan`)
1. **Frontend:** `window.open(...)` ile `620×740` ortalanmış popup açar:
   ```
   https://www.facebook.com/v21.0/dialog/oauth
     ?client_id={META_APP_ID}
     &redirect_uri=https://forum.spottersturkey.com/api/framio-social/oauth/meta-callback
     &scope=pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish,business_management
     &config_id={META_CONFIG_ID}
     &state={CSRF_SIGNED_STATE}
     &response_type=code
     &override_default_response_type=true
     &auth_type=rerequest
     &display=popup
   ```
2. **Backend (`GET /api/framio-social/oauth/meta-callback`):**
   - `state` doğrulaması yapar (oturumdaki `$actor->id` ile eşleştirir).
   - `code` → short-lived token → `grant_type=fb_exchange_token` ile 60 günlük Long-Lived User Token alır.
   - `GET /v21.0/me/accounts?fields=id,name,access_token,picture,instagram_business_account{id,username,profile_picture_url}` çağrısı yapar.
   - **Önemli:** Long-Lived User Token ile alınan **Page Access Token'lar süresizdir (`Expires: Never`)**.
   - Her sayfa için `facebook` kaydını ve bağlıysa `instagram` kaydını aynı `page_id` ile `framio_user_social_accounts` tablosuna (`user_id = $actor->id`) kaydeder.
   - Popup'a küçük bir HTML sayfası döndürür: `window.opener.postMessage({ type: 'FRAMIO_SOCIAL_OAUTH_DONE', ok: true }, origin); window.close();`.

### B) Threads (`Threads ile Bağlan`)
1. **Frontend:** `window.open(...)` ile `620×740` popup açar:
   ```
   https://www.threads.com/oauth/authorize
     ?client_id={THREADS_APP_ID}
     &redirect_uri=https://forum.spottersturkey.com/api/framio-social/oauth/threads-callback
     &scope=threads_basic,threads_content_publish
     &response_type=code
     &state={CSRF_SIGNED_STATE}
   ```
   *(Not: `threads.net` yönlendirmede `client_id`'yi düşürebildiği için doğrudan `www.threads.com` kullanılmalıdır.)*
2. **Backend (`GET /api/framio-social/oauth/threads-callback`):**
   - `POST https://graph.threads.net/oauth/access_token` → short-lived token.
   - `GET https://graph.threads.net/access_token?grant_type=th_exchange_token&...` → 60 günlük Long-Lived Threads Token.
   - `GET https://graph.threads.net/v1.0/me?fields=id,username,name,threads_profile_picture_url` → profil bilgisi.
   - `framio_user_social_accounts` tablosuna kaydedip `postMessage` ile popup'ı kapatır.
3. **Otomatik Yenileme Cron'u (Sınırsız Threads Token):**
   - Flarum Scheduler (günlük cron) süresi **15 günden az kalan** Threads token'larını `GET https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=...` ile otomatik 60 gün daha uzatır.

---

## 4. Paylaşım Akışı (Forum Gönderisinden Tek Tıkla)

- **Endpoint:** `POST /api/framio-social/user/publish`
- **Girdi:** `post_id`, `account_ids[]`, `caption` (ortak), `platform_captions` (`{ facebook, instagram, threads }`), `image_urls[]`, `collaborators[]` (maks. 3 Instagram kullanıcı adı), `user_tags[]`, `location_id`
- **Güvenlik:** Yalnızca `WHERE id IN (account_ids) AND user_id = $actor->id` kayıtları çekilir.
- **Platforma Özel Metin:** Her platform için özel metin girilmişse onu kullanır; boşsa ortak `caption` değerini kullanır.
- **Platform Yayımlama:**
  - **Facebook:** Tekli görsel `/{pageId}/photos` (`place: location_id`); çoklu görsel `published=false` ile yükleyip `/{pageId}/feed` (`attached_media`, `place: location_id`). **Hikaye (Story):** `/{pageId}/photos` (`published: false`) → `/{pageId}/photo_stories`.
  - **Instagram:**
    - Tekli `/{igUserId}/media` (`collaborators`, `user_tags`, `location_id`) → `/{igUserId}/media_publish`.
    - Çoklu `CAROUSEL` konteyneri (ilk karede `user_tags`, ana carousel konteynerinde `collaborators` ve `location_id`).
    - **Hikaye (Story):** `/{igUserId}/media` (`media_type: "STORIES"`, 1080×1920 9:16 görsel) → `/{igUserId}/media_publish`.
  - **Threads:** `https://graph.threads.net/v1.0/{accountId}/threads` (`IMAGE` veya `CAROUSEL`) → 2.5 sn bekleme → `/threads_publish` *(Hikaye desteklemez)*.

---

## 5. Kullanıcı Arayüzü (UI / UX)

- **Konum:** Kullanıcının Profil Ayarları → **Sosyal Medya Hesaplarım** sekmesi (veya gönderi paylaş modalı içinden hızlı bağlantı).
- **Üst Bar:** `Meta ile Bağlan (FB & IG)` + `Threads ile Bağlan` butonları.
- **Gönderi Görseli Kaynakları (3 Kaynak):**
  - **Siteden/Forumdan Mesaj Seç:** Mevcut gönderilerden görsel seçme (maks. 20 kare — mesaj bazlı açılır seçim ve sıralama).
  - **Forum'dan Görsel Ekle:** `forum.spottersturkey.com` gönderilerinden plaka/başlıkla arayıp doğrudan görsel ekleme.
  - **Bilgisayardan Yükle + İmza (Watermark):** Yerel bilgisayardan fotoğraf seçildiğinde sitenin kayıtlı imza/watermark seçenekleri açılır; seçilen imza görsele uygulanıp paylaşım listesine eklenir.
- **Gönderi Metni & Paylaşım Seçenekleri:**
  - Gönderi seçildiğinde mevcut açıklama/TRIVIA metni otomatik olarak metin kutusuna dolar (kullanıcı isterse düzenler).
  - **AI ile Metin Öner:** Sitenin geçmiş paylaşım dilini referans alarak **Gemini + Google Search Grounding** (veya diğer aktif AI sağlayıcıları) ile **Ortak / Facebook / Instagram / Threads** için ayrı ayrı, robotik ekler olmadan doğal Türkçe metinler üretir.
  - Sekmeli metin editörü: **Ortak Metin / Facebook / Instagram / Threads** (özel metin girilen sekmelerde yeşil nokta göstergesi).
  - **Instagram Collab (Ortak Paylaşım)** (`collaborators`), **Kullanıcı Etiketleme** (`user_tags`) ve **Konum Arama** (`location_id / place`) alanları:
    - Konum alanına şehir/mekan adı yazıldığında Meta `pages/search` + doğrulanmış Türkiye illeri/ulaşım merkezleri sözlüğü üzerinden otomatik sayısal Meta Konum ID'sine çevrilir.
    - Collab ve Etiketleme alanları bağlı hesaplar + son kullanılanlar + canlı Instagram `business_discovery` doğrulaması ile profil fotoğraflı otomatik tamamlama ve etiket (chip) seçimi sunar.
- **Gruplanmış Marka Kartları (Hem Hesaplar Hem Paylaşım Seçici):**
  - Aynı `page_id`'ye sahip Facebook + Instagram hesapları (ve aynı kullanıcı adına sahip Threads hesabı) **tek bir açılır-kapanır kartta** gruplanır.
  - Kart başlığında **olimpiyat halkası mantığında** iç içe geçen profil avatarları, işletme adı, bağlı platform ikonları, **↑ / ↓** sıralama butonları, **Tüm Grubu Seç** kutusu ve dönen açılır ok (`▾`) bulunur.
  - Üstte **Tümünü Seç / Seçimi Temizle** butonu ile tüm gruplar tek tıkla seçilebilir; grup açıldığında tekil hesaplar (sadece FB veya sadece IG) bağımsız seçilebilir.
  - Karta tıklandığında alt hesaplar **soldan girintili + ince hiyerarşi çizgisiyle** açılır; her hesapta *Sınırsız (Kalıcı) Token* / *Otomatik Yenilenen Token* etiketi, *Varsayılan (★)* ve *Sil* butonları yer alır.
  - **Animasyonlar:** Kart sıralaması ve açılma/kapanma akıcı geçiş animasyonlarıyla çalışır.
- **9:16 Hikaye (Story) Tasarım Stüdyosu (Canva / Photoshop Mantığı):**
  - **60 FPS Canlı DOM/CSS Önizleme:** Her sürüklemede Canvas yeniden çizilmez; yalnızca indirirken veya paylaşırken `1080×1920` yüksek çözünürlüklü JPEG üretilir.
  - **Seçim Çerçevesi & Tutamaçlar:** Tıklanan katmanda mavi seçim çerçevesi, köşeden **büyütme/küçültme (resize)** tutamacı, üstten **döndürme (rotate, `0°` mıknatıs)** tutamacı ve merkezde **manyetik hizalama çizgileri** (`%50` dikey/yatay) bulunur.
  - **Katman Kontrolü:** Fotoğraf, Site Logosu, Başlık, Künye ve sınırsız **Serbest Yazı** katmanları; fotoğraf dışındaki tüm katmanlar için aç/kapa anahtarı ve **Google Fonts** (`Inter` varsayılan) desteği.
