<?php

namespace FoF\Badges;

/** Sitenin hazır rozetleri. Yönetim > Rozetler > "Varsayılan Rozetleri Yükle" bunları kurar (hiç rozet yokken). */
class DefaultBadges
{
    private const CATEGORIES = [
        'fotograf' => 'Fotoğraf',
        'gezi' => 'Gezi',
        'topluluk' => 'Topluluk',
    ];

    /** kategori, ad, açıklama, simge, renk, ölçü, eşik */
    private const BADGES = [
        'ilk-kare' => ['fotograf', 'İlk kare', 'İlk fotoğrafınızı paylaşın', 'camera', '#1c7ed6', 'photo_count', 1],
        '100-fotograf' => ['fotograf', '100 fotoğraf', '100 fotoğraf paylaşın', 'images', '#d9480f', 'photo_count', 100],
        '500-fotograf' => ['fotograf', '500 fotoğraf', '500 fotoğraf paylaşın', 'crown', '#e0a100', 'photo_count', 500],
        'gunun-fotografi' => ['fotograf', 'Günün fotoğrafı', 'Fotoğrafınız Keşfet’te günün fotoğrafı seçilsin', 'medal', '#c92a2a', 'photo_of_day', 1],
        'gece-nobeti' => ['fotograf', 'Gece nöbeti', 'Saat 21.00 ile 05.00 arasında çekilmiş 25 fotoğraf paylaşın', 'moon', '#7048e8', 'night_photos', 25],
        '10-sehir' => ['gezi', '10 şehir', '10 ayrı şehirden fotoğraf paylaşın', 'road', '#2b8a3e', 'city_count', 10],
        '20-sehir' => ['gezi', '20 şehir', '20 ayrı şehirden fotoğraf paylaşın', 'map-location-dot', '#099268', 'city_count', 20],
        'sohbet-ehli' => ['topluluk', 'Sohbet ehli', '250 mesaj yazın', 'comments', '#0c8599', 'post_count', 250],
        'birinci-yil' => ['topluluk', 'Birinci yıl', 'Forumda bir yılınızı doldurun', 'cake-candles', '#c2255c', 'member_days', 365],
        '100-begeni' => ['topluluk', '100 beğeni', 'Mesajlarınız toplam 100 beğeni alsın', 'thumbs-up', '#1971c2', 'likes_received', 100],
    ];

    public static function install(bool $notify = true): void
    {
        $ids = [];
        $order = 0;
        foreach (self::CATEGORIES as $slug => $name) {
            $category = BadgeCategory::build($name, $slug, null);
            $category->order = ++$order;
            $category->save();
            $ids[$slug] = $category->id;
        }

        $order = 0;
        foreach (self::BADGES as $slug => [$category, $name, $description, $icon, $color, $metric, $value]) {
            $badge = Badge::build($name, $slug, $description, $ids[$category]);
            $badge->icon = 'fas fa-'.$icon;
            $badge->icon_color = '#ffffff';
            $badge->background_color = $color;
            $badge->order = ++$order;
            $badge->trigger_config = ['logic' => 'AND', 'conditions' => [['metric' => $metric, 'operator' => '>=', 'value' => $value]]];
            $badge->actions = ['send_notification' => $notify];
            $badge->save();
        }
    }
}
