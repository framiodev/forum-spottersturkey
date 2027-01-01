<?php

namespace Framio\UploadExif\Ai;

/**
 * İki kısa bakış. İlki karenin tamamına bakar: yazılar, plaka, firma, marka, aracın karedeki yeri.
 * İkincisi yalnız o markanın tanıma kartlarıyla aracın ön yüzünü ve kapı çevresini yakından inceler.
 * Böylece bütün kartlar her fotoğrafla birlikte gitmez, küçük yazılar da okunur.
 */
class TwoLook
{
    /** İkinci bakışın kırpıldığı kopyanın ve ilk bakışa giden görselin uzun kenarı (px) */
    public const SOURCE = 2048;
    public const FIRST = 1280;

    public function __construct(
        protected VisionAnalyzer $vision,
        protected VehicleCatalog $catalog,
        protected VehicleReader $vehicles,
        protected PlaceReader $places
    ) {
    }

    /** İlk bakışın eki: künye alanlarını soran metnin sonuna gelir */
    public function first(bool $place, bool $detailed = false): string
    {
        return "\nOKUMA (uzun düşünme; gördüğünü yaz):\n"
            . "- \"badge\": ANA aracın üstündeki marka ve MODEL yazıları, tek metin: ön yüzdeki marka adı, plakanın üstündeki krom parça, ızgaranın üst çıtasındaki ve köşelerindeki, ön camın altındaki, ön kapının ve yan camın yanındaki, arka camın altındaki küçük model yazısı (FORTUNA, MARATON, TOURISMO, TRAVEGO, S 516 HD, ACTROS L, FH, R 420, TGX gibi), rozetteki sayı. Firma adını ve yandaki aracın yazısını YAZMA. Görmediğini yazma.\n"
            . "- \"brand_seen\": markayı neyle bildin: \"text\" (adını okudum), \"emblem\" (amblemini tanıdım), \"shape\" (biçiminden tahmin).\n"
            . "- \"kind\": \"bus\" (şehirlerarası ya da turizm otobüsü), \"city\" (şehir içi otobüs), \"truck\" (tır, kamyon), \"other\".\n"
            . "- \"axles\": otobüsün bir yanında görünen teker sayısı: önde 1, arkada 1 ise \"2\"; arkada ART ARDA iki teker varsa \"3\". Arka tekerler görünmüyorsa boş.\n"
            . "- \"split\": otobüsün ön camı İKİ parçalıysa (arada gövde renginde yatay çizgi, üstte tavana doğru yatan ayrı koyu cam) \"yes\"; tek parçaysa \"no\".\n"
            . "- \"model\": en olası model; \"confidence\": \"high\" yalnız model yazısını okuduysan, yoksa \"medium\" ya da \"low\".\n"
            . "- \"box\": ANA aracın çerçevesi, \"face\": o aracın yalnız ön yüzünün (arkadan çekildiyse arka yüzünün) çerçevesi. Biçim: \"ymin,xmin,ymax,xmax\", 0-1000 arası.\n"
            . "- Karede ikinci bir araç da belirgin ve öndekinin en az üçte biri büyüklükteyse \"brand2\" ve \"model2\"; değilse boş.\n"
            . ($place ? $this->places->brief($detailed) : '');
    }

    /** Künye alanları olmadan ilk bakış (sınama) */
    public function alone(): string
    {
        return "Türkiye'de çekilmiş ulaşım fotoğrafındaki ANA aracı incele. Yalnız JSON döndür; alanlar: company, plate, brand, model, subject (vehicle | person | interior | detail | other) ve aşağıdakiler.\n" . $this->first(true);
    }

    /** Araç için yakından bakmak gerekiyor mu? Yazıdan tek modele inildiyse ya da kartı olmayan araçsa gerekmez. */
    public function needsVehicle(array $first, string $company = ''): bool
    {
        $subject = strtolower((string) ($first['subject'] ?? 'vehicle'));
        if (in_array($subject, ['person', 'interior'], true) || (empty($first['brand']) && empty($first['model']) && empty($first['box']))) return false;
        $kind = $this->kind($first);
        if ($kind === 'other') return false;
        if (!empty($first['brand2'])) return true;
        $r = $this->catalog->resolve($first['brand'] ?? '', $first['model'] ?? '');
        $badge = $this->catalog->badge((string) ($first['badge'] ?? ''), $company);
        $high = strtolower((string) ($first['confidence'] ?? '')) === 'high';
        if ($this->split($first) && $kind === 'bus' && $badge['brand'] !== 'Neoplan') return true;
        if ($badge['words'] && $high && $r['brand'] === $badge['brand'] && $r['model'] !== '' && $this->catalog->withWords($badge['brand'], $badge['words']) === [$r['model']]) return false;
        // Setra'da okunan ad ve aks sayısı tek modele iniyorsa ikinci soru harcanmaz
        if ($badge['brand'] === 'Setra' && ($axles = VehicleCatalog::axleCount($first['axles'] ?? '')) && count($this->catalog->readModels($badge, (string) $first['badge'], $axles)) === 1) return false;
        // Şehir içi araçların kartı yok: listede karşılığı bulunduysa yeter
        if ($kind === 'city') return $r['known'] && $r['model'] === '' && $r['options'];

        return true;
    }

