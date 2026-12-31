<?php

namespace Framio\UploadExif\Helpers;

use Illuminate\Contracts\Cache\Repository as Cache;
use Illuminate\Database\ConnectionInterface;

/**
 * Künyede yazarken önerilen firma ve çekim yeri adları: paneldeki liste ile forumda daha önce yazılmış adlar birlikte.
 * Liste bağlayıcı değildir; listede olmayan ad da yazılabilir ve paylaşılınca kendiliğinden önerilere girer.
 */
class NameList
{
    public const TABLE = 'framio_media_names';
    public const KINDS = [
        'company' => ['bus' => 'Otobüs ve turizm', 'truck' => 'Nakliyat ve diğer'],
        'place' => ['il' => 'İl', 'ilce' => 'İlçe', 'otoyol' => 'Otoyol', 'terminal' => 'Otogar ve terminal', 'tesis' => 'Dinlenme tesisi', 'bayi' => 'Bayi ve servis', 'nokta' => 'Fabrika, TIR parkı ve diğer'],
        // Şehir içi araçların künyesi: yalnız seçilen ilin yerleri önerilir
        'cityplace' => ['semt' => 'Semt', 'istasyon' => 'İstasyon ve durak', 'iskele' => 'İskele', 'meydan' => 'Meydan ve cadde', 'garaj' => 'Garaj ve aktarma'],
    ];
    protected const ENTITIES = 'framio_seo_entities';
    protected const CACHE = 'framio_media_names_';
    protected const MINUTES = 10;

    public function __construct(protected ConnectionInterface $db, protected Cache $cache)
    {
    }

    public static function fold(string $name): string
    {
        return mb_substr(LocationGeocoder::normalize($name), 0, 160);
    }

    /**
     * Pakette gelen hazır listeyi ekler; var olan kayıtlara dokunmaz.
     *
     * @return int eklenen kayıt sayısı
     */
    public static function seed(ConnectionInterface $db, ?string $type = null): int
    {
        $read = fn (string $file) => json_decode((string) file_get_contents(__DIR__ . '/../../resources/data/' . $file), true) ?: [];
        $rows = [];
        $add = function (string $t, string $kind, string $name, ?string $note = null) use (&$rows) {
            $rows[$t . '|' . self::fold($name)] = ['type' => $t, 'kind' => $kind, 'name' => $name, 'fold' => self::fold($name), 'note' => $note, 'short' => false];
        };
        if ($type === null || $type === 'company') {
            foreach ($read('firmalar.json') as $kind => $names) {
                foreach ($names as $name) $add('company', $kind, $name);
            }
        }
        if ($type === null || $type === 'place') {
            $places = $read('yerler.json');
            $central = $places['merkez'] ?? [];
            unset($places['merkez']);
            foreach ($places as $kind => $names) {
                foreach ($names as $n) is_array($n) ? $add('place', $kind, $n[0], $n[1] ?: null) : $add('place', $kind, $n);
            }
            foreach ($central as $name) $rows['place|' . self::fold($name)]['short'] = true;
        }
        if ($type === null || $type === 'cityplace') {
            foreach ($read('sehir-ici.json') as $kind => $names) {
                foreach ($names as $n) is_array($n) ? $add('cityplace', $kind, $n[0], $n[1]) : $add('cityplace', $kind, $n);
            }
        }

        $added = 0;
        foreach (array_chunk(array_values($rows), 400) as $chunk) {
            $added += $db->table(self::TABLE)->insertOrIgnore($chunk);
        }

        return $added;
    }

