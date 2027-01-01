<?php

namespace Framio\UploadExif\Helpers;

class LocationGeocoder
{
    /**
     * Türkiye'nin 81 ili ve başlıca ulaşım merkezleri için yerleşik koordinat tablosu.
     * Hızlı, rate-limit'siz ve geriye dönük toplu taramada anında sonuç verir.
     */
    private static array $builtInPlaces = [
        // 81 İl
        'adana' => [37.0000, 35.3213],
        'adiyaman' => [37.7648, 38.2786],
        'afyon' => [38.7507, 30.5567],
        'afyonkarahisar' => [38.7507, 30.5567],
        'agri' => [39.7191, 43.0503],
        'aksaray' => [38.3687, 34.0370],
        'amasya' => [40.6499, 35.8353],
        'ankara' => [39.9334, 32.8597],
        'antalya' => [36.8969, 30.7133],
        'ardahan' => [41.1105, 42.7022],
        'artvin' => [41.1828, 41.8183],
        'aydin' => [37.8560, 27.8416],
        'balikesir' => [39.6484, 27.8826],
        'bartin' => [41.6344, 32.3375],
        'batman' => [37.8812, 41.1351],
        'bayburt' => [40.2552, 40.2249],
        'bilecik' => [40.1451, 29.9799],
        'bingol' => [38.8855, 40.4966],
        'bitlis' => [38.4006, 42.1095],
        'bolu' => [40.7392, 31.6089],
        'burdur' => [37.7203, 30.2908],
        'bursa' => [40.1885, 29.0610],
        'canakkale' => [40.1553, 26.4142],
        'cankiri' => [40.6013, 33.6134],
        'corum' => [40.5506, 34.9556],
        'denizli' => [37.7765, 29.0864],
        'diyarbakir' => [37.9144, 40.2306],
        'duzce' => [40.8438, 31.1565],
        'edirne' => [41.6818, 26.5623],
        'elazig' => [38.6810, 39.2264],
        'erzincan' => [39.7500, 39.5000],
        'erzurum' => [39.9000, 41.2700],
        'eskisehir' => [39.7767, 30.5206],
        'gaziantep' => [37.0662, 37.3833],
        'giresun' => [40.9128, 38.3895],
        'gumushane' => [40.4603, 39.4814],
        'hakkari' => [37.5833, 43.7333],
        'hatay' => [36.2023, 36.1613],
        'antakya' => [36.2023, 36.1613],
        'iskenderun' => [36.5872, 36.1735],
        'igdir' => [39.9167, 44.0333],
        'isparta' => [37.7648, 30.5566],
        'istanbul' => [41.0082, 28.9784],
        'izmir' => [38.4237, 27.1428],
        'kahramanmaras' => [37.5858, 36.9371],
        'maras' => [37.5858, 36.9371],
        'karabuk' => [41.2061, 32.6204],
        'karaman' => [37.1759, 33.2287],
        'kars' => [40.6167, 43.1000],
        'kastamonu' => [41.3887, 33.7827],
        'kayseri' => [38.7312, 35.4787],
        'kilis' => [36.7184, 37.1212],
        'kirikkale' => [39.8468, 33.5153],
        'kirklareli' => [41.7333, 27.2167],
        'kirsehir' => [39.1425, 34.1709],
        'kocaeli' => [40.7654, 29.9408],
        'izmit' => [40.7654, 29.9408],
        'gebze' => [40.8027, 29.4307],
        'konya' => [37.8746, 32.4932],
        'kutahya' => [39.4167, 29.9833],
        'malatya' => [38.3552, 38.3095],
        'manisa' => [38.6191, 27.4289],
        'mardin' => [37.3212, 40.7245],
        'mersin' => [36.8121, 34.6415],
        'icel' => [36.8121, 34.6415],
        'mugla' => [37.2153, 28.3636],
        'bodrum' => [37.0344, 27.4305],
        'marmaris' => [36.8550, 28.2742],
        'fethiye' => [36.6515, 29.1231],
        'mus' => [38.7432, 41.5064],
        'nevsehir' => [38.6244, 34.7239],
        'nigde' => [37.9667, 34.6833],
        'ordu' => [40.9839, 37.8764],
        'osmaniye' => [37.0742, 36.2478],
        'rize' => [41.0201, 40.5234],
        'sakarya' => [40.7569, 30.3781],
        'adapazari' => [40.7569, 30.3781],
        'samsun' => [41.2867, 36.3300],
        'sanliurfa' => [37.1591, 38.7969],
        'urfa' => [37.1591, 38.7969],
        'siirt' => [37.9333, 41.9500],
        'sinop' => [42.0231, 35.1531],
        'sirnak' => [37.5164, 42.4611],
        'sivas' => [39.7477, 37.0179],
        'tekirdag' => [40.9833, 27.5167],
        'corlu' => [41.1592, 27.8000],
        'tokat' => [40.3167, 36.5500],
        'trabzon' => [41.0015, 39.7178],
        'tunceli' => [39.1079, 39.5401],
        'usak' => [38.6823, 29.4082],
        'van' => [38.4891, 43.4089],
        'yalova' => [40.6500, 29.2667],
        'yozgat' => [39.8181, 34.8147],
        'zonguldak' => [41.4564, 31.7987],
        'alanya' => [36.5444, 31.9954],
        'bandirma' => [40.3522, 27.9767],
        'inegol' => [40.0781, 29.5133],
        'tarsus' => [36.9165, 34.8952],

        // Başlıca Ulaşım & Spotting Noktaları
        'kadikoy' => [40.9909, 29.0230],
        'uskudar' => [41.0234, 29.0152],
        'besiktas' => [41.0422, 29.0067],
        'eminonu' => [41.0175, 28.9708],
        'taksim' => [41.0370, 28.9850],
        'mecidiyekoy' => [41.0666, 28.9949],
        'esenler' => [41.0398, 28.8942],
        'esenler otogar' => [41.0398, 28.8942],
        'esenler otogari' => [41.0398, 28.8942],
        'buyuk istanbul otogari' => [41.0398, 28.8942],
        'istanbul otogari' => [41.0398, 28.8942],
        'bayrampasa otogari' => [41.0398, 28.8942],
        'hosdere' => [41.0644, 28.6656],
        'hadimkoy' => [41.1586, 28.6225],
        'alibeykoy' => [41.0772, 28.9478],
        'alibeykoy cep otogari' => [41.0772, 28.9478],
        'harem' => [41.0112, 29.0125],
        'harem otogari' => [41.0112, 29.0125],
        'sabiha gokcen' => [40.8986, 29.3092],
        'istanbul havalimani' => [41.2753, 28.7519],
        'bakirkoy' => [40.9792, 28.8720],
        'pendik' => [40.8794, 29.2356],
        'kartal' => [40.8897, 29.1856],
        'maltepe' => [40.9357, 29.1551],
        'avcilar' => [40.9792, 28.7214],
        'beylikduzu' => [41.0010, 28.6419],
        'asti' => [39.9182, 32.8127],
        'ankara otogari' => [39.9182, 32.8127],
        'kizilay' => [39.9208, 32.8541],
        'ulus' => [39.9416, 32.8546],
        'sihhiye' => [39.9290, 32.8551],
        'esenboga' => [40.1281, 32.9951],
        'konak' => [38.4189, 27.1287],
        'alsancak' => [38.4382, 27.1428],
        'bornova' => [38.4697, 27.2139],
        'karsiyaka' => [38.4561, 27.1100],
        'izotas' => [38.4317, 27.2128],
        'izmir otogari' => [38.4317, 27.2128],
        'adnan menderes' => [38.2924, 27.1570],
        'eskisehir otogari' => [39.7757, 30.5529],
        'bursa terminali' => [40.2680, 29.0512],
        'bursa otogari' => [40.2680, 29.0512],
        'antalya otogari' => [36.9231, 30.6658],
        'afyon otogari' => [38.7638, 30.5177],
        'afyonkarahisar otogari' => [38.7638, 30.5177],
        'konya otogari' => [37.9497, 32.5126],
        'kayseri otogari' => [38.7385, 35.4241],
        'adana otogari' => [36.9885, 35.2529],
        'trabzon otogari' => [40.9969, 39.7662],
        'samsun otogari' => [41.2624, 36.3372],
        'gaziantep otogari' => [37.0994, 37.3812],
    ];