    /**
     * İkinci bakış.
     *
     * @param array{vehicle:bool, place:bool, detailed?:bool, topic?:int|null, cues?:string, city?:string} $need
     * @param array $candidates birinci projenin modelleri; yedekler burada eklenir
     * @param bool  $test sınama: liste olduğu gibi kullanılır
     * @return array yapay zekânın yanıtı; yanıt gelmezse boş
     */
    public function second(\GuzzleHttp\Client $client, array $candidates, string $bytes, array $first, array $need, float $timeout = 6, bool $test = false): array
    {
        $ask = function (array $n, string $use) use ($client, $candidates, $bytes, $first, $timeout, $test) {
            $shots = $this->shots($bytes, $first, $n['vehicle'], $n['place']);

            return $shots ? $this->vision->askFast($client, $test ? $candidates : $this->vision->withBackup($candidates, $use), '', '', $this->prompt($first, $n), $timeout, 'low', $shots) : null;
        };
        try {
            // Çekim yerine ayrılmış proje varsa iki soru aynı anda, ayrı projelere gider
            if (!$test && $need['vehicle'] && $need['place'] && $this->vision->hasDedicated('place')) {
                $r = array_map(fn ($s) => $s['value'] ?? [], \GuzzleHttp\Promise\Utils::settle(array_filter([
                    'vehicle' => $ask(['place' => false] + $need, 'vehicle'),
                    'place' => $ask(['vehicle' => false] + $need, 'place'),
                ]))->wait());
                $place = $r['place'] ?? [];
                $where = array_intersect_key($place, array_flip(['signs', 'city', 'place', 'evidence', 'location_confidence']));

                return ($where ? $where + ['_place_model' => (string) ($place['_model'] ?? '')] : []) + ($r['vehicle'] ?? []);
            }
            $one = $ask($need, $need['vehicle'] ? 'vehicle' : 'place');

            return $one ? ($one->wait() ?: []) : [];
        } catch (\Throwable $e) {
            return [];
        }
    }

    public function prompt(array $first, array $need): string
    {
        $text = "Türkiye'de çekilmiş bir ulaşım fotoğrafına yakından bakıyorsun. Görsellerin adı üstünde yazıyor; hepsi AYNI fotoğrafın parçası.\n";
        $json = [];
        if ($need['vehicle']) {
            $brands = array_values(array_filter([$this->brandOf($first), $this->catalog->matchBrand($first['brand2'] ?? '')]));
            // Marka okunmadıysa (ya da karışmayan bir amblem görülmediyse) başka markaların kartları da gider: yanlış marka
            // ikinci bakışı kendi kartlarına hapsetmesin. İki parçalı ön cam Neoplan'dır, başka marka denmişse yine hepsi gider
            $read = $this->catalog->badge((string) ($first['badge'] ?? ''), (string) ($first['company'] ?? ''))['brand'];
            $clear = ($first['brand_seen'] ?? '') === 'emblem' && in_array($brands[0] ?? '', VehicleReader::CLEAR_EMBLEMS, true);
            if (($read === '' && !$clear) || ($this->split($first) && $read !== 'Neoplan' && $this->kind($first) === 'bus')) $brands = [];
            $text .= 'İlk bakışta: ' . trim(($first['brand'] ?? '') . ' ' . ($first['model'] ?? '')) . (empty($first['badge']) ? '' : ', okunan yazı "' . $first['badge'] . '"') . ". Buna bağlı kalma.\n"
                . $this->vehicles->rules($need['topic'] ?? null, $this->kind($first), $brands) . ($need['cues'] ?? '');
            $json = ['"seen": "gördüğün ayırt edici ayrıntılar, en çok 15 kelime"', '"badge": ""', '"brand": ""', '"brand_seen": "text|emblem|shape"', '"axles": "bir yanda görünen teker sayısı: 2; arkada art arda iki teker varsa 3; görünmüyorsa boş"', '"model": ""', '"confidence": "high|medium|low"', '"others": ""'];
            if (!empty($first['brand2'])) {
                $text .= "İkinci araç da soruluyor (ilk bakışta {$first['brand2']} " . ($first['model2'] ?? '') . "): \"brand2\", \"model2\", \"confidence2\". Tam görselde küçük ya da belirsizse boş bırak.\n";
                array_push($json, '"brand2": ""', '"model2": ""', '"confidence2": "high|medium|low"');
            }
        }
        if ($need['place']) {
            $text .= $this->places->cards((string) ($need['city'] ?? ''), $need['detailed'] ?? false);
            array_push($json, '"signs": ""', '"city": "il"', '"place": ""', '"evidence": "sign|landmark|guess"', '"location_confidence": "high|medium|low"');
        }

        return $text . 'Yalnız şu JSON\'u döndür: {' . implode(', ', $json) . '}';
    }

