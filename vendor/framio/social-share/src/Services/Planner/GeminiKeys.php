<?php

namespace Framio\SocialShare\Services\Planner;

use Flarum\Settings\SettingsRepositoryInterface;

/**
 * social-share ve upload-exif ayarlarından tüm geçerli Gemini API anahtarlarını
 * (virgül/satır ayrılmış havuz dahil) temiz bir dizi olarak çözer.
 */
class GeminiKeys
{
    public static function all(SettingsRepositoryInterface $settings): array
    {
        $keys = [];
        $raw = (string) $settings->get('framio-social-share.gemini_api_key', '');
        foreach (preg_split('/[\r\n,]+/', $raw) ?: [] as $k) {
            $k = trim($k);
            if ($k !== '' && !in_array($k, $keys, true)) {
                $keys[] = $k;
            }
        }

        $exifProviders = json_decode((string) $settings->get('framio-upload-exif.ai_providers', '[]'), true);
        if (is_array($exifProviders)) {
            foreach ($exifProviders as $ep) {
                if (($ep['provider'] ?? '') === 'gemini' && ($ep['enabled'] ?? true) && !empty($ep['key'])) {
                    $ek = trim((string) $ep['key']);
                    if ($ek !== '' && !in_array($ek, $keys, true)) {
                        $keys[] = $ek;
                    }
                }
            }
        }

        foreach (['framio-upload-exif.ai_api_key', 'framio-social-share.ai_api_key'] as $sKey) {
            $v = trim((string) $settings->get($sKey, ''));
            if ($v !== '' && !in_array($v, $keys, true)) {
                $keys[] = $v;
            }
        }

        return $keys;
    }

    public static function first(SettingsRepositoryInterface $settings): string
    {
        return self::all($settings)[0] ?? '';
    }
}
