<?php

namespace Framio\UploadExif\Ai;

use Framio\UploadExif\Helpers\NameList;
use Illuminate\Contracts\Cache\Repository as Cache;
use Illuminate\Database\ConnectionInterface;

/**
 * Çekim yeri: soruyu hazırlar, kanıtları tartar. Kanıtlar: GPS'e en yakın tesis, okunan tabela, tanınan yapı,
 * forumda arka planı benzeyen fotoğraflar, üyenin aynı gün çektikleri. Yer kesin değilse yalnız il yazılır,
 * il de kesin değilse boş kalır; olası yerler seçenek olarak döner.
 */
class PlaceReader
{
    protected const SURE = 2.5;
    protected const LEAD = 1.4;
    /** GPS'in bu kadar yakınındaki otogar ya da tesis çekim yeridir (metre) */
    protected const NEAR = ['terminal' => 450, 'tesis' => 350, 'bayi' => 200, 'nokta' => 450];

    protected ?array $venues = null;

    public function __construct(
        protected NameList $names,
        protected AiMemory $memory,
        protected ConnectionInterface $db,
        protected Cache $cache
    ) {
    }

    /** Yanıttaki yer alanları. İlk bakış hep hafif modeldedir; ikincisi kota dolunca hafif modele düşer */
    public static function fields(array $answer, bool $first = false): array
    {
        return array_intersect_key($answer, array_flip(['signs', 'city', 'place', 'evidence', 'location_confidence']))
            + ['weak' => $first || VisionAnalyzer::isWeak((string) ($answer['_place_model'] ?? $answer['_model'] ?? ''))];
    }

    /** İlk bakıştaki kısa yer sorusu: yalnız okunan tabela ve kesin tanınan yapı */
    public function brief(bool $city = false): string
    {
        return "ÇEKİM YERİ (arka plana bak): \"signs\" yeri gösteren yazılar (otogar adı, peron, yol levhası, mahalle, tesis); \"city\" il; \"place\" " . ($city ? 'semt, durak, istasyon, garaj ya da cadde' : 'otogar, dinlenme tesisi, bayi, ilçe ya da otoyol numarası') . "; "
            . "\"evidence\" sign | landmark | guess; \"location_confidence\" high | medium | low. ARACIN üstündeki şehir, firma, plaka kodu ve ön camdaki güzergâh çekim yerini GÖSTERMEZ. Bilmiyorsan boş bırak; yanlış şehir yazmak boş bırakmaktan kötüdür.\n";
    }

    /** İkinci bakıştaki yer kartları: il biliniyorsa yalnız o ilinkiler; metin sınırlıdır */
    public function cards(string $city = '', bool $detailed = false, int $max = 4500): string
    {
        $cards = json_decode((string) @file_get_contents(__DIR__ . '/../../resources/data/yer-kartlari.json'), true) ?: [];
        $c = NameList::fold($city);
        $lines = [];
        $length = 0;
        foreach ($cards + $this->memory->known('place') as $name => $text) {
            if ($c !== '' && !str_contains(NameList::fold((string) $name), $c) && !($c === 'istanbul' && str_contains((string) $name, 'Esenler'))) continue;
            $line = '- ' . $name . ': ' . mb_substr((string) $text, 0, 260);
            if (($length += mb_strlen($line)) > $max) break;
            $lines[] = $line;
        }

        return "ÇEKİM YERİ: \"Fotoğrafın tamamı\" görselinin ARKA PLANINA bak (saçak, çatı, kolon, bina rengi, bordür, tepe, levha).\n" . $this->brief($detailed)
            . ($lines ? "Yer kartları; ancak en az iki ayrıntı tutuyorsa \"high\":\n" . implode("\n", $lines) . "\n" : '');
    }

    protected function venues(): array
    {
        return $this->venues ??= json_decode((string) @file_get_contents(__DIR__ . '/../../resources/data/koordinatlar.json'), true) ?: [];
    }

    /** @return array{0:float,1:float}|null */
    public function coordsOf(string $name): ?array
    {
        $k = NameList::fold($name);
        foreach ($this->venues() as [$n, $lat, $lon]) if (NameList::fold($n) === $k) return [$lat, $lon];

        return null;
    }

    /** İl yazılmadan anılan tesisin tam adı: "AŞTİ" → "AŞTİ - Ankara"; tanınmıyorsa ya da birden çok ildeyse boş */
    public function named(string $place): string
    {
        $k = NameList::fold($place);
        $hits = [];
        foreach ($this->venues() as [$n]) {
            if (NameList::fold($n) === $k) return $n;
            $parts = preg_split('/\s+-\s+/u', $n);
            if (count($parts) > 1 && NameList::fold(implode(' ', array_slice($parts, 0, -1))) === $k) $hits[$n] = true;
        }

        return count($hits) === 1 ? (string) array_key_first($hits) : '';
    }