    /**
     * Öneriler: [ad, açıklama, kaç gönderide geçtiği, künyede yalnız il mi, il/ilçe mi]. En çok kullanılan başta.
     *
     * @return array<int, array{0:string, 1:string, 2:int, 3:int, 4:int}>
     */
    public function suggestions(string $type): array
    {
        // Dosyalar yüklenmiş ama tablo henüz kurulmamış olabilir (migrate): öneri yok, künye ve yapay zekâ çalışır
        if (!$this->db->getSchemaBuilder()->hasTable(self::TABLE)) return [];

        return $this->cache->remember($this->key($type), self::MINUTES * 60, function () use ($type) {
            $used = $this->used($type);
            $out = [];
            $hidden = [];
            $provinces = [];
            foreach ($this->db->table(self::TABLE)->where('type', $type)->get(['name', 'fold', 'note', 'hidden', 'kind', 'short']) as $r) {
                if ($r->hidden) $hidden[$r->fold] = true;
                else $out[$r->fold] = [$r->name, (string) $r->note, $used[$r->fold][1] ?? 0, (int) $r->short, (int) in_array($r->kind, ['il', 'ilce'], true)];
                if ($r->kind === 'il') $provinces[$r->fold] = 3;
            }
            $common = array_keys(array_filter($used, fn ($u) => $u[1] > 1));
            foreach ($used as $fold => [$name, $count]) {
                if (isset($out[$fold]) || isset($hidden[$fold])) continue;
                // Tek gönderide geçen ve sık yazılan bir ada çok benzeyen yazım büyük olasılıkla yazım hatasıdır
                if ($count === 1 && $this->looksLikeTypo((string) $fold, $common)) continue;
                $out[$fold] = [$name, '', $count, 0, 0];
            }
            // Az kullanılan adlar arasında il, ilçelerinden önce gelir
            uksort($out, fn ($a, $b) => $out[$b][2] + ($provinces[$b] ?? 0) <=> $out[$a][2] + ($provinces[$a] ?? 0));

            return array_values($out);
        });
    }

    /**
     * Bir ilin şehir içi çekim yerleri (biçim suggestions ile aynı): şehir içi liste, ilin ilçeleri ve terminalleri,
     * forumda o il için yazılmış yerler. Künyeye olduğu gibi yazılır ("Kadıköy - İstanbul").
     */
    public function cityPlaces(string $city): array
    {
        $tail = ' ' . self::fold($city);
        if ($tail === ' ' || !$this->db->getSchemaBuilder()->hasTable(self::TABLE)) return [];
        if (!$this->db->table(self::TABLE)->where('type', 'place')->where('kind', 'il')->where('fold', trim($tail))->exists()) return [];

        return $this->cache->remember($this->key('city_' . trim($tail)), self::MINUTES * 60, function () use ($tail) {
            $used = $this->used('place');
            $hidden = [];
            $out = [];
            $rows = $this->db->table(self::TABLE)->where('fold', 'like', '%' . $tail)
                ->where(fn ($q) => $q->where('type', 'cityplace')->orWhere(fn ($p) => $p->where('type', 'place')->whereIn('kind', ['ilce', 'terminal', 'nokta'])))
                ->orderBy('fold')->get(['name', 'fold', 'note', 'hidden']);
            foreach ($rows as $r) {
                if ($r->hidden) $hidden[$r->fold] = true;
                else $out[$r->fold] ??= [$r->name, (string) $r->note, $used[$r->fold][1] ?? 0, 0, 0];
            }
            foreach ($used as $fold => [$name, $count]) {
                if (str_ends_with((string) $fold, $tail) && !isset($out[$fold]) && !isset($hidden[$fold])) $out[$fold] = [$name, '', $count, 0, 0];
            }
            // Çok kullanılan önce; eşitse kısa ad (Kadıköy, sonra Kadıköy İskelesi)
            uasort($out, fn ($a, $b) => $b[2] <=> $a[2] ?: mb_strlen($a[0]) <=> mb_strlen($b[0]));

            return array_values($out);
        });
    }

    /** Yapay zekânın bulduğu semt ya da istasyon, ilin listesindeki yazımıyla; tanınmıyorsa "Yer - İl" */
    public function cityPlace(string $city, string $place): string
    {
        $fold = self::fold($place);
        $tail = ' ' . self::fold($city);
        if ($fold === '' || $fold === trim($tail)) return $city;
        $starts = [];
        foreach ($this->cityPlaces($city) as $s) {
            $name = substr(self::fold($s[0]), 0, -strlen($tail));
            if ($name === $fold || $name . $tail === $fold) return $s[0];
            if (str_starts_with($name, $fold . ' ')) $starts[] = $s[0];
        }
        if (count($starts) === 1) return $starts[0];

        return str_contains(' ' . $fold . ' ', $tail . ' ') ? $place : $place . ' - ' . $city;
    }

