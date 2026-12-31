<?php

namespace Framio\UploadExif\Ai;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use GuzzleHttp\Client;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Promise\PromiseInterface;
use Illuminate\Contracts\Cache\Repository as Cache;
use Illuminate\Database\ConnectionInterface;

/**
 * Çekim yeri tespiti. Kaynaklar güvenilirlik sırasıyla:
 *   1. Fotoğrafın GPS koordinatı (EXIF) → ters adres (OpenStreetMap Nominatim)
 *   2. Aynı kullanıcının aynı çekim oturumu (±4 saat) künyelerindeki yer
 *   3. Arka planı benzeyen geçmiş fotoğrafın yeri (görsel benzerlik)
 *   4. Yapay zekanın tahmini (yalnızca yüksek/orta güven)
 *
 * Biçim: varsayılan yalnızca il ("Ankara"); admin'in seçtiği bölümlerde (şehir içi)
 * "Yer - İl" ("Kızılay - Ankara").
 */
class VisionLocation
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected Cache $cache,
        protected \Framio\UploadExif\Helpers\NameList $names
    ) {
    }

    /** Bu konu yer + il biçimini mi kullanıyor? */
    public function detailed(?int $discussionId, ?string $tagSlug): bool
    {
        $allowed = array_filter(array_map('trim', explode(',', (string) $this->settings->get('framio-upload-exif.ai_location_detail_tags', ''))));
        if (!$allowed) return false;

        $slugs = $tagSlug ? [$tagSlug] : [];
        if ($discussionId) {
            $slugs = array_merge($slugs, $this->db->table('discussion_tag')->join('tags', 'tags.id', '=', 'discussion_tag.tag_id')
                ->where('discussion_tag.discussion_id', $discussionId)->pluck('tags.slug')->all());
        }
        if ($slugs) {
            $slugs = array_merge($slugs, $this->db->table('tags as t')->join('tags as p', 'p.id', '=', 't.parent_id')->whereIn('t.slug', $slugs)->pluck('p.slug')->all());
        }

        return (bool) array_intersect($allowed, $slugs);
    }

    /** @param string[] $address GPS adresinin parçaları (mahalle, ilçe, il…) */
    public function format(?string $city, ?string $place, bool $detailed, array $address = []): string
    {
        $city = trim((string) $city);
        $place = trim((string) $place);
        // Merkez ilçelerde yalnız il, uzak ilçe ve bilinen tesislerde "Polatlı - Ankara"
        if (!$detailed) return $this->names->place($city, array_filter([$place, ...$address]));
        if ($place !== '' && $city !== '') return $this->names->cityPlace($city, $place);

        return $place !== '' ? $place : $city;
    }

    /** @return array{lat:?float, lon:?float, date:?Carbon} */
    public function readExif(?string $head): array
    {
        $out = ['lat' => null, 'lon' => null, 'date' => null];
        if (!$head || !function_exists('exif_read_data')) return $out;

        $tmp = tempnam(sys_get_temp_dir(), 'fxif');
        file_put_contents($tmp, $head);
        $exif = @exif_read_data($tmp, 'GPS,EXIF', false);
        @unlink($tmp);
        if (!$exif) return $out;

        $deg = function ($parts, $ref) {
            if (!is_array($parts) || count($parts) < 3) return null;
            $f = function ($v) {
                $p = explode('/', (string) $v);

                return count($p) === 2 && (float) $p[1] ? (float) $p[0] / (float) $p[1] : (float) $p[0];
            };
            $d = $f($parts[0]) + $f($parts[1]) / 60 + $f($parts[2]) / 3600;

            return in_array($ref, ['S', 'W'], true) ? -$d : $d;
        };
        $lat = $deg($exif['GPSLatitude'] ?? null, $exif['GPSLatitudeRef'] ?? 'N');
        $lon = $deg($exif['GPSLongitude'] ?? null, $exif['GPSLongitudeRef'] ?? 'E');
        if ($lat && $lon && abs($lat) <= 90 && abs($lon) <= 180) {
            $out['lat'] = $lat;
            $out['lon'] = $lon;
        }
        $date = $exif['DateTimeOriginal'] ?? $exif['DateTime'] ?? null;
        if ($date) {
            try {
                $out['date'] = Carbon::createFromFormat('Y:m:d H:i:s', trim($date));
            } catch (\Throwable $e) {
            }
        }

        return $out;
    }

    /**
     * Koordinattan il ve yer (otogar, tesis, semt). Sonuç kalıcı önbellekte (yaklaşık 100 m'lik ızgara).
     *
     * @return PromiseInterface<array{city:string, place:string}|null>
     */
    public function reverseAsync(Client $client, float $lat, float $lon): PromiseInterface
    {
        $key = 'framio_geo2_' . round($lat, 3) . '_' . round($lon, 3);
        if (($hit = $this->cache->get($key)) !== null) {
            return Create::promiseFor($hit ?: null);
        }

        return $client->getAsync('https://nominatim.openstreetmap.org/reverse', [
            'query' => ['format' => 'jsonv2', 'lat' => $lat, 'lon' => $lon, 'zoom' => 17, 'accept-language' => 'tr', 'addressdetails' => 1],
            'headers' => ['User-Agent' => 'FramioMedia/1.0 (' . ($this->settings->get('forum_title') ?: 'Flarum') . ')'],
            'timeout' => 4,
        ])->then(function ($res) use ($key) {
            $j = json_decode((string) $res->getBody(), true) ?: [];
            $a = $j['address'] ?? [];
            $city = $a['province'] ?? $a['state'] ?? $a['city'] ?? '';
            $city = preg_replace('/\s+(İli|ili|Province)$/u', '', (string) $city);
            // Otogar / tesis gibi adlandırılmış yerler önce, yoksa semt / ilçe
            $named = in_array($j['category'] ?? '', ['amenity', 'tourism', 'aeroway', 'railway', 'public_transport'], true) ? ($j['name'] ?? '') : '';
            $place = $named ?: ($a['suburb'] ?? $a['neighbourhood'] ?? $a['quarter'] ?? $a['town'] ?? $a['city_district'] ?? $a['district'] ?? '');
            $out = $city ? ['city' => $city, 'place' => (string) $place, 'address' => array_values(array_filter($a, 'is_string'))] : null;
            $this->cache->forever($key, $out ?: []);

            return $out;
        }, fn () => null);
    }

    /**
     * Üyenin bu fotoğrafa yakın zamanda (±3 saat) çektiği künyeli fotoğrafların yerleri, en yakın zamandan başlayarak.
     *
     * @return array<int,array{city:string, place:string, minutes:int}>
     */
    public function sessionPlaces(int $userId, ?Carbon $shotAt): array
    {
        if (!$shotAt || !$userId || !$this->db->getSchemaBuilder()->hasTable('framio_seo_entities')) return [];
        $near = [];
        foreach ($this->db->table('framio_media_images')->where('user_id', $userId)->whereNotNull('exif_data')->orderByDesc('id')->limit(150)->get(['path', 'exif_data']) as $img) {
            $d = json_decode((string) $img->exif_data, true)['date'] ?? null;
            try {
                $t = $d ? Carbon::createFromFormat('Y:m:d H:i:s', $d) : null;
            } catch (\Throwable $e) {
                $t = null;
            }
            if ($t && ($m = (int) abs($t->diffInMinutes($shotAt, false))) <= 180) $near[$img->path] = $m;
        }
        asort($near);
        $out = [];
        foreach (array_slice($near, 0, 6, true) as $path => $minutes) {
            $post = $this->db->table('framio_seo_entities')->where('image_url', $path)->value('post_id');
            if ($post && ($s = $this->entitiesLocation([$post], $path))) $out[] = $s + ['minutes' => $minutes];
        }

        return $out;
    }

    /** Verilen mesajların künyelerinde en sık geçen il ve yer */
    public function entitiesLocation(array $postIds, ?string $imageUrl = null): ?array
    {
        $q = fn ($type) => $this->db->table('framio_seo_entities')->where('type', $type)->whereIn('post_id', $postIds)
            ->when($imageUrl, fn ($w) => $w->where(fn ($x) => $x->where('image_url', $imageUrl)->orWhereNull('image_url')))
            ->groupBy('name')->selectRaw('name, COUNT(*) as n')->orderByDesc('n')->value('name');
        $city = $q('city');
        if (!$city) return null;
        $place = (string) $q('place');
        // Künyede yalnız il yazıyorsa haritaya işlenmiş yer ("Antalya Otogarı")
        if ($place === '' && $imageUrl) {
            $pin = $this->db->table('framio_media_images')->whereIn('path', array_unique([$imageUrl, rawurldecode($imageUrl)]))
                ->whereIn('location_source', ['scene', 'manual'])->value('location_name');
            if (!$pin && $this->db->getSchemaBuilder()->hasTable(AutoPin::TABLE)) {
                $pin = $this->db->table(AutoPin::TABLE)->where('image_hash', sha1(rawurldecode($imageUrl)))->where('status', 'done')->value('place');
            }
            if ($pin && $this->names->isVenue((string) $pin)) $place = (string) $pin;
        }

        return ['city' => $city, 'place' => $place];
    }

    /**
     * Kullanıcının son yüklediği (henüz benzerlik dizinine girmemiş olabilecek) künyeli fotoğrafları.
     * Aynı yerde art arda çekilen fotoğrafların konumu, dizin beklenmeden karşılaştırılır.
     *
     * @return array<int,array{post_id:int, image_url:string}>
     */
    public function recentUserImages(int $userId, int $minutes = 120, int $limit = 4): array
    {
        if (!$this->db->getSchemaBuilder()->hasTable('framio_seo_entities')) return [];
        $postIds = $this->db->table('posts')->where('user_id', $userId)->where('type', 'comment')
            ->where('created_at', '>=', Carbon::now()->subMinutes($minutes))->orderByDesc('id')->limit(10)->pluck('id')->all();
        if (!$postIds) return [];

        return $this->db->table('framio_seo_entities')->where('type', 'city')->whereIn('post_id', $postIds)
            ->whereNotNull('image_url')->orderByDesc('post_id')->limit($limit)->get(['post_id', 'image_url'])
            ->unique('image_url')->values()
            ->map(function ($r) {
                // Hızlı indirme için küçük boy (thumb) kullanılır
                $thumb = $this->db->table('framio_media_images')->whereIn('path', [$r->image_url, rawurldecode($r->image_url)])->value('thumb_path');

                return ['post_id' => (int) $r->post_id, 'image_url' => $r->image_url, 'fetch_url' => str_replace(' ', '%20', $thumb ?: $r->image_url)];
            })->all();
    }

    /** İstemde kullanılacak, forumda geçen çekim yerleri */
    public function knownPlaces(int $limit = 60): array
    {
        if (!$this->db->getSchemaBuilder()->hasTable('framio_seo_entities')) return [];

        // Forumda onaylanmış çekim yerleri, yer ile ili birlikte ("Küçükkuyu - Çanakkale").
        // Her yeni künyeyle liste kendiliğinden büyür; yapay zeka aynı yazımı seçer.
        return $this->cache->remember('framio_known_places_' . $limit, 1800, function () use ($limit) {
            $places = $this->db->table('framio_seo_entities')->where('type', 'place')->groupBy('name')
                ->selectRaw('name, COUNT(*) as n')->orderByDesc('n')->limit($limit)->pluck('name')->all();
            $out = [];
            foreach ($places as $place) {
                $postIds = $this->db->table('framio_seo_entities')->where('type', 'place')->where('name', $place)->limit(50)->pluck('post_id')->all();
                $city = $this->db->table('framio_seo_entities')->where('type', 'city')->whereIn('post_id', $postIds)
                    ->groupBy('name')->selectRaw('name, COUNT(*) as n')->orderByDesc('n')->value('name');
                $out[] = $city && mb_stripos($place, $city) === false ? $place . ' - ' . $city : $place;
            }

            return $out;
        });
    }
}