    /** Koordinata en yakın bilinen tesis: "Antalya Otogarı" */
    public function near(float $lat, float $lon): ?string
    {
        $best = null;
        $min = INF;
        foreach ($this->venues() as [$name, $a, $b]) {
            if (abs($a - $lat) > 0.01 || abs($b - $lon) > 0.01) continue;
            $m = 111320 * sqrt(($a - $lat) ** 2 + (($b - $lon) * cos(deg2rad($lat))) ** 2);
            $limit = self::NEAR[preg_match('/otogar|terminal|aşti|garaj/iu', $name) ? 'terminal' : (preg_match('/tesis|servis alan|park/iu', $name) ? 'tesis' : (preg_match('/fabrika/iu', $name) ? 'nokta' : 'bayi'))];
            if ($m <= $limit && $m < $min) {
                $min = $m;
                $best = $name;
            }
        }

        return $best;
    }

    /**
     * Yapay zekânın yazdığı yerin listedeki adı; otogarın her türlü söylenişi aynı kayda bağlanır
     * ("Antalya Şehirlerarası Otobüs Terminali" → "Antalya Otogarı"). Tanınmıyorsa boş.
     */
    public function canonical(string $city, string $place): string
    {
        if (trim($place) === '' || trim($city) === '') return '';
        $c = NameList::fold($city);
        $p = NameList::fold($place);
        if (preg_match('/otogar|otobus terminal|sehirlerarasi terminal|\basti\b|otobus garaj|terminali?$/', $p)) {
            $rest = trim(preg_replace('/\s+/', ' ', preg_replace('/\b(' . preg_quote($c, '/') . '|yeni|buyuk|buyuksehir|belediyesi|sehirlerarasi|sehir|lerarasi|otobus|terminali?|terminal|isletmesi|otogari?|otogar|garaji?|asti|esenler|peron\w*)\b/', ' ', $p)));
            if ($rest === '') {
                foreach ($c === 'ankara' ? ['AŞTİ'] : ($c === 'istanbul' ? ['Büyük İstanbul Otogarı'] : [$city . ' Otogarı']) as $n) {
                    $hit = $this->listed($city, $n);
                    if ($hit !== '') return $hit;
                }
            }
        }

        return $this->listed($city, $place);
    }

    protected function listed(string $city, string $place): string
    {
        $r = $this->names->place($city, [$place]);

        return NameList::fold($r) === NameList::fold($city) ? '' : $r;
    }