    /**
     * Künyeye yazılacak çekim yeri. Merkez ilçe ve şehir içi noktada yalnız il, uzak ilçe ve bilinen tesiste
     * "Polatlı - Ankara"; ipuçlarının hiçbiri tanınmıyorsa il.
     *
     * @param string[] $hints yer adı adayları, en belirgin olandan başlayarak (tesis, semt, ilçe)
     */
    public function place(?string $city, array $hints): string
    {
        $city = trim((string) $city);
        $known = [];
        foreach ($this->suggestions('place') as $s) $known[self::fold($s[0])] = $s;

        foreach ($hints as $hint) {
            if (preg_match('/^\s*(O)\s*-?\s*(\d{1,2})\b/iu', (string) $hint, $m) && isset($known['o ' . $m[2]])) return $known['o ' . $m[2]][0];
        }
        if ($city === '') return '';

        foreach ($hints as $hint) {
            // "Polatlı Otogarı", "Kızılay, Çankaya": önce tamamı, sonra parçaları, sonra içinde geçen ilçe
            foreach (array_merge([$hint], preg_split('/\s*[,\/|]\s*|\s+[-–]\s+/u', (string) $hint)) as $part) {
                if (self::fold($part) === '' || self::fold($part) === self::fold($city)) continue;
                $hit = $known[self::fold($part . ' ' . $city)] ?? null;
                // Adında ili geçen yerler il yazılmadan kayıtlıdır ("Antalya Otogarı")
                if (!$hit && str_contains(' ' . self::fold($part) . ' ', ' ' . self::fold($city) . ' ')) $hit = $known[self::fold($part)] ?? null;
                if ($hit) return $hit[3] ? $city : $hit[0];
            }
            $text = ' ' . self::fold((string) $hint) . ' ';
            $tail = ' ' . self::fold($city);
            foreach ($known as $fold => $s) {
                if (!$s[4] || !str_ends_with((string) $fold, $tail)) continue;
                $district = substr((string) $fold, 0, -strlen($tail));
                if ($district !== '' && str_contains($text, ' ' . $district . ' ')) return $s[3] ? $city : $s[0];
            }
        }

        return $city;
    }

    /**
     * Yapay zekânın okuduğu firma adını listedeki yazıma bağlar ("TOKAT YILDIZI" → "Tokat Yıldızı Seyahat").
     * Emin olunamayan ad değiştirilmez.
     */
    /** Otogar, tesis, bayi gibi tek bir noktayı gösteren kayıtlı yer mi? */
    public function isVenue(string $name): bool
    {
        return $this->db->getSchemaBuilder()->hasTable(self::TABLE)
            && $this->db->table(self::TABLE)->where('type', 'place')->whereIn('kind', ['terminal', 'tesis', 'bayi', 'nokta'])->where('fold', self::fold($name))->exists();
    }

    public function company(string $name): string
    {
        // Ünvan eki künyeye yazılmaz
        $name = trim((string) preg_replace('/\s+(A\.?\s?Ş\.?|LTD\.?.*|SAN\.?\s+(VE\s+)?T[İI]C.*)$/iu', '', $name));
        $fold = self::fold($name);
        if ($fold === '') return $name;
        $bare = fn (string $f) => trim(preg_replace('/\b(turizm|seyahat|tur|tasimacilik|nakliyat|nakliye|lojistik|uluslararasi|ltd|sti|as|san|tic|ve)\b/', '', $f));
        $squeeze = fn (string $f) => preg_replace('/\s+/', ' ', $f);
        $core = $squeeze($bare($fold));

        $same = [];
        $near = [];
        $others = false;
        foreach ($this->suggestions('company') as $s) {
            $f = self::fold($s[0]);
            if ($f === $fold) return $s[0];
            if (strlen($core) >= 4 && $squeeze($bare($f)) === $core) $same[] = $s;
            elseif (strlen($fold) >= 9 && abs(strlen($f) - strlen($fold)) <= 2 && levenshtein($f, $fold) <= (strlen($fold) >= 15 ? 2 : 1)) $near[] = $s[0];
            if ($s[2] && str_contains(" $f ", " $core ") && $squeeze($bare($f)) !== $core) $others = true;
        }
        // Yalnız çekirdek ad okunmuşsa ("VARAN") forumda en çok yazılan biçim; tür de okunmuşsa ("X Lojistik") dokunulmaz
        // ("Uludağ": forumda kullanılan firma "Balıkesir Uludağ" ise listedeki "Uludağ Turizm" tahmin edilmez)
        if ($same && $core === $fold && ($same[0][2] || !$others)) return $same[0][0];

        return count($near) === 1 ? $near[0] : $name;
    }

