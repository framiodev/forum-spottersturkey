<?php

namespace Framio\UploadExif\Ai;

use Illuminate\Contracts\Cache\Repository as Cache;
use Illuminate\Database\ConnectionInterface;

/**
 * Sitenin tanıdığı marka ve modeller: paneldeki "Marka ve model" listesi esas alınır, forum künyelerinde sık geçip
 * listede olmayan modeller eklenir. Yapay zekânın yazdığı ad burada tek bir modele bağlanır; bağlanamıyorsa
 * ("Tourismo") rastgele biri seçilmez, uyan modeller seçenek olarak döner.
 */
class VehicleCatalog
{
    protected const TAXONOMY = 'framio_media_taxonomies';
    protected const ENTITIES = 'framio_seo_entities';
    protected const ROMAN = ['i' => '1', 'ii' => '2', 'iii' => '3', 'iv' => '4', 'v' => '5', 'vi' => '6'];

    protected ?array $data = null;

    public function __construct(protected ConnectionInterface $db, protected Cache $cache)
    {
    }

    /** "FH4 500" → [fh, 4, 500], "TGX (TG III) 18.430" → [tgx, tg, 3, 18, 430], "Tourliner Long" → [tourliner, l], "XG+" → [xg, plus] */
    public static function tokens(?string $s): array
    {
        $s = preg_replace('/(?<=[a-z])(?=\d)|(?<=\d)(?=[a-z])/', ' ', ModelAliases::fold(preg_replace('/(?<=[a-z])\+/i', ' plus', (string) $s)));
        $words = preg_split('/\s+/', trim($s), -1, PREG_SPLIT_NO_EMPTY);

        return array_map(fn ($w, $i) => $i > 0 ? ($w === 'long' ? 'l' : (self::ROMAN[$w] ?? $w)) : $w, $words, array_keys($words));
    }

    public static function key(?string $s): string
    {
        return implode('', self::tokens($s));
    }

    /** @return array<string, array<string, array{n:int, cat:string, topics:int[]}>> marka => model => bilgi */
    public function all(): array
    {
        return $this->data ??= $this->cache->remember('framio_vehicle_catalog', 600, fn () => $this->build());
    }

    public function forget(): void
    {
        $this->data = null;
        $this->cache->forget('framio_vehicle_catalog');
    }

    protected function build(): array
    {
        $schema = $this->db->getSchemaBuilder();
        $out = [];
        if ($schema->hasTable(self::TAXONOMY)) {
            foreach ($this->db->table(self::TAXONOMY)->orderBy('sort_order')->get(['brand', 'model', 'category', 'discussion_id']) as $r) {
                $brand = trim((string) $r->brand);
                $model = trim((string) $r->model);
                if ($brand === '' || $model === '') continue;
                $out[$brand][$model] ??= ['n' => 0, 'cat' => (string) $r->category, 'topics' => []];
                if ($r->discussion_id) $out[$brand][$model]['topics'][] = (int) $r->discussion_id;
            }
        }
        if (!$schema->hasTable(self::ENTITIES)) return $out;

        $brands = $this->db->table(self::ENTITIES)->where('type', 'brand')->distinct()->pluck('name')->all();
        usort($brands, fn ($a, $b) => mb_strlen($b) <=> mb_strlen($a));
        $extra = [];
        foreach ($this->db->table(self::ENTITIES)->where('type', 'model')->groupBy('name')->selectRaw('name, COUNT(DISTINCT post_id) as n')->orderByDesc('n')->get() as $r) {
            foreach ($brands as $b) {
                if (stripos($r->name, $b . ' ') !== 0) continue;
                $brand = $this->matchBrand($b, array_keys($out)) ?? $b;
                $model = trim(mb_substr($r->name, mb_strlen($b)));
                $hit = $this->fit($model, array_keys($out[$brand] ?? []));
                if ($hit['model'] !== '') $out[$brand][$hit['model']]['n'] += (int) $r->n;
                // Listedekilerin kısaltılmışı ("Lion's Coach") yeni model sayılmaz
                elseif (!$hit['options'] && $r->n >= 2) $extra[$brand][$model] = ['n' => (int) $r->n, 'cat' => '', 'topics' => []];
                break;
            }
        }
        foreach ($extra as $brand => $models) $out[$brand] = ($out[$brand] ?? []) + $models;

        return $out;
    }

