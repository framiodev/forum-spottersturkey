<?php

namespace Framio\UploadExif\Ai;

use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Str;

/**
 * Marka ve model: soruyu hazırlar, yanıtı forumun bilgisiyle tartıp karar verir.
 * Kanıtlar: yapay zekânın yanıtı (geçmiş karnesiyle ağırlıklı), forumdaki benzer fotoğraflar, firmanın filosu.
 * Kanıt yetmiyorsa model boş kalır ve olası modeller seçenek olarak döner: yanlış yazmaktansa sorulur.
 */
class VehicleReader
{
    protected const SURE = 2.7;
    protected const BRAND_SURE = 2.0;
    protected const LEAD = 1.4;
    /** Amblemi uzaktan da karışmayan markalar */
    public const CLEAR_EMBLEMS = ['Mercedes-Benz', 'MAN', 'Renault', 'Volvo', 'Scania'];

    public function __construct(
        protected VehicleCatalog $catalog,
        protected AiMemory $memory,
        protected LearnedVehicleCues $cues,
        protected ConnectionInterface $db
    ) {
    }

    /**
     * Marka ve modelin tanınma kuralları: üretici bilgisi ve forumdaki fotoğraflardan çıkarılmış kartlar
     * (resources/data/model-kartlari.json), sitenin listesi ve geçmiş hatalar.
     *
     * @param string|null $kind   bus | truck | city; bilinmiyorsa otobüs ve tır birlikte. Şehir içinin kartı yoktur
     * @param string[]    $brands yalnız bu markaların kartları ve modelleri; boşsa hepsi
     */
    public function rules(?int $topic = null, ?string $kind = null, array $brands = []): string
    {
        static $cards;
        $cards ??= json_decode((string) @file_get_contents(__DIR__ . '/../../resources/data/model-kartlari.json'), true) ?: [];
        $lines = [];
        $mine = function (array $list) use ($brands): array {
            if (!$brands) return $list;

            return array_values(array_filter($list, function ($x) use ($brands) {
                if (preg_match('/^(KURAL|BAGAJ|Karede)/u', $x)) return true;
                foreach ($brands as $b) if (preg_match('/^' . preg_quote(explode('-', $b)[0], '/') . '\b/iu', $x) || (str_starts_with($x, 'Sitrak') && mb_stripos($x, $b) !== false)) return true;

                return false;
            }));
        };
        if (!in_array($kind, ['truck', 'city'], true)) $lines = array_merge($lines, ['OTOBÜSLER'], $mine($cards['bus'] ?? []));
        if (!in_array($kind, ['bus', 'city'], true)) $lines = array_merge($lines, ['TIR VE KAMYONLAR'], $mine($cards['truck'] ?? []));

        return "MARKA VE MODEL (deneyimli bir otobüs ve tır gözlemcisi gibi):\n"
            . "1. Önce ANA aracın üstündeki yazıları ara: ön yüzdeki marka adı ve amblemi, ön kapının ve yan camın yanındaki KÜÇÜK model yazısı (FORTUNA, TOURISMO, TRAVEGO, SAFIR, TOURLINER gibi), rozetteki sayı. Gördüğün harfleri \"badge\" alanına tek metin olarak yaz; görmediğin yazıyı ve yandaki aracın yazısını YAZMA.\n"
            . "2. Okuduğun yazı biçimden ÜSTÜNDÜR: yazıyla çelişen modeli asla seçme. Markayı neyle bildiğini \"brand_seen\" alanına yaz: \"text\" (adını okudum), \"emblem\" (amblemini tanıdım), \"shape\" (yalnız biçiminden tahmin). \"shape\" ise confidence \"high\" olamaz.\n"
            . "3. Sonra aşağıdaki tanıma kartlarını uygula. Firma renginden ya da firmanın adından model ÇIKARMA.\n"
            . "4. Modeli sitenin listesindeki yazımıyla yaz (marka adı olmadan). Listede yoksa bildiğin adı yaz.\n"
            . "5. confidence: \"high\" kartlardaki ayırt edici ayrıntıyı gördüysen; iki model arasında kaldıysan \"medium\" ve ötekini \"others\" alanına yaz; tahminse \"low\".\n"
            . ($lines ? "TANIMA KARTLARI\n- " . implode("\n- ", $lines) . "\n" : '')
            . $this->confusions($brands)
            . $this->catalog->promptText($topic, $brands, $kind);
    }