    protected function split(array $first): bool
    {
        return strtolower((string) ($first['split'] ?? '')) === 'yes';
    }

    /** bus | city | truck | other */
    public function kind(array $first): string
    {
        $k = strtolower((string) ($first['kind'] ?? ''));
        if (in_array($k, ['bus', 'city', 'truck', 'other'], true)) return $k;

        return $this->catalog->isTruck((string) $this->brandOf($first), (string) ($first['model'] ?? '')) ? 'truck' : 'bus';
    }

    protected function brandOf(array $first): ?string
    {
        return $this->catalog->badge((string) ($first['badge'] ?? ''))['brand'] ?: $this->catalog->matchBrand($first['brand'] ?? '');
    }

    /** "ymin,xmin,ymax,xmax" (0-1000) → [x0, y0, x1, y1] (0-1); anlamsızsa null */
    public static function box($text): ?array
    {
        if (!preg_match_all('/\d+(?:\.\d+)?/', (string) $text, $m) || count($m[0]) !== 4) return null;
        [$y0, $x0, $y1, $x1] = array_map(fn ($v) => min(1.0, (float) $v / 1000), $m[0]);

        return $x1 - $x0 >= 0.04 && $y1 - $y0 >= 0.04 ? [$x0, $y0, $x1, $y1] : null;
    }

    /**
     * Yakından bakılacak parçalar. Kırpma yalnız yapay zekâya giden kopyadadır.
     *
     * @return array<int,array{label:string,b64:string,mime:string}>
     */
    public function shots(string $bytes, array $first, bool $vehicle, bool $place): array
    {
        $img = function_exists('imagecreatefromstring') ? @imagecreatefromstring($bytes) : false;
        if (!$img) return [];
        $box = self::box($first['box'] ?? '');
        $face = self::box($first['face'] ?? '');
        $out = [];
        $cut = function (string $label, array $r, int $max) use ($img, &$out) {
            $W = imagesx($img);
            $H = imagesy($img);
            $x = (int) round(max(0, $r[0]) * $W);
            $y = (int) round(max(0, $r[1]) * $H);
            $w = min($W, (int) round(min(1, $r[2]) * $W)) - $x;
            $h = min($H, (int) round(min(1, $r[3]) * $H)) - $y;
            if ($w < 40 || $h < 40) return;
            // Küçük parça büyütülür (en çok iki kat): harfler daha rahat okunur
            $s = min(2, $max / max($w, $h));
            $to = imagecreatetruecolor(max(1, (int) round($w * $s)), max(1, (int) round($h * $s)));
            imagecopyresampled($to, $img, 0, 0, $x, $y, imagesx($to), imagesy($to), $w, $h);
            ob_start();
            imagejpeg($to, null, 85);
            $out[] = ['label' => $label, 'b64' => base64_encode((string) ob_get_clean()), 'mime' => 'image/jpeg'];
        };
        // Yer için arka plan gerekir; yalnız araç soruluyorsa aracın bütünü yeter
        $cut($place || !$box ? 'Fotoğrafın tamamı' : 'Aracın tamamı', $place || !$box ? [0, 0, 1, 1] : [$box[0] - 0.02, $box[1] - 0.02, $box[2] + 0.02, $box[3] + 0.02], 1280);
        if ($vehicle && $box) {
            $w = $box[2] - $box[0];
            // Ön yüz çerçevesi araçla örtüşmüyorsa kullanılmaz
            if ($face && ($face[2] <= $box[0] || $face[0] >= $box[2])) $face = null;
            if ($face) $cut('Ön ya da arka yüz, yakından', [$face[0] - 0.01, $face[1] - 0.01, $face[2] + 0.01, $face[3] + 0.02], 1024);
            if ($face && $face[2] - $face[0] < $w * 0.8) {
                // Kapı ve yan camın başı: ön yüzün hemen yanındaki, araç boyunun yarısı kadar parça
                $right = ($face[0] + $face[2]) / 2 > ($box[0] + $box[2]) / 2;
                $edge = $right ? $face[0] : $face[2];
                $x = $right ? [$edge - $w * 0.45, $edge + $w * 0.08] : [$edge - $w * 0.08, $edge + $w * 0.45];
                $cut('Ön kapı ve yan camın başı, yakından', [max($box[0], $x[0]), $box[1] - 0.01, min($box[2], $x[1]), $box[3] + 0.01], 1280);
            }
        }

        return $out;
    }
}