    public function matchBrand(?string $brand, ?array $brands = null): ?string
    {
        $k = self::key($brand);
        if ($k === '') return null;
        $near = [];
        foreach ($brands ?? array_keys($this->all()) as $b) {
            $bk = self::key($b);
            if ($bk === $k) return $b;
            if (strlen($bk) > 2 && (str_starts_with($k, $bk) || str_starts_with($bk, $k))) $near[] = $b;
        }

        return count($near) === 1 ? $near[0] : null;
    }

    /**
     * Yazılan adın listedeki karşılığı. Rakamlar (nesil, beygir) çelişiyorsa hiçbir zaman eşlenmez.
     *
     * @return array{model:string, options:string[]}
     */
    protected function fit(string $text, array $models): array
    {
        $t = self::tokens($text);
        if (!$t) return ['model' => '', 'options' => []];
        $key = implode('', $t);
        $wider = [];
        $narrower = [];
        foreach ($models as $m) {
            $m = (string) $m;
            $o = self::tokens($m);
            if (implode('', $o) === $key) return ['model' => $m, 'options' => []];
            if (!$this->missing($t, $o)) $wider[] = $m;
            elseif (!$this->missing($o, $t)) $narrower[$m] = count($o);
        }
        if (count($wider) === 1) return ['model' => $wider[0], 'options' => []];
        if ($wider) return ['model' => '', 'options' => $wider];
        // Yapay zekâ listeden ayrıntılı yazmış ("Cityliner N 1216 HD" → "Cityliner")
        if ($narrower) {
            arsort($narrower);
            $best = array_keys($narrower, max($narrower), true);
            // Yalnız seri adı tutuyorsa ve elde fazladan sayı varsa kesin sayılmaz
            $loose = array_filter($this->missing($t, self::tokens($best[0])), 'ctype_digit');

            return count($best) === 1 && !$loose ? ['model' => $best[0], 'options' => []] : ['model' => '', 'options' => $best];
        }
        // Seri ve bütün sayılar tutuyor, yalnız fazladan harf var ("Actros 1845 LS")
        $core = array_filter($t, fn ($x, $i) => $i === 0 || ctype_digit($x), ARRAY_FILTER_USE_BOTH);
        if (count($core) > 1) {
            $near = array_values(array_filter($models, fn ($m) => !$this->missing($core, self::tokens((string) $m))));

            return count($near) === 1 ? ['model' => (string) $near[0], 'options' => []] : ['model' => '', 'options' => array_map('strval', $near)];
        }

        return ['model' => '', 'options' => []];
    }

    /** $a içinde olup $b içinde olmayan parçalar */
    protected function missing(array $a, array $b): array
    {
        foreach ($b as $x) {
            $i = array_search($x, $a, true);
            if ($i !== false) unset($a[$i]);
        }

        return $a;
    }

    /** Panelde kısa yazılan adlar: "FH Aero 500" → "Aero 500" ("FH16 Aero" ayrı modeldir) */
    protected function spelled(string $brand, string $model): string
    {
        return $brand === 'Volvo' ? (string) preg_replace('/^FH\s*(?=Aero\b)/iu', '', $model) : $model;
    }

    /**
     * @return array{brand:string, model:string, options:string[], known:bool}
     *   model boşsa kesinleşmemiştir; options forumda en çok geçenden başlar. known: marka tanınıyor
     */
    public function resolve(?string $brand, ?string $model): array
    {
        $all = $this->all();
        $brand = trim((string) $brand);
        $model = trim((string) $model);
        $b = $this->matchBrand($brand);
        if ($b === null) return ['brand' => $brand, 'model' => '', 'options' => [], 'known' => false];
        foreach ([$brand, $b] as $x) {
            if ($x !== '' && stripos($model, $x . ' ') === 0) $model = trim(mb_substr($model, mb_strlen($x)));
        }
        $model = $this->spelled($b, $model);
        $hit = $this->fit($model, array_keys($all[$b]));
        // Panelde olmayan modelde ("Otokar Kent" → "Kent 290LF") ayrıntı eklenmez, okunan ad kalır
        if ($hit['model'] !== '' && $all[$b][$hit['model']]['cat'] === '' && self::key($hit['model']) !== self::key($model)) {
            $hit = ['model' => '', 'options' => []];
        }
        $options = $hit['options'];
        usort($options, fn ($x, $y) => $all[$b][$y]['n'] <=> $all[$b][$x]['n']);

        return ['brand' => $b, 'model' => $hit['model'], 'options' => $options, 'known' => true];
    }

