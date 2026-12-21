<?php

namespace Framio\SocialShare\Services\Planner;

/**
 * Açıklama / aday sinyallerinden içerik tipini belirler. Performans analizi ve
 * referans kalıp uyumu bu tiplere göre yapılır.
 */
class ContentTypeClassifier
{
    const TYPES = [
        'devir_sonu' => ['son sahne', 'devrin sonu', 'veda', 'emekli', 'filodan ayrıl', 'hurda', 'son görüntü', 'nostalji'],
        'hayat_hikayesi' => ['plakasını alarak', 'el değiştir', 'bünyesine geçti', 'transfer', 'firması oldu', 'filosuna geçti', 'satılarak'],
        'ilk' => ['ilk ', 'türkiye\'de ilk', 'teslim', 'lansman', 'yeni yatırım', 'filosuna katıl'],
        'nadir' => ['nadir', 'tek ', 'özel sipariş', 'sınırlı sayıda', 'egzotik', 'prestige'],
        'haber' => ['haber', 'duyuru', 'açıkladı', 'başladı'],
    ];

    public static function classify(string $text, array $signals = [], int $firms = 0): string
    {
        if ($firms >= 3) return 'hayat_hikayesi';
        if (in_array('last', $signals, true)) return 'devir_sonu';
        $t = mb_strtolower($text, 'UTF-8');
        foreach (self::TYPES as $type => $words) {
            foreach ($words as $w) {
                if (str_contains($t, $w)) return $type;
            }
        }
        if (in_array('first', $signals, true)) return 'ilk';
        if (in_array('rare', $signals, true)) return 'nadir';
        return 'diger';
    }

    public static function label(string $type): string
    {
        return [
            'devir_sonu' => 'Bir devrin sonu',
            'hayat_hikayesi' => 'Bir aracın hayatı',
            'ilk' => 'İlk / teslimat',
            'nadir' => 'Nadir / özel',
            'haber' => 'Haber',
            'diger' => 'Diğer',
        ][$type] ?? $type;
    }
}