    private static array $runtimeCache = [];

    public static function isGenericCityCenter(float $lat, float $lon): bool
    {
        foreach (self::$builtInPlaces as $key => $coords) {
            // Sadece tek kelimelik il merkezlerini kontrol et (otogar/spesifik noktaları hariç tut)
            if (strpos($key, ' ') !== false || in_array($key, ['asti', 'izotas', 'kadikoy', 'uskudar', 'besiktas', 'eminonu', 'taksim', 'mecidiyekoy', 'esenler', 'hosdere', 'hadimkoy', 'alibeykoy', 'harem', 'bakirkoy', 'pendik', 'kartal', 'maltepe', 'avcilar', 'beylikduzu', 'kizilay', 'ulus', 'sihhiye', 'esenboga', 'konak', 'alsancak', 'bornova', 'karsiyaka'], true)) {
                continue;
            }
            if (abs($lat - $coords[0]) < 0.0005 && abs($lon - $coords[1]) < 0.0005) {
                return true;
            }
        }
        return false;
    }

    /** Yerleşik tablodaki belirli nokta ("Kızılay", "Alsancak"); il merkeziyse null */
    public static function spot(string $place): ?array
    {
        $c = self::$builtInPlaces[self::normalize($place)] ?? null;

        return $c && !self::isGenericCityCenter($c[0], $c[1]) ? ['lat' => $c[0], 'lon' => $c[1]] : null;
    }

