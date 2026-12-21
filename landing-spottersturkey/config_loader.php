<?php

function st_default_config(): array
{
    return [
        'site_title' => 'Spotters Turkey — Karayolu Ağır Vasıta Fotoğrafçılığı, Portfolyo ve Forum',
        'site_description' => 'Spotters Turkey; otobüs, çekici, TIR ve ağır vasıta fotoğrafçılığı, yüksek kaliteli görsel arşivi ve meraklılarını bir araya getiren bağımsız topluluk platformudur.',
        'brand_name' => 'Spotters Turkey',
        'adsense_pub_id' => 'ca-pub-8204341863643665',
        'firebase_bucket' => '',
        'firebase_folder' => 'landing',
        'font_family' => 'Cairo',
        'primary_color' => '#b91c1c',
        'bg_color' => '#0f0708',
        'logo_url' => '',
        'favicon_url' => '',
        'hero_bg_url' => '',
        'hero_pill' => "Türkiye'nin Karayolu Ağır Vasıta Topluluğu",
        'hero_title' => 'Karayolu Ağır Vasıta Fotoğrafçılığı, Portfolyo ve Arşiv Merkezi',
        'hero_desc' => 'Spotters Turkey; otobüs, çekici, TIR ve ticari araç tutkunları için yüksek kaliteli fotoğraf arşivi, teknik bilgiler, firma/filo kayıtları ve aktif forum tartışmalarını tek çatı altında buluşturur.',
        'hero_cta1_label' => 'Forumu Keşfet',
        'hero_cta1_url' => 'https://forum.spottersturkey.com',
        'hero_cta2_label' => 'Fotoğraf Portfolyosu',
        'hero_cta2_url' => 'https://portfolyo.spottersturkey.com',
        'platforms' => [
            [
                'tag' => 'Topluluk & Arşiv',
                'title' => 'Spotters Turkey Forum',
                'desc' => 'Güncel otobüs, çekici, TIR ve kamyon fotoğrafları, filo yenilikleri, şehirlerarası ulaşım haberleri ve teknik incelemelerin paylaşıldığı ana topluluk platformumuz.',
                'url' => 'https://forum.spottersturkey.com',
                'link_text' => 'forum.spottersturkey.com →',
            ],
            [
                'tag' => 'Seçki & Vitrin',
                'title' => 'Spotters Turkey Portfolyo',
                'desc' => 'Editoryal olarak seçilmiş en özel kareler, yüksek kaliteli ağır vasıta çekimleri, araç trivia bilgileri ve tematik fotoğraf koleksiyonlarının sergilendiği vitrin sayfamız.',
                'url' => 'https://portfolyo.spottersturkey.com',
                'link_text' => 'portfolyo.spottersturkey.com →',
            ],
        ],
        'about_title' => 'Spotters Turkey Hakkında',
        'about_p1' => "Spotters Turkey, Türkiye'deki karayolu ulaşımı ve ağır vasıta kültürünü belgelemek amacıyla kurulmuş bağımsız bir fotoğrafçılık ve arşiv topluluğudur. Amacımız; otobüs, çekici, kamyon ve özel amaçlı ticari araçların görsel hafızasını düzenli, aranabilir ve kalıcı bir dijital arşive dönüştürmektir.",
        'about_p2' => 'Platformlarımızda paylaşılan tüm içerikler topluluk kurallarına ve telif haklarına saygı çerçevesinde yönetilir. Fotoğrafçılar, ulaşım sektörü çalışanları ve meraklılar için bilgi odaklı bir buluşma noktası sunuyoruz.',
        'contact_email' => 'spottersturkey@gmail.com',
        'socials' => [
            ['label' => 'Instagram', 'url' => 'https://www.instagram.com/spottersturkey'],
            ['label' => 'YouTube', 'url' => 'https://www.youtube.com/@spottersturkey'],
            ['label' => 'Facebook', 'url' => 'https://www.facebook.com/spottersturkey'],
            ['label' => 'Flickr', 'url' => 'https://www.flickr.com/photos/spottersturkey'],
            ['label' => 'TikTok', 'url' => 'https://www.tiktok.com/@spottersturkey'],
            ['label' => 'Threads', 'url' => 'https://www.threads.net/@spottersturkey'],
            ['label' => 'LinkedIn', 'url' => 'https://www.linkedin.com/company/spottersturkey'],
        ],
        'footer_links' => [
            ['label' => 'Gizlilik Politikası', 'url' => 'https://forum.spottersturkey.com/p/1-gizlilik-politikasi'],
            ['label' => 'Kullanım Koşulları', 'url' => 'https://forum.spottersturkey.com/p/2-kullanim-kosullari'],
            ['label' => 'Hakkımızda', 'url' => 'https://forum.spottersturkey.com/p/3-hakkimizda'],
            ['label' => 'İletişim', 'url' => 'https://forum.spottersturkey.com/p/4-iletisim'],
        ],
        'footer_copy' => '© 2026 Spotters Turkey. Tüm hakları saklıdır.',
    ];
}

function st_config_path(): string
{
    return __DIR__ . '/data/config.json';
}

function st_load_config(): array
{
    $defaults = st_default_config();
    $path = st_config_path();
    if (!is_file($path)) {
        return $defaults;
    }
    $decoded = json_decode((string) file_get_contents($path), true);
    if (!is_array($decoded)) {
        return $defaults;
    }
    return array_merge($defaults, $decoded);
}

function st_save_config(array $cfg): bool
{
    $dir = __DIR__ . '/data';
    if (!is_dir($dir)) {
        @mkdir($dir, 0755, true);
    }
    return file_put_contents(
        st_config_path(),
        json_encode($cfg, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
    ) !== false;
}

function st_e(string $val): string
{
    return htmlspecialchars($val, ENT_QUOTES, 'UTF-8');
}
