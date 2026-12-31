<?php

use Framio\UploadExif\Helpers\NameList;
use Illuminate\Database\Schema\Builder;

/** Çekim yerlerine terminal, dinlenme tesisi, bayi, fabrika, TIR parkı, liman ve sınır kapıları eklenir */
return [
    'up' => function (Builder $schema) {
        if (!$schema->hasTable(NameList::TABLE)) {
            return;
        }
        $db = $schema->getConnection();
        // İlk listedeki noktalar yeni türleri ve yazımlarıyla ("Antalya Otogarı") yeniden yüklenir; elle değiştirilenlere dokunulmaz
        $db->table(NameList::TABLE)->where('type', 'place')->where('kind', 'nokta')->where('hidden', false)->whereNull('note')->whereIn('name', [
            'AŞTİ - Ankara',
            'Esenler Otogarı - İstanbul',
            'Alibeyköy Cep Otogarı - İstanbul',
            'Harem Otogarı - İstanbul',
            'Dudullu Otogarı - İstanbul',
            'İzmir Otogarı (İZOTAŞ) - İzmir',
            'Bursa Terminali - Bursa',
            'Antalya Otogarı - Antalya',
            'Konya Otogarı - Konya',
            'Adana Otogarı - Adana',
            'Eskişehir Otogarı - Eskişehir',
            'Afyonkarahisar Otogarı - Afyonkarahisar',
            'Kayseri Otogarı - Kayseri',
            'Samsun Otogarı - Samsun',
            'Trabzon Otogarı - Trabzon',
            'Gaziantep Otogarı - Gaziantep',
            'İstanbul Havalimanı - İstanbul',
            'Sabiha Gökçen Havalimanı - İstanbul',
            'Esenboğa Havalimanı - Ankara',
            'Adnan Menderes Havalimanı - İzmir',
            'Antalya Havalimanı - Antalya',
            'İstanbul Fuar Merkezi - İstanbul',
            '15 Temmuz Şehitler Köprüsü - İstanbul',
            'Fatih Sultan Mehmet Köprüsü - İstanbul',
            'Yavuz Sultan Selim Köprüsü - İstanbul',
            'Osmangazi Köprüsü - Kocaeli',
            '1915 Çanakkale Köprüsü - Çanakkale',
            'Bolu Dağı Tüneli - Bolu',
        ])->delete();
        NameList::seed($db, 'place');
    },
    'down' => function (Builder $schema) {
    },
];
