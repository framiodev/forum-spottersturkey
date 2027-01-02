<?php

namespace Framio\CustomHomepage\Support;

use Flarum\Settings\SettingsRepositoryInterface;

/** Panelden seçilen düzenler; "Kendiliğinden" bırakılırsa görünüme göre: Spotters yan künye ve pano, Arşiv alt künye ve kartlar */
class Layout
{
    public static function post(SettingsRepositoryInterface $settings): string
    {
        return self::pick($settings, 'post_layout', 'yan', 'alt');
    }

    public static function cards(SettingsRepositoryInterface $settings): string
    {
        return self::pick($settings, 'home_cards', 'pano', 'kart');
    }

    /** Fotoğraf penceresi: tam ekran ya da yan panelli */
    public static function viewer(SettingsRepositoryInterface $settings): string
    {
        return self::pick($settings, 'viewer_style', 'tam', 'panel');
    }

    private static function pick(SettingsRepositoryInterface $settings, string $key, string $spotters, string $archive): string
    {
        $value = (string) $settings->get('framio-custom-homepage.' . $key);
        if ($value === $spotters || $value === $archive) return $value;

        return $settings->get('framio-custom-homepage.site_skin') === 'arsiv' ? $archive : $spotters;
    }
}