    public static function normalize(string $text): string
    {
        // Türkçe büyük İ -> mb_strtolower ile "i" + combining dot (U+0307) üretebilir; önce harita sonra küçültme
        $preMap = [
            'İ' => 'i', 'I' => 'i', 'ı' => 'i',
            'Ç' => 'c', 'ç' => 'c',
            'Ğ' => 'g', 'ğ' => 'g',
            'Ö' => 'o', 'ö' => 'o',
            'Ş' => 's', 'ş' => 's',
            'Ü' => 'u', 'ü' => 'u',
            'Â' => 'a', 'â' => 'a',
            'Î' => 'i', 'î' => 'i',
            'Û' => 'u', 'û' => 'u',
            "\u{0307}" => '',
        ];
        $t = mb_strtolower(strtr(trim($text), $preMap), 'UTF-8');
        $t = str_replace("\u{0307}", '', $t);
        $t = preg_replace('/[^a-z0-9\s]/u', ' ', $t);
        return trim(preg_replace('/\s+/', ' ', $t));
    }

    /**
     * Verilen konum metnini [lat, lon] olarak çözer.
     * Önce yerleşik Türkiye il/merkez tablosuna bakar, bulamazsa isteğe bağlı Nominatim kullanır.
     *
     * @return array{lat: float, lon: float, matched: string}|null
     */
    public static function geocode(string $locationText, bool $allowRemote = true): ?array
    {
        $raw = trim($locationText);
        if ($raw === '' || mb_strlen($raw) < 2) {
            return null;
        }

        $norm = self::normalize($raw);
        if ($norm === '') {
            return null;
        }

        if (array_key_exists($norm, self::$runtimeCache)) {
            return self::$runtimeCache[$norm];
        }

        // 1. Tam eşleşme (kullanıcı sadece "İstanbul", "AŞTİ", "Kadıköy" vb. yazdıysa anında 0ms dön)
        if (isset(self::$builtInPlaces[$norm])) {
            [$lat, $lon] = self::$builtInPlaces[$norm];
            return self::$runtimeCache[$norm] = ['lat' => $lat, 'lon' => $lon, 'matched' => $norm];
        }

        // 2. Metin tek bir il adından daha detaylıysa (ör. "Hoşdere - İstanbul", "Sincan / Ankara")
        // önce Nominatim ile tam semt/ilçe koordinatını bul; bulamazsa şehir merkezine düş.
        if ($allowRemote) {
            $remote = self::queryNominatim($raw);
            if ($remote !== null) {
                return self::$runtimeCache[$norm] = $remote;
            }
        }

        // 3. Parçalı eşleşme fallback (Nominatim kapalıysa veya sonuç dönmezse şehir/merkez koordinatı)
        $keys = array_keys(self::$builtInPlaces);
        usort($keys, fn ($a, $b) => strlen($b) <=> strlen($a));

        $padded = ' ' . $norm . ' ';
        foreach ($keys as $key) {
            if (strpos($padded, ' ' . $key . ' ') !== false) {
                [$lat, $lon] = self::$builtInPlaces[$key];
                return self::$runtimeCache[$norm] = ['lat' => $lat, 'lon' => $lon, 'matched' => $key];
            }
        }

        return self::$runtimeCache[$norm] = null;
    }

