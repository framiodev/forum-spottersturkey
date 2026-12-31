<?php

namespace Framio\UploadExif\Ai;

use Carbon\Carbon;
use Framio\UploadExif\Helpers\LocationGeocoder;
use Framio\UploadExif\Helpers\NameList;
use Illuminate\Database\ConnectionInterface;

/**
 * Fotoğraflara kendiliğinden konum: yapay zekâya soru göndermez.
 *   1. Künyesinde belirli bir yer yazan fotoğraf o yere pinlenir.
 *   2. Yeri yazmayan fotoğrafın arka planı, yeri belli fotoğraflarla karşılaştırılır (sahne parmak izi).
 *      Aynı yeri gösteren en az iki ayrı gönderi varsa pinlenir, tek benzerlik varsa panelde onaya düşer.
 * Üyenin elle koyduğu ve fotoğrafın GPS'inden gelen pinlere dokunulmaz.
 */
class AutoPin
{
    public const TABLE = 'framio_photo_pins';
    /** Bu kaynaklardaki pinler korunur */
    protected const FIXED = ['manual', 'exif'];

    public function __construct(
        protected ConnectionInterface $db,
        protected PlaceReader $places,
        protected VisionSimilarity $similarity,
        protected NameList $names
    ) {
    }

    public function ready(): bool
    {
        return $this->db->getSchemaBuilder()->hasTable(self::TABLE) && $this->db->getSchemaBuilder()->hasColumn('framio_media_images', 'latitude');
    }

    /** Fotoğraflara bakılarak hazırlanmış ilk öneriler (resources/data/yer-onerileri.json); hepsi onay bekler */
    public static function seed(ConnectionInterface $db): int
    {
        $schema = $db->getSchemaBuilder();
        if (!$schema->hasTable('framio_seo_entities') || !$schema->hasTable('framio_media_images')) return 0;
        $list = json_decode((string) @file_get_contents(__DIR__ . '/../../resources/data/yer-onerileri.json'), true) ?: [];
        $n = 0;
        foreach ($list as $place => $posts) {
            // Yalnız ili yazılmış künyeler; üye yeri yazdıysa öneriye gerek yok
            $told = $db->table('framio_seo_entities')->where('type', 'place')->whereIn('post_id', $posts)->pluck('post_id')->all();
            $rows = $db->table('framio_seo_entities')->whereIn('post_id', array_diff($posts, $told) ?: [0])->whereNotNull('image_url')->distinct()->get(['post_id', 'image_url']);
            foreach ($rows as $r) {
                $id = $db->table('framio_media_images')->whereIn('path', array_unique([$r->image_url, rawurldecode($r->image_url)]))->value('id');
                $n += $db->table(self::TABLE)->insertOrIgnore([
                    'image_hash' => self::hash($r->image_url), 'image_url' => mb_substr($r->image_url, 0, 500), 'image_id' => $id, 'post_id' => $r->post_id, 'place' => $place, 'status' => 'pending',
                    'reason' => 'Fotoğrafa bakılarak tanındı', 'score' => 1, 'created_at' => Carbon::now(),
                ]);
            }
        }

        return $n;
    }

    protected static function hash(string $url): string
    {
        return sha1(rawurldecode($url));
    }

    /** Belirli yerin koordinatı; il ya da ilçe merkezi pin sayılmaz */
    public function coords(string $place): ?array
    {
        static $known = [];
        if (array_key_exists($place, $known)) return $known[$place];
        if ($hit = $this->places->coordsOf($place)) return $known[$place] = $hit;
        $geo = LocationGeocoder::geocode($place, true);
        $ok = $geo && !LocationGeocoder::isGenericCityCenter((float) $geo['lat'], (float) $geo['lon']);

        return $known[$place] = $ok ? [round((float) $geo['lat'], 6), round((float) $geo['lon'], 6)] : null;
    }