    /** Sık karıştırılanlar: üyelerin düzeltmeleri ve gece çıkarılan ayırt edici özellikler */
    protected function confusions(array $brands = []): string
    {
        $lines = [];
        foreach ($this->memory->known('pair') as $pair => $text) $lines[$pair] = '- ' . $pair . ': ' . $text;
        foreach ($this->pairs() as [$guess, $actual]) {
            if (!isset($lines[$guess . ' / ' . $actual]) && !isset($lines[$actual . ' / ' . $guess])) {
                $lines[] = '- "' . $guess . '" denilen araç çoğu kez "' . $actual . '" çıktı; ikisini dikkatle ayır.';
            }
        }

        if ($brands) $lines = array_filter($lines, fn ($x) => (bool) array_filter($brands, fn ($b) => mb_stripos($x, $b) !== false));

        return $lines ? "Bu sitede daha önce yapılan hatalar:\n" . implode("\n", array_slice($lines, 0, 24)) . "\n" : '';
    }

    /**
     * Karıştırılan modeller, çoktan aza: [tahmin, gerçek, kaç kez]
     * Eski kayıtlarda "Lion's Coach" → "Lion's Coach C" gibi yalnız ayrıntı eklenenler hata sayılmaz.
     */
    public function pairs(): array
    {
        $n = [];
        $add = function (string $guess, string $actual, int $count) use (&$n) {
            $n[$guess . "\n" . $actual] = ($n[$guess . "\n" . $actual] ?? 0) + $count;
        };
        foreach ($this->memory->record('model') as $r) foreach ($r['to'] as $actual => $count) $add($r['guess'], (string) $actual, $count);
        foreach ($this->cues->all() as $e) {
            $actual = trim(($e['brand'] ?? '') . ' ' . ($e['model'] ?? ''));
            foreach ((array) ($e['confused_with'] ?? []) as $guess => $count) {
                if (array_diff(VehicleCatalog::tokens((string) $guess), VehicleCatalog::tokens($actual))) $add((string) $guess, $actual, (int) $count);
            }
        }
        arsort($n);

        return array_map(fn ($k, $c) => [...explode("\n", (string) $k), $c], array_keys($n), $n);
    }

    /**
     * İki bakışın yanıtları, ağırlıklarıyla. Kartsız verilen ilk yanıt tek başına kesinleştirmez.
     *
     * @param bool $needed ikinci bakış gerekiyordu; yanıt gelmediyse ilk yanıt yalnız tahmin sayılır
     */
    public function answers(array $first, array $second, bool $needed): array
    {
        $out = [];
        if (!empty($second['brand']) || !empty($second['model'])) $out[] = $second + ['confidence' => 'medium', 'weak' => VisionAnalyzer::isWeak((string) ($second['_model'] ?? ''))];
        if (!empty($first['brand']) || !empty($first['model'])) {
            $first += ['confidence' => 'medium', 'weak' => true];
            if ($needed && !$out) $first['confidence'] = 'low';
            elseif ($out && strtolower((string) $first['confidence']) === 'high') $first['confidence'] = 'medium';
            $out[] = $first + ($out ? ['weight' => 0.7] : []);
        }

        return $out;
    }