    /**
     * Tır ve kamyonda beygir/tonaj kodu çıkarılmış seri: "TGX (TG3) 18.510" → "TGX (TG3)", "XF 105.460" → "XF 105".
     * Otobüste sayı modelin kendisidir ("S 516 HD", "Tourismo 16 RHD"): ad olduğu gibi döner.
     */
    public function series(string $brand, string $model): string
    {
        if (!$this->isTruck($brand, $model)) return $model;
        if (preg_match('/^((?:XF|CF)\s+\d{2,3})\.\d{3}\b/u', $model, $m)) return $m[1];
        $s = trim((string) preg_replace('/\s+\d[\d.]{2,}.*$/u', '', $model));

        return $s !== '' ? $s : $model;
    }

    public function isTruck(string $brand, string $model): bool
    {
        $i = $this->all()[$brand][$model] ?? null;
        if ($i && $i['cat'] !== '') return (bool) preg_match('/truck|kamyon|tir|cekici/i', $i['cat']);

        return (bool) preg_match('/^(Actros|Axor|Arocs|Atego|Antos|TG[XSALM]\b|FH|FM|FL|FE\b|XF|XG|XD|CF|LF|S-WAY|Stralis|Eurocargo|Trakker|T-WAY|X-WAY|F-MAX|F-LINE|Cargo|Tuğra|PRO\b|T\b|Premium|Magnum|Midlum|Kerax|[RSGPKLCD]\b)/iu', $model);
    }

    /** Okunan ad yalnız seriyse ("Actros L MP6") listedeki yazımıyla seri; değilse boş */
    public function seriesName(string $brand, string $text): string
    {
        $k = self::key($this->spelled($brand, $text));
        if ($k === '') return '';
        foreach (array_keys($this->all()[$brand] ?? []) as $m) {
            $s = $this->series($brand, (string) $m);
            if ($s !== (string) $m && self::key($s) === $k) return $s;
        }

        return '';
    }

    /** Araç dışında da yazan (dorse, firma, tabela) ya da tek başına model göstermeyen kelimeler */
    protected const LOOSE_WORDS = ['cargo', 'coach', 'super', 'premium', 'select', 'mega', 'plus', 'wide', 'high', 'line', 'aero', 'fatih', 'blackline', 'streamline'];

    /**
     * Aracın üstünde OKUNAN yazıdan marka ve model ailesi: "MAN FORTUNA" → MAN + [fortuna].
     * Yazı biçimden üstündür; karar bu aileyle çelişemez. Firma adındaki kelimeler sayılmaz ("Safir Turizm").
     *
     * @return array{brand:string, words:string[]} okunamadıysa boş
     */
    public function badge(string $text, string $company = ''): array
    {
        $seen = array_values(array_diff(self::tokens($text), self::tokens($company)));
        $brands = [];
        $words = [];
        foreach ($this->all() as $brand => $models) {
            $first = self::tokens((string) $brand)[0] ?? '';
            if ($first !== '' && in_array($first, $seen, true)) $brands[$brand] = true;
            foreach ($models as $model => $info) {
                if ($info['cat'] === '') continue;
                foreach (self::tokens((string) $model) as $w) {
                    if (ctype_digit($w) || in_array($w, self::LOOSE_WORDS, true) || !(strlen($w) >= 4 || preg_match('/^tg[aslmx]$/', $w))) continue;
                    foreach ($seen as $x) {
                        // Süslü yazıda tek harf yanlış okunabilir ("FOBTUNA")
                        if ($x === $w || (strlen($w) >= 6 && strlen($x) >= 6 && levenshtein($x, $w) === 1)) $words[$brand][$w] = true;
                    }
                }
            }
        }
        // Setra'nın model adı sayıdır ("S 516 HD"): okunan sayı öbür uzunlukları eler. "/2" gövdede yazmaz, o yüzden aranmaz
        if (preg_match('/\bS\s?([2-5]\d{2})\b/u', $text, $m) && $this->withWords('Setra', [$m[1]])) $words['Setra'][$m[1]] = true;
        // Karede başka araç da varsa iki marka okunmuş olabilir: o zaman yazı kanıt sayılmaz
        if (count($brands) > 1 || (!$brands && count($words) > 1)) return ['brand' => '', 'words' => []];
        $brand = (string) (array_key_first($brands) ?? array_key_first($words) ?? '');

        return ['brand' => $brand, 'words' => array_map('strval', array_keys($words[$brand] ?? []))];
    }

    /** Okunan kelimelerin hepsini taşıyan panel modelleri, forumda çok geçenden aza */
    public function withWords(string $brand, array $words): array
    {
        $models = $this->all()[$brand] ?? [];
        $out = array_filter(array_keys($models), fn ($m) => $models[$m]['cat'] !== '' && !array_diff($words, self::tokens((string) $m)));
        usort($out, fn ($x, $y) => $models[$y]['n'] <=> $models[$x]['n']);

        return array_map('strval', $out);
    }