    /**
     * @return array{told:int, matched:int, pending:int}
     */
    public function run(int $limit = 500): array
    {
        $out = ['told' => 0, 'matched' => 0, 'pending' => 0];
        if (!$this->ready()) return $out;
        $images = [];
        foreach ($this->db->table('framio_media_images')->get(['id', 'path', 'latitude', 'location_source', 'location_name']) as $i) $images[rawurldecode((string) $i->path)] = $i;
        $decided = $this->db->table(self::TABLE)->pluck('status', 'image_hash')->all();

        // Yeri belli fotoğraflar: künyede yazan ve onaylanmış olanlar
        $labels = $this->labels();
        foreach ($labels as $path => $l) {
            if ($out['told'] >= $limit) break;
            $img = $images[$path] ?? null;
            if (!$img) continue;
            if ($img->latitude !== null && $img->location_source !== 'kunye') continue;
            if ($c = $this->coords($l['place'])) {
                $this->pin((int) $img->id, $l['place'], $c, 'scene');
                $out['told']++;
            }
        }

        if (!$this->db->getSchemaBuilder()->hasTable(VisionSimilarity::TABLE)) return $out;
        $vec = [];
        $post = [];
        $city = $this->db->table('framio_seo_entities')->where('type', 'city')->whereNotNull('image_url')->pluck('name', 'image_url')->all();
        foreach ($this->db->table(VisionSimilarity::TABLE)->whereNotNull('scene_vec')->select('post_id', 'image_url', 'scene_vec')->cursor() as $r) {
            $p = rawurldecode((string) $r->image_url);
            $vec[$p] = $this->similarity->unpack($r->scene_vec);
            $post[$p] = (int) $r->post_id;
        }
        $c2 = [];
        foreach ($city as $u => $n) $c2[rawurldecode((string) $u)] = $n;

        $done = 0;
        foreach ($vec as $path => $v) {
            $img = $images[$path] ?? null;
            if (!$img || isset($labels[$path]) || isset($decided[self::hash($path)]) || in_array($img->location_source, self::FIXED, true)) continue;
            if ($done++ >= $limit) break;
            $votes = [];
            foreach ($labels as $q => $l) {
                if (!isset($vec[$q]) || $post[$q] === $post[$path]) continue;
                // Künyede başka bir il yazıyorsa o yer olamaz
                if (isset($c2[$path], $l['city']) && NameList::fold($c2[$path]) !== NameList::fold($l['city'])) continue;
                $s = 0.0;
                foreach ($v as $i => $x) $s += $x * ($vec[$q][$i] ?? 0);
                if ($s < 0.88) continue;
                $votes[$l['place']][$post[$q]] = max($votes[$l['place']][$post[$q]] ?? 0, $s);
            }
            if (!$votes) continue;
            uasort($votes, fn ($a, $b) => [count($b), max($b)] <=> [count($a), max($a)]);
            $place = (string) array_key_first($votes);
            $hits = $votes[$place];
            $rival = count($votes) > 1 ? count(array_values($votes)[1]) : 0;
            $strong = count(array_filter($hits, fn ($s) => $s >= 0.91));
            $sure = $strong >= 2 && $strong > $rival && ($c = $this->coords($place));
            $this->db->table(self::TABLE)->insertOrIgnore([
                'image_hash' => self::hash($path), 'image_url' => mb_substr((string) $img->path, 0, 500), 'image_id' => $img->id, 'post_id' => $post[$path], 'place' => $place, 'status' => $sure ? 'done' : 'pending',
                'reason' => count($hits) . ' gönderinin arka planına benziyor', 'score' => round(max($hits), 3), 'created_at' => Carbon::now(),
            ]);
            if ($sure) {
                $this->pin((int) $img->id, $place, $c, 'scene');
                $out['matched']++;
            } else {
                $out['pending']++;
            }
        }

        return $out;
    }

    /** yol => ['place' => 'Antalya Otogarı', 'city' => 'Antalya'] */
    protected function labels(): array
    {
        $out = [];
        $wide = $this->db->getSchemaBuilder()->hasTable(NameList::TABLE)
            ? $this->db->table(NameList::TABLE)->where('type', 'place')->whereIn('kind', ['il', 'ilce', 'otoyol'])->pluck('id', 'fold')->all() : [];
        $rows = $this->db->table('framio_seo_entities')->whereIn('type', ['place', 'city'])->whereNotNull('image_url')->get(['type', 'name', 'image_url']);
        $by = [];
        foreach ($rows as $r) $by[rawurldecode((string) $r->image_url)][$r->type] ??= $r->name;
        foreach ($by as $path => $d) {
            if (empty($d['place']) || empty($d['city'])) continue;
            $place = $this->places->canonical($d['city'], $d['place']) ?: $d['place'] . ' - ' . $d['city'];
            // İlçe ve otoyol tek bir nokta değildir
            if (isset($wide[NameList::fold($place)]) || preg_match('/^O-?\d+/', $place)) continue;
            $out[$path] = ['place' => $place, 'city' => $d['city']];
        }
        foreach ($this->db->table(self::TABLE)->where('status', 'done')->get(['image_url', 'place']) as $r) {
            $path = rawurldecode((string) $r->image_url);
            $out[$path] ??= ['place' => $r->place] + (isset($by[$path]['city']) ? ['city' => $by[$path]['city']] : []);
        }

        return $out;
    }

    /** Onay bekleyenleri işler. $place verilirse yer düzeltilerek onaylanır. */
    public function decide(array $ids, bool $approve, ?string $place = null): int
    {
        $n = 0;
        foreach ($this->db->table(self::TABLE)->whereIn('id', $ids)->where('status', 'pending')->get() as $r) {
            if ($approve) {
                $name = trim((string) $place) !== '' ? trim((string) $place) : $r->place;
                $c = $this->coords($name);
                if (!$c && !$this->names->isVenue($name)) continue;
                if ($c && $r->image_id) {
                    $source = $this->db->table('framio_media_images')->where('id', $r->image_id)->value('location_source');
                    if (!in_array($source, self::FIXED, true)) $this->pin((int) $r->image_id, $name, $c, 'scene');
                }
                $this->db->table(self::TABLE)->where('id', $r->id)->update(['status' => 'done', 'place' => mb_substr($name, 0, 160)]);
            } else {
                $this->db->table(self::TABLE)->where('id', $r->id)->update(['status' => 'rejected']);
            }
            $n++;
        }

        return $n;
    }

    protected function pin(int $imageId, string $place, array $c, string $source): void
    {
        $this->db->table('framio_media_images')->where('id', $imageId)->update([
            'latitude' => $c[0], 'longitude' => $c[1], 'location_name' => mb_substr($place, 0, 190), 'location_source' => $source,
        ]);
    }
}
