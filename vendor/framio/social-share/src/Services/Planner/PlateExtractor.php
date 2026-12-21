<?php

namespace Framio\SocialShare\Services\Planner;

/**
 * Başlık / metinden Türk plakası, firma ve model ayrıştırır.
 * Forum başlık kalıbı: "Firma & Model" veya "Firma | 34 VT 2955 > Model".
 */
class PlateExtractor
{
    const PLATE_REGEX = '/\b(0[1-9]|[1-7][0-9]|8[01])\s?([A-ZÇĞİÖŞÜ]{1,5})\s?(\d{2,4})\b/u';

    public static function plates(string $text): array
    {
        $text = mb_strtoupper(strip_tags($text), 'UTF-8');
        if (!preg_match_all(self::PLATE_REGEX, $text, $m, PREG_SET_ORDER)) {
            return [];
        }
        $out = [];
        foreach ($m as $hit) {
            $out[] = $hit[1] . ' ' . $hit[2] . ' ' . $hit[3];
        }
        return array_values(array_unique($out));
    }

    public static function normalize(string $plate): string
    {
        return preg_replace('/\s+/', '', mb_strtoupper($plate, 'UTF-8'));
    }

    /** "Varan & Mercedes-Benz Travego 16 SHD" → [Varan, Mercedes-Benz Travego 16 SHD] */
    public static function companyAndModel(string $title): array
    {
        $title = trim(preg_replace('/\s+/', ' ', $title));
        $company = null;
        $model = null;

        if (str_contains($title, '&')) {
            [$company, $model] = array_map('trim', explode('&', $title, 2));
        } elseif (str_contains($title, '|')) {
            $parts = array_map('trim', explode('|', $title));
            $company = $parts[0] ?? null;
            $last = end($parts);
            if (str_contains($last, '>')) {
                $model = trim(substr($last, strrpos($last, '>') + 1));
            }
        }

        return [
            'company' => $company ? mb_substr($company, 0, 120) : null,
            'model' => $model ? mb_substr($model, 0, 120) : null,
        ];
    }
}