    /** Modelin aks sayısı (2 | 3); kesin bilinmiyorsa null. Setra S 516 HD 3, S 516 HD/2 2 akslıdır */
    public static function axles(string $brand, string $model): ?int
    {
        if ($brand === 'Setra') {
            if (str_ends_with($model, '/2') || preg_match('/^S [45]1[15] HD$/', $model)) return 2;

            return preg_match('/HDH$|^S (516 HD|517 HD|519 HD|417 GT-HD|419 GT-HD|[45]31 DT)$/', $model) ? 3 : null;
        }
        if ($brand === 'Mercedes-Benz' && preg_match('/^(?:Travego|Tourismo) (1[57])\b/', $model, $m)) return $m[1] === '17' ? 3 : 2;

        return null;
    }

    /** "2", "2 aks" → 2; okunmadıysa ya da anlamsızsa null */
    public static function axleCount($value): ?int
    {
        return preg_match('/^\s*([23])(?!\d)/', (string) $value, $m) ? (int) $m[1] : null;
    }

    /**
     * Okunan yazının ve görünen aks sayısının bıraktığı modeller: "S 516 HD" + 2 aks → [S 516 HD/2].
     * Setra'da sayının yanındaki harfler de okunduysa (HD, HDH, GT-HD) öbürleri elenir.
     */
    public function readModels(array $badge, string $text, ?int $axles): array
    {
        if ($badge['brand'] === '' || !$badge['words']) return [];
        $models = $this->withWords($badge['brand'], $badge['words']);
        if ($badge['brand'] === 'Setra' && preg_match('/\bS\s?[2-5]\d{2}\s*(GT[\s-]?HD|HDH|HD|GT|DT)\b/iu', $text, $m)) {
            $type = self::key($m[1]);
            $models = array_values(array_filter($models, fn ($x) => self::key((string) preg_replace('~^S \d+\s*|/2$~', '', $x)) === $type));
        }
        if ($axles !== null) $models = array_values(array_filter($models, fn ($x) => (self::axles($badge['brand'], $x) ?? $axles) === $axles));

        return $models;
    }

    /** Forumdaki paylaşım sayısı */
    public function count(string $brand, string $model): int
    {
        return $this->all()[$brand][$model]['n'] ?? 0;
    }

    /**
     * Yapay zekâya verilecek liste. Beygir/tonaj seçenekleri seriye göre toplanır ("TGX (TG3): 18.430, 18.470")
     * ki bütün liste kısa kalsın. Konu biliniyorsa o konunun modelleri başta, tür biliniyorsa yalnız o tür.
     */
    public function promptText(?int $topic = null, array $brands = [], ?string $kind = null): string
    {
        $all = $brands ? array_intersect_key($this->all(), array_flip($brands)) : $this->all();
        $own = [];
        $cats = [];
        foreach ($all as $brand => $models) {
            foreach ($models as $model => $i) {
                if ($topic && in_array($topic, $i['topics'], true)) {
                    $own[$brand][] = (string) $model;
                    $cats[$i['cat']] = true;
                }
            }
        }
        $lines = [];
        foreach ($all as $brand => $models) {
            $groups = [];
            foreach ($models as $model => $i) {
                if ($cats && $i['cat'] !== '' && !isset($cats[$i['cat']])) continue;
                if (in_array($kind, ['bus', 'truck'], true) && $i['cat'] !== '' && $this->isTruck((string) $brand, (string) $model) !== ($kind === 'truck')) continue;
                $m = (string) $model;
                if (preg_match('/^(.*\S)\s+(\d[\d.]{2,})$/u', $m, $x)) $groups[$x[1]][] = $x[2];
                else $groups[$m] ??= [];
            }
            $parts = [];
            foreach ($groups as $series => $codes) $parts[] = $series . ($codes ? ': ' . implode(', ', $codes) : '');
            if ($parts) $lines[] = $brand . ' → ' . implode(' | ', $parts);
        }
        $text = '';
        if ($own) {
            $text .= "Bu konuda paylaşılan modeller (önce bunlara bak):\n";
            foreach ($own as $brand => $models) $text .= $brand . ' → ' . implode(' | ', $models) . "\n";
        }

        return $text . ($brands ? "Sitedeki modeller:\n" : "Sitedeki bütün modeller:\n") . mb_substr(implode("\n", $lines), 0, 24000) . "\n";
    }
}