    /**
     * @param array $answers  yapay zekâ yanıtları: [['city','place','evidence','confidence','signs','weight'?], …]
     * @param array $scenes   arka planı benzeyen fotoğraflar: [['city','place','score','post_id'], …]
     * @param array $session  aynı üyenin yakın zamanda çektikleri: [['city','place','minutes'], …]
     * @return array{city:string, place:string, source:string, pin:bool, options:string[], guess:string}
     */
    public function decide(array $answers, array $scenes, array $session = [], bool $detailed = false): array
    {
        $city = [];
        $place = [];
        $label = [];
        $why = [];
        $cityWhy = [];
        $add = function (string $c, string $p, float $w, string $src, bool $raw = false) use (&$city, &$place, &$label, &$why, &$cityWhy, $detailed) {
            $c = trim($c);
            if ($c === '') return;
            $ck = NameList::fold($c);
            $label[$ck] ??= $c;
            $city[$ck] = ($city[$ck] ?? 0) + $w;
            $cityWhy[$ck][$src] = ($cityWhy[$ck][$src] ?? 0) + $w;
            $name = $detailed ? (trim($p) !== '' ? $this->names->cityPlace($c, $p) : '') : ($this->canonical($c, $p) ?: ($raw ? trim($p) . ' - ' . $c : ''));
            if (trim($p) === '' || $name === '' || NameList::fold($name) === $ck) return;
            $pk = NameList::fold($name);
            $label[$pk] ??= $name;
            $place[$pk] = [($place[$pk][0] ?? 0) + $w, $ck];
            $why[$pk][$src] = ($why[$pk][$src] ?? 0) + $w;
        };

        $record = $this->memory->record('place');
        $guess = '';
        $solid = [];
        $twice = [];
        foreach ($answers as $a) {
            $conf = strtolower((string) ($a['location_confidence'] ?? $a['confidence'] ?? 'low'));
            $ev = strtolower((string) ($a['evidence'] ?? 'guess'));
            // Okunan yazı yerin adını taşımıyorsa tabela kanıtı değildir
            $signs = NameList::fold((string) ($a['signs'] ?? ''));
            $names = array_filter(explode(' ', NameList::fold(($a['city'] ?? '') . ' ' . ($a['place'] ?? ''))), fn ($x) => strlen($x) >= 3 && !in_array($x, ['otogari', 'otogar', 'terminali', 'tesisleri', 'dinlenme'], true));
            $read = (bool) array_filter($names, fn ($x) => str_contains($signs, $x));
            if ($ev === 'sign' && ($signs === '' || (!empty($a['weak']) && !$read))) $ev = 'landmark';
            $w = ['sign' => ['high' => 3.2, 'medium' => 2.0, 'low' => 0.8], 'landmark' => ['high' => 2.7, 'medium' => 1.1, 'low' => 0.4]][$ev][$conf]
                ?? ['high' => 1.0, 'medium' => 0.6, 'low' => 0.2][$conf] ?? 0.2;
            $w *= $a['weight'] ?? 1;
            $name = $this->canonical((string) ($a['city'] ?? ''), (string) ($a['place'] ?? '')) ?: (string) ($a['city'] ?? '');
            $guess = $guess ?: $name;
            // Hafif modelin "tanıdım" demesi tek başına il yazdırmaz: tabela, başka kanıt ya da iki bakışta aynı bilinen yer gerekir
            $ck = NameList::fold(trim((string) ($a['city'] ?? '')));
            if (empty($a['weak']) || $ev === 'sign') $solid[$ck] = true;
            elseif ($ev === 'landmark' && $conf === 'high' && $name !== '' && NameList::fold($name) !== $ck && ($twice[$name] = ($twice[$name] ?? 0) + 1) > 1) $solid[$ck] = true;
            $past = $record[VehicleCatalog::key($name)] ?? null;
            if ($past && $past['n'] >= 4) $w *= max(0.4, min(1.2, (($past['ok'] + 2) / ($past['n'] + 2.4)) / 0.8));
            $add((string) ($a['city'] ?? ''), (string) ($a['place'] ?? ''), $w, 'ai', $ev === 'sign' && $conf === 'high');
        }

        $seen = [];
        $sum = 0.0;
        foreach ($scenes as $s) {
            if (isset($seen[$s['post_id']]) || $s['score'] < 0.86 || $sum >= 4.5) continue;
            $seen[$s['post_id']] = true;
            $w = $s['score'] >= 0.95 ? 3.0 : ($s['score'] >= 0.9 ? 1.5 : 0.6);
            $sum += $w;
            $add((string) $s['city'], (string) $s['place'], $w, $s['score'] >= 0.95 ? 'same' : 'similar', true);
        }
        foreach (array_slice($session, 0, 3) as $s) $add((string) $s['city'], (string) $s['place'], $s['minutes'] <= 30 ? 0.9 : 0.4, 'session', true);

        arsort($city);
        uasort($place, fn ($a, $b) => $b[0] <=> $a[0]);
        $lead = fn (array $v, float $min) => $v && $v[0] >= $min && $v[0] >= ($v[1] ?? 0) * self::LEAD;

        $topCity = (string) array_key_first($city);
        $cityOk = $lead(array_values($city), 1.6) && (isset($solid[$topCity]) || array_diff_key($cityWhy[$topCity] ?? [], ['ai' => 1]));
        $pk = (string) array_key_first($place);
        $placeOk = $cityOk && $pk !== '' && $place[$pk][1] === $topCity && $lead(array_map(fn ($p) => $p[0], array_values($place)), self::SURE);
        $from = $placeOk ? $why[$pk] : ($cityOk ? $cityWhy[$topCity] : []);
        $src = $from ? (string) array_search(max($from), $from, true) : '';

        return [
            'city' => $cityOk ? $label[$topCity] : '',
            'place' => $placeOk ? $label[$pk] : '',
            'source' => $cityOk ? (in_array($src, ['same', 'similar'], true) ? 'similar' : ($src === 'session' ? 'session' : 'ai')) : '',
            // Haritaya işaret yalnız iki ayrı kanıt ya da okunan tabela/aynı yer varsa konur
            'pin' => $placeOk && ($place[$pk][0] >= 3 || count($why[$pk]) > 1),
            'options' => array_slice(array_values(array_unique(array_merge(array_map(fn ($k) => $label[$k], array_keys($place)), array_map(fn ($k) => $label[$k], array_keys($city))))), 0, 5),
            'guess' => $guess,
        ];
    }
}