    /**
     * @param array $answers    [['brand','model','confidence','others','weight'?], …]
     * @param array $neighbors  benzer fotoğraflar: [['brand','model','score','post_id'], …]
     * @return array{brand:string, model:string, sure:bool, held:bool, options:array<int,array{brand:string,model:string}>, variants:array, guess:string}
     */
    public function decide(array $answers, array $neighbors, string $company = ''): array
    {
        $score = [];
        $names = [];
        $add = function (string $brand, string $model, float $w) use (&$score, &$names) {
            $k = $brand . '|' . $model;
            $names[$k] = ['brand' => $brand, 'model' => $model];
            $score[$k] = ($score[$k] ?? 0) + $w;
        };
        $record = $this->memory->record('model');
        $guess = '';
        $rawBrand = '';
        // Tam modeli gösteren kanıt (okunan ad, benzer fotoğraf); yalnız seri biliniyorsa paylaşım oranı kesinleştirmez
        $named = [];
        $variants = [];

        // Araçta okunan yazı kesin sınırdır: "FORTUNA" okunduysa Lion's Coach, "NEOPLAN" okunduysa TEMSA aday olamaz
        $text = ['brand' => '', 'words' => []];
        foreach ($answers as $a) {
            $x = $this->catalog->badge((string) ($a['badge'] ?? ''), $company);
            if ($x['brand'] !== '' && ($text['brand'] === '' || ($x['words'] && !$text['words'] && $x['brand'] === $text['brand']))) $text = $x;
        }
        // Aks sayısı da sınırdır: 3 akslı araç Travego 15, 2 akslı araç Travego 17 olamaz. Bakışlar çelişiyorsa sayılmaz
        $seenAxles = array_unique(array_filter(array_map(fn ($a) => VehicleCatalog::axleCount($a['axles'] ?? ''), $answers)));
        $axles = count($seenAxles) === 1 ? (int) reset($seenAxles) : null;
        $fits = fn (string $brand, string $model): bool => ($axles === null || (VehicleCatalog::axles($brand, $model) ?? $axles) === $axles)
            && ($text['brand'] === '' || ($brand === $text['brand'] && !array_diff($text['words'], VehicleCatalog::tokens($model))));
        // Setra'nın adı gövdede yazar: yazı ve aks sayısı tek modele iniyorsa o modeldir
        $readAs = '';
        if ($text['brand'] === 'Setra' && $axles !== null) {
            $left = array_map(fn ($a) => $this->catalog->readModels($text, (string) ($a['badge'] ?? ''), $axles), $answers);
            $left = array_values(array_unique(array_map(fn ($l) => $l[0], array_filter($left, fn ($l) => count($l) === 1))));
            if (count($left) === 1) $readAs = $left[0];
        }

        // Beygir ancak rozette okunduysa yazılır; "FH V 500" görünüp 500 okunmadıysa yalnız "FH V" kalır
        $digits = array_filter(VehicleCatalog::tokens(implode(' ', array_map(fn ($a) => 'x ' . ($a['badge'] ?? ''), $answers))), 'ctype_digit');
        foreach ($answers as $i => $a) {
            $r = $this->catalog->resolve($a['brand'] ?? '', $a['model'] ?? '');
            $series = $r['model'] !== '' ? $this->catalog->series($r['brand'], $r['model']) : '';
            // Yeni Scania'da beygir öndedir: "540 S" okunmadıysa yalnız kabin harfi kalır
            if ($r['brand'] === 'Scania' && preg_match('/^\d{3}\s+([PGRS])\b/', $r['model'], $m)) $series = $m[1];
            if ($series === '' || $series === $r['model']) continue;
            $power = array_filter(array_diff(VehicleCatalog::tokens($r['model']), VehicleCatalog::tokens($series)), 'ctype_digit');
            if (array_diff($power, $digits)) $answers[$i]['model'] = $series;
        }

        // Hafif modelin okumadığı marka tahmindir; aynı modelin iki tahmini birbirini doğrulamış sayılmaz
        $single = $text['words'] && count(array_filter($this->catalog->withWords($text['brand'], $text['words']), fn ($m) => $fits($text['brand'], $m))) === 1;
        $allWeak = $answers && !array_filter($answers, fn ($a) => empty($a['weak']));
        $held = [];
        $emblems = [];
        foreach ($answers as $a) {
            $r = $this->catalog->resolve($a['brand'] ?? '', $a['model'] ?? '');
            if (empty($a['weak'])) $held[$r['brand']] = true;
            elseif (strtolower((string) ($a['brand_seen'] ?? '')) === 'emblem' && in_array($r['brand'], self::CLEAR_EMBLEMS, true)) $emblems[$r['brand']] = ($emblems[$r['brand']] ?? 0) + 1;
            $label = trim($r['brand'] . ' ' . ($r['model'] ?: ($a['model'] ?? '')));
            $guess = $guess ?: $label;
            if ($text['brand'] !== '' && !$fits($r['brand'], $r['model'] ?: (string) ($a['model'] ?? ''))) {
                // Yanıt kendi okuduğu yazıyla çelişiyor: modeli sayılmaz, yazıyı taşıyan modeller aday olur
                $rawBrand = $text['brand'];
                $models = array_values(array_filter($this->catalog->withWords($text['brand'], $text['words']), fn ($m) => $fits($text['brand'], $m)));
                foreach (array_slice($models, 0, 5) as $i => $m) {
                    $add($text['brand'], $m, count($models) === 1 ? 3.0 : 1.2 - $i * 0.1);
                    $named[$text['brand'] . '|' . $m] = true;
                }
                continue;
            }
            $rawBrand = $rawBrand ?: $r['brand'];
            $sureness = strtolower((string) ($a['confidence'] ?? 'medium'));
            // Marka yalnız biçimden tahmin edildiyse tek yanıtla kesinleşmez: ikinci soru sorulur
            if ($sureness === 'high' && ($a['brand_seen'] ?? '') === 'shape') $sureness = 'medium';
            $w = ['high' => 3.0, 'medium' => 1.6, 'low' => 0.6][$sureness] ?? 1.6;
            if (!empty($a['weak']) && !$single) $w = ($text['brand'] !== '' ? ['high' => 2.4, 'medium' => 1.6] : ['high' => 1.6, 'medium' => 1.0])[$sureness] ?? $w;
            $w *= isset($a['weight']) && $allWeak && !$single ? 0.3 : ($a['weight'] ?? 1);

            // Karne: bu tahmin sitede ne kadar tuttu, tutmayınca ne çıktı
            $past = $record[VehicleCatalog::key($label)] ?? null;
            if ($past && $past['n'] >= 4) {
                $w *= max(0.3, min(1.1, (($past['ok'] + 2) / ($past['n'] + 2.4)) / 0.85));
                foreach ($past['to'] as $actual => $n) {
                    if ($n / $past['n'] < 0.2) continue;
                    [$b, $m] = $this->splitLabel((string) $actual);
                    if ($m !== '') $add($b, $m, 1.5 * $n / $past['n']);
                }
            }

            $series = $r['known'] ? $this->catalog->seriesName($r['brand'], (string) ($a['model'] ?? '')) : '';
            if ($series !== '') {
                // Kasa nesli belli, beygir okunmuyor: seri olarak yazılır, beygir seçenekleri listede öne çıkar
                $add($r['brand'], $series, $w);
                $named[$r['brand'] . '|' . $series] = true;
                $variants = $variants ?: array_slice($r['options'], 0, 6);
            } elseif ($r['model'] !== '') {
                $add($r['brand'], $r['model'], $w);
                $named[$r['brand'] . '|' . $r['model']] = true;
            } elseif (count($r['options']) === 1) {
                // Listedeki en yakın ad okunandan eksik ("Safir II" → "Safir"): ikisi de aday, karar üyenin
                $add($r['brand'], $r['options'][0], $w * 0.5);
                $add($r['brand'], trim((string) $a['model']), $w * 0.45);
            } elseif ($r['options']) {
                // Yalnız seri belli: olasılık forumdaki paylaşım oranına göre bölünür
                // Aks sayısına uymayan ve forumda neredeyse hiç geçmeyen modeller seçenek listesini uzatmaz
                $open = array_values(array_filter($r['options'], fn ($m) => $fits($r['brand'], $m))) ?: $r['options'];
                $total = array_sum(array_map(fn ($m) => $this->catalog->count($r['brand'], $m), $open));
                $common = array_values(array_filter($open, fn ($m) => $this->catalog->count($r['brand'], $m) >= $total * 0.03));
                if ($total >= 20 && $common) $open = $common;
                $sum = array_sum(array_map(fn ($m) => $this->catalog->count($r['brand'], $m) + 0.3, $open));
                foreach ($open as $m) $add($r['brand'], $m, $w * ($this->catalog->count($r['brand'], $m) + 0.3) / $sum);
            } elseif (!empty($a['model'])) {
                // Sitede henüz olmayan model
                $add($r['brand'], trim((string) $a['model']), $w * 0.95);
                $named[$r['brand'] . '|' . trim((string) $a['model'])] = true;
            }

            foreach (array_filter(array_map('trim', explode(',', (string) ($a['others'] ?? '')))) as $other) {
                [$b, $m] = $this->splitLabel($other, $r['brand']);
                if ($m !== '') $add($b, $m, 0.4);
            }
        }

        // Forumdaki benzer fotoğraflar: her gönderi bir kez
        $seen = [];
        $near = 0.0;
        foreach ($neighbors as $n) {
            if (isset($seen[$n['post_id']]) || $n['score'] < 0.87 || $near >= 3) continue;
            $seen[$n['post_id']] = true;
            $r = $this->catalog->resolve($n['brand'] ?? '', $n['model'] ?? '');
            if ($r['model'] === '') continue;
            $w = min(3 - $near, ($n['score'] - 0.85) * 15);
            $near += $w;
            if ($n['score'] >= 0.93) $held[$r['brand']] = true;
            // Benzer tırın beygiri bu tırın beygiri değildir: yalnız serisi kanıt sayılır
            $m = $this->catalog->series($r['brand'], $r['model']);
            foreach ($names as $v) if ($v['brand'] === $r['brand'] && $this->catalog->series($v['brand'], $v['model']) === $m) $m = $v['model'];
            $add($r['brand'], $m, $w);
            $named[$r['brand'] . '|' . $m] = true;
        }

        if ($readAs !== '') {
            // Okunan ad, yanıtın kendi yazdığı modelden üstündür
            foreach ($score as $k => $v) if ($k !== 'Setra|' . $readAs) $score[$k] = $v * 0.4;
            $add('Setra', $readAs, 3.0);
            $named['Setra|' . $readAs] = true;
        }

        // Yazıyla ya da aks sayısıyla çelişen her aday (karne, "others", benzer fotoğraf) elenir
        foreach ($names as $k => $v) if (!$fits($v['brand'], $v['model'])) unset($names[$k], $score[$k]);

        // Firmanın forumdaki filosu yalnız adaylar arasında ağırlık verir, yeni aday eklemez
        foreach ($this->fleet($company) as $label => $share) {
            foreach ($names as $k => $v) if (VehicleCatalog::key($v['brand'] . ' ' . $v['model']) === VehicleCatalog::key((string) $label)) $score[$k] += $share;
        }

        arsort($score);
        $keys = array_keys($score);
        $brandScore = [];
        foreach ($score as $k => $s) $brandScore[$names[$k]['brand']] = ($brandScore[$names[$k]['brand']] ?? 0) + $s;
        arsort($brandScore);
        $lead = function (array $list, float $min = self::SURE): bool {
            $v = array_values($list);

            return $v && $v[0] >= $min && $v[0] >= ($v[1] ?? 0) * self::LEAD;
        };
        $top = $keys ? $names[$keys[0]] : ['brand' => $rawBrand, 'model' => ''];
        $sure = $lead($score) && isset($named[$keys[0]]);
        // Markanın dayanağı: okunan yazı, güçlü modelin yanıtı, iki bakışta da tanınan amblem ya da çok benzer fotoğraf
        $b = (string) ($top['brand'] ?? '');
        $twoGlass = (bool) array_filter($answers, fn ($a) => strtolower((string) ($a['split'] ?? '')) === 'yes');
        $held = ($b !== '' && ($b === $text['brand'] || isset($held[$b]) || ($emblems[$b] ?? 0) > 1 || ($twoGlass && $b === 'Neoplan')))
            // İki parçalı ön cam tek katlı otobüste Neoplan'dır: başka marka yazmaktansa sorulur
            && !($twoGlass && $text['brand'] !== $b && $b !== 'Neoplan' && !str_ends_with($top['model'], ' DT') && !$this->catalog->isTruck($b, $top['model']));
        $sure = $sure && $held;
        $brandSure = $held && ($sure || $emblems || $b === $text['brand'] || $twoGlass || $lead($brandScore, self::BRAND_SURE) || (!$keys && $rawBrand !== ''));

        $options = array_map(fn ($k) => $names[$k], array_slice($keys, 0, 5));
        if ($twoGlass && !$held) {
            $neoplan = array_filter(['Starliner', 'Cityliner'], fn ($m) => isset($this->catalog->all()['Neoplan'][$m]));
            $options = array_slice(array_merge(array_map(fn ($m) => ['brand' => 'Neoplan', 'model' => $m], array_values($neoplan)), $options), 0, 5);
        }

        return [
            'brand' => $sure ? $top['brand'] : ($brandSure ? ((string) array_key_first($brandScore) ?: $rawBrand) : ''),
            'model' => $sure ? $top['model'] : '',
            'sure' => $sure,
            'options' => $options,
            'variants' => $sure ? array_map(fn ($m) => ['brand' => $top['brand'], 'model' => $m], $variants) : [],
            'guess' => $guess,
            'held' => $held,
        ];
    }