    protected static function queryNominatim(string $query): ?array
    {
        try {
            $clean = trim(preg_replace('/\s*[\-\/|,•]+\s*/u', ', ', trim($query, " \t\n\r\0\x0B*•-|_")));
            if ($clean === '') {
                return null;
            }
            $url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tr&q=' . rawurlencode($clean);
            $ctx = stream_context_create([
                'http' => [
                    'method' => 'GET',
                    'timeout' => 2,
                    'header' => "User-Agent: UlasimArsivForum/1.0 (https://forum.ulasimarsiv.com)\r\nAccept-Language: tr\r\n",
                ],
            ]);
            $resp = @file_get_contents($url, false, $ctx);
            if ($resp) {
                $json = json_decode($resp, true);
                if (is_array($json) && !empty($json[0]['lat']) && !empty($json[0]['lon'])) {
                    return [
                        'lat' => round((float) $json[0]['lat'], 6),
                        'lon' => round((float) $json[0]['lon'], 6),
                        'matched' => (string) ($json[0]['display_name'] ?? $clean),
                        // İl, ilçe, belde: geniş alan, tek nokta değil
                        'wide' => ($json[0]['class'] ?? '') === 'boundary' || in_array($json[0]['type'] ?? '', ['city', 'town', 'county', 'province', 'state', 'region', 'district', 'administrative', 'village', 'municipality'], true),
                    ];
                }
            }
        } catch (\Throwable $e) {
            // Ağ hatasında sessizce fallback'e düş
        }

        return null;
    }

    /**
     * Gönderi metninden veya künye satırlarından "Çekim Yeri / Şehir / Konum" metnini ayıklar.
     */
    public static function extractLocationFromText(string $content): ?string
    {
        if (trim($content) === '') {
            return null;
        }

        // HTML/XML taglarını temizle ama satır sonlarını koru
        $plain = html_entity_decode(strip_tags(preg_replace('#<br\s*/?>|</p>|</div>|</li>#i', "\n", $content)), ENT_QUOTES | ENT_HTML5, 'UTF-8');

        $patterns = [
            '/(?:Çekim\s*Yeri|Cekim\s*Yeri|Konum|Şehir|Sehir|Lokasyon)\s*[:\-]\s*([^\r\n|•]+)/iu',
            '/location=["\']([^"\']+)["\']/iu',
            '/city=["\']([^"\']+)["\']/iu',
            // Künye satırı formatı: "• Afyonkarahisar / '26" veya "• İstanbul - Kadıköy / 2026"
            '/(?:^|\n)\s*[•\-\*]?\s*([^\r\n\/|•]{2,60}?)\s*\/\s*(?:\'?\d{2}|(?:19|20)\d{2})\b/iu',
        ];

        foreach ($patterns as $pattern) {
            if (preg_match($pattern, $plain, $m)) {
                $val = trim($m[1], " \t\n\r\0\x0B*-•|");
                if ($val !== '' && mb_strlen($val) >= 2 && mb_strlen($val) <= 120) {
                    return $val;
                }
            }
        }

        // Son çare: satırlarda yerleşik il/merkez adı geçiyorsa yakala
        $lines = preg_split('/\r?\n/', $plain);
        foreach ($lines as $line) {
            $cleanLine = trim($line, " \t\n\r\0\x0B*-•|");
            if ($cleanLine === '' || mb_strlen($cleanLine) > 80) {
                continue;
            }
            $norm = ' ' . self::normalize($cleanLine) . ' ';
            foreach (self::$builtInPlaces as $key => $coords) {
                if (strpos($norm, ' ' . $key . ' ') !== false) {
                    return $cleanLine;
                }
            }
        }

        return null;
    }
}
