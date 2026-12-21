<?php

namespace Framio\Ads\Command;

use Flarum\Console\AbstractCommand;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\Content\Pages\Page;

class SeedLegalPagesCommand extends AbstractCommand
{
    public function __construct(
        protected SettingsRepositoryInterface $settings
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this
            ->setName('framio-ads:seed-legal-pages')
            ->setDescription('AdSense uyumlu yasal sayfaları (Gizlilik, Koşullar, Hakkımızda, İletişim) framio/content pages tablosuna ekler ve footer linklerini bağlar.');
    }

    protected function fire(): int
    {
        if (!class_exists(Page::class)) {
            $this->error('Framio\\Content\\Pages\\Page sınıfı bulunamadı. framio/content eklentisinin kurulu olduğundan emin olun.');
            return self::FAILURE;
        }

        $forumTitle = trim((string) $this->settings->get('forum_title', 'Forum'));
        $host = parse_url((string) $this->settings->get('url', ''), PHP_URL_HOST) ?: 'example.com';
        $contactEmail = 'iletisim@' . preg_replace('/^forum\./', '', $host);

        $definitions = [
            [
                'slug' => 'gizlilik-politikasi',
                'title' => 'Gizlilik Politikası ve Çerez Bildirimi',
                'content' => <<<MD
# Gizlilik Politikası

**{$forumTitle}** olarak ziyaretçilerimizin ve üyelerimizin kişisel verilerinin gizliliğine önem veriyoruz. Bu sayfa, sitemizi ziyaret ettiğinizde hangi bilgilerin toplandığını ve nasıl kullanıldığını açıklar.

## 1. Toplanan Bilgiler
- Üyelik sırasında sağlanan kullanıcı adı ve e-posta adresi.
- Forum içi paylaşımlar, yorumlar ve teknik erişim kayıtları (IP adresi, tarayıcı bilgisi).

## 2. Çerezler (Cookies) ve Google AdSense
Sitemizde kullanıcı deneyimini iyileştirmek ve reklam göstermek amacıyla çerezler kullanılmaktadır:
- **Google AdSense:** Üçüncü taraf tedarikçi olarak Google, sitemizde reklam yayınlamak için çerezleri (DoubleClick çerezi dahil) kullanır. Kullanıcılar, [Google Reklam Ayarları](https://adssettings.google.com/) sayfasından kişiselleştirilmiş reklamları devre dışı bırakabilirler.
- **Google Analytics:** Ziyaretçi trafiğini anonim olarak analiz etmek için kullanılır.

## 3. KVKK ve Veri Talepleri
6698 sayılı KVKK kapsamında verilerinizle ilgili bilgi alma, düzeltme veya silme talepleriniz için **{$contactEmail}** adresinden bizimle iletişime geçebilirsiniz.
MD,
            ],
            [
                'slug' => 'kullanim-kosullari',
                'title' => 'Kullanım Koşulları ve Telif Politikası',
                'content' => <<<MD
# Kullanım Koşulları

**{$forumTitle}** platformunu kullanarak aşağıdaki koşulları kabul etmiş sayılırsınız.

## 1. Topluluk Kuralları
- Saygılı, yapıcı ve yasalara uygun içerikler paylaşılmalıdır.
- Spam, hakaret, yanıltıcı içerik veya izinsiz reklam paylaşımı yasaktır.

## 2. Kullanıcı İçerikleri ve Telif Hakkı (DMCA)
- Forumda paylaşılan fotoğraf, metin ve belgelerin hukuki sorumluluğu paylaşımı yapan üyeye aittir.
- Size ait bir fotoğrafın veya içeriğin izinsiz paylaşıldığını düşünüyorsanız, ilgili konu bağlantısıyla birlikte **{$contactEmail}** adresine bildirimde bulunabilirsiniz. İnceleme sonrası içerik en kısa sürede kaldırılır.

## 3. Değişiklik Hakkı
Yönetim, kullanım koşullarını önceden bildirmeksizin güncelleme hakkını saklı tutar.
MD,
            ],
            [
                'slug' => 'hakkimizda',
                'title' => 'Hakkımızda',
                'content' => <<<MD
# Hakkımızda

**{$forumTitle}**, ulaşım, havacılık/kara yolu gözlemciliği (spotting) ve fotoğraf arşivciliği meraklılarını bir araya getiren bağımsız bir topluluk platformudur.

## Amacımız
- Özgün fotoğraf ve bilgi arşivini gelecek nesillere düzenli şekilde aktarmak,
- Meraklılar arasında saygılı ve bilgi odaklı bir paylaşım ortamı sunmak.

Görüş, öneri ve iş birliği talepleriniz için **İletişim** sayfamızdan bize ulaşabilirsiniz.
MD,
            ],
            [
                'slug' => 'iletisim',
                'title' => 'İletişim',
                'content' => <<<MD
# İletişim

**{$forumTitle}** yönetimiyle aşağıdaki kanallardan iletişime geçebilirsiniz:

- **Genel & Destek E-postası:** {$contactEmail}
- **Telif / İçerik Kaldırma Talepleri:** İlgili konu bağlantısını belirterek yukarıdaki e-posta adresine yazabilirsiniz.
- **Reklam & Sponsorluk:** Topluluğumuzla iş birliği yapmak için e-posta üzerinden ulaşabilirsiniz.

*(Bu metni dilediğiniz zaman Admin Panel → Sayfalar ekranından güncelleyebilirsiniz.)*
MD,
            ],
        ];

        $footerLinks = [];

        foreach ($definitions as $def) {
            $page = Page::where('slug', $def['slug'])->first();

            if (!$page) {
                $page = new Page();
                $page->title = $def['title'];
                $page->slug = $def['slug'];
                $page->content = $def['content'];
                $page->is_hidden = false;
                $page->is_restricted = false;
                $page->is_html = false;
                $page->save();
                $this->info("Oluşturuldu: {$def['title']} (/p/{$page->id}-{$page->slug})");
            } else {
                $this->info("Zaten mevcut: {$page->title} (/p/{$page->id}-{$page->slug})");
            }

            $footerLinks[] = [
                'label' => $def['slug'] === 'gizlilik-politikasi'
                    ? 'Gizlilik Politikası'
                    : ($def['slug'] === 'kullanim-kosullari' ? 'Kullanım Koşulları' : $def['title']),
                'url' => "/p/{$page->id}-{$page->slug}",
            ];
        }

        $this->settings->set('framio-ads.footer_enabled', '1');
        $this->settings->set('framio-ads.footer_links_json', json_encode($footerLinks, JSON_UNESCAPED_UNICODE));
        if (!$this->settings->get('framio-ads.footer_copyright')) {
            $this->settings->set('framio-ads.footer_copyright', '© ' . date('Y') . ' ' . $forumTitle . '. Tüm hakları saklıdır.');
        }

        $this->info('Footer linkleri otomatik olarak güncellendi.');

        return self::SUCCESS;
    }
}