    /** "TEMSA Maraton" → [TEMSA, Maraton] */
    public function splitLabel(string $label, string $brand = ''): array
    {
        foreach (array_keys($this->catalog->all()) as $b) {
            if (stripos($label, $b . ' ') === 0) {
                $r = $this->catalog->resolve((string) $b, mb_substr($label, mb_strlen((string) $b)));

                return [$r['brand'], $r['model']];
            }
        }
        $r = $brand !== '' ? $this->catalog->resolve($brand, $label) : ['brand' => '', 'model' => ''];

        return [$r['brand'], $r['model']];
    }

    /** @return array<string,float> model => firmanın paylaşımları içindeki payı (en az 3 paylaşım varsa) */
    protected function fleet(string $company): array
    {
        $slug = Str::slug($company);
        if ($slug === '' || !$this->db->getSchemaBuilder()->hasTable('framio_seo_entities')) return [];
        $rows = $this->db->table('framio_seo_entities as c')->join('framio_seo_entities as m', 'm.post_id', '=', 'c.post_id')
            ->where('c.type', 'company')->where('c.slug', $slug)->where('m.type', 'model')
            ->groupBy('m.name')->select('m.name')->selectRaw('COUNT(DISTINCT ' . $this->db->getQueryGrammar()->wrap('m.post_id') . ') as n')->pluck('n', 'name')->all();
        $sum = array_sum($rows);

        return $sum >= 3 ? array_map(fn ($n) => $n / $sum, $rows) : [];
    }
}