    /** Forumda yazılmış ama listede olmayan adlar (panel) */
    public function unlisted(string $type): array
    {
        // Şehir içi künyelerdeki yerler "Çekim yerleri" altında görünür
        if ($type === 'cityplace') return [];
        $listed = $this->db->table(self::TABLE)->where('type', $type)->pluck('fold')->flip()->all();
        $out = [];
        foreach ($this->used($type) as $fold => [$name, $count]) {
            if (!isset($listed[$fold])) $out[] = ['name' => $name, 'count' => $count];
        }

        return $out;
    }

    /** @return array<string, int> fold → gönderi sayısı */
    public function counts(string $type): array
    {
        return array_map(fn ($u) => $u[1], $this->used($type));
    }

    public function forget(): void
    {
        // İl başına ayrı kayıt tutulduğu için tek tek silmek yerine sürüm değişir
        $this->cache->forever(self::CACHE . 'v', uniqid());
    }

    protected function key(string $part): string
    {
        return self::CACHE . $this->cache->get(self::CACHE . 'v', '0') . '_' . $part;
    }

    /**
     * Gönderilerin künyelerinde geçen adlar (SEO paketinin künye dizininden).
     *
     * @return array<string, array{0:string, 1:int}> fold → [en çok kullanılan yazım, gönderi sayısı]
     */
    protected function used(string $type): array
    {
        try {
            if (!$this->db->getSchemaBuilder()->hasTable(self::ENTITIES)) return [];
            $rows = $type === 'company' ? $this->companies() : $this->places();
        } catch (\Throwable $e) {
            return [];
        }

        $out = [];
        foreach ($rows as [$name, $count]) {
            $fold = self::fold($name);
            if (strlen($fold) < 2) continue;
            // Satırlar sayıya göre sıralı gelir: ilk yazım en yaygın olandır
            if (isset($out[$fold])) $out[$fold][1] += $count;
            else $out[$fold] = [$name, $count];
        }

        return $out;
    }

    protected function companies(): array
    {
        return $this->db->table(self::ENTITIES)->where('type', 'company')
            // "A & B": iki firmanın birlikte yazıldığı künyeler ayrı firma değildir
            ->where('name', 'not like', '% & %')
            ->groupBy('name')->selectRaw('name, count(distinct post_id) as n')->orderByDesc('n')
            ->get()->map(fn ($r) => [$r->name, (int) $r->n])->all();
    }

    /** "Bucak" + "Burdur" → "Bucak - Burdur"; yalnız il yazılan künyeler ilin kendisine sayılır */
    protected function places(): array
    {
        $posts = [];
        foreach ($this->db->table(self::ENTITIES)->whereIn('type', ['city', 'place'])->distinct()->get(['post_id', 'type', 'name']) as $r) {
            $posts[$r->post_id][$r->type][] = $r->name;
        }
        $n = [];
        foreach ($posts as $p) {
            $cities = $p['city'] ?? [];
            $places = $p['place'] ?? [];
            if (!$places) $names = $cities;
            elseif (count($cities) > 1) continue; // hangi yerin hangi ilde olduğu bilinmiyor
            else $names = array_map(fn ($x) => $cities && mb_stripos($x, $cities[0]) === false ? $x . ' - ' . $cities[0] : $x, $places);
            foreach ($names as $name) $n[$name] = ($n[$name] ?? 0) + 1;
        }
        arsort($n);

        return array_map(null, array_map('strval', array_keys($n)), array_values($n));
    }

    protected function looksLikeTypo(string $fold, array $known): bool
    {
        $len = strlen($fold);
        if ($len < 15) return false; // kısa adlar birbirine doğal olarak benzer ("Tan Turizm", "Ben Turizm")
        foreach ($known as $k) {
            $k = (string) $k;
            if ($k !== $fold && abs(strlen($k) - $len) <= 2 && levenshtein($k, $fold) <= 2) return true;
        }

        return false;
    }
}
