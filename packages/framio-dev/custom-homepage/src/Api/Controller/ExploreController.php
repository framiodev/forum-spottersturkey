<?php

namespace Framio\CustomHomepage\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\CustomHomepage\Support\Explore;
use Framio\CustomHomepage\Support\GalleryPosts;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Keşfet sayfası verisi.
 *
 * GET /framio/explore                         → tüm bölümler (ilk açılış)
 * GET /framio/explore?section=home            → vitrin ana sayfası (hafif)
 * GET /framio/explore?section=covers&tag=     → günlük kapak şeridi (tag boşsa bütün forum)
 * GET /framio/explore?section=kunye&post=     → büyük görünüm: künyedeki adların araç sayfaları, benzer fotoğraflar
 * GET /framio/explore?section=popular&period= → popüler sekmesi (week|month|year|all)
 * GET /framio/explore?section=archive → yeni tasarımın Keşfet sayfası: koleksiyonlar, fotoğrafçılar, ekipman
 * GET /framio/explore?section=gallery&view=recent|viewed&brand=&city=&year=&user=&topic=&offset= → filtreli Galeri, profil ve konu fotoğrafları
 * GET /framio/explore?section=gallery-filters&brand=&city=&year= → Galeri filtre seçenekleri
 * GET /framio/explore?section=recent&offset=&tag=&brand=&city=&year= → son eklenenler
 *
 * Mesajlar galerinin belge biçiminde (data/included/meta) döner; bölümler yalnızca
 * mesaj kimliklerini taşır, böylece aynı mesaj bir kez gönderilir.
 */
class ExploreController implements RequestHandlerInterface
{
    public function __construct(protected Explore $explore, protected GalleryPosts $gallery)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $q = $request->getQueryParams();
        $section = (string) Arr::get($q, 'section', 'all');
        $sections = [];
        $ids = [];

        $enabled = fn (string $key) => $this->explore->setting('show_' . $key, '1') === '1';

        if ($section === 'home') {
            $sections['recent'] = ['offset' => 0, 'ids' => $this->explore->recentIds([])];
            $sections['onThisDay'] = $this->explore->onThisDay();
            // "Son mesajlar" satırlarının küçük fotoğrafları (yalnızca herkese açık mesajlar)
            $latest = array_map(fn ($r) => (int) $r['post']['id'], $this->gallery->latest(RequestUtil::getActor($request)));
            $ids = $latest ? $this->explore->imagePosts()->whereIn('posts.id', $latest)->pluck('posts.id')->all() : [];
        } elseif ($section === 'covers') {
            $sections['covers'] = ['date' => $this->explore->now()->toDateString(), 'ids' => $this->explore->covers((string) Arr::get($q, 'tag', ''))];
        } elseif ($section === 'gallery' || $section === 'gallery-filters') {
            $filter = array_filter(Arr::only($q, array_merge(Explore::GALLERY_FILTERS, Explore::GEAR_FILTERS, array_keys(Explore::OWNER_FILTERS))), fn ($v) => is_string($v) && $v !== '');
            ksort($filter);
            $sections[$section] = $section === 'gallery'
                ? $this->explore->filteredGallery($filter, Arr::get($q, 'view') === 'viewed', max(0, (int) Arr::get($q, 'offset', 0)))
                : $this->explore->galleryFacets($filter);
        } elseif ($section === 'archive') {
            // Yeni tasarımın Keşfet sayfası
            if ($enabled('collections')) {
                $sections['archive'] = [
                    'model' => $this->explore->collections('model', 0, 10),
                    'company' => $this->explore->collections('company', 0, 10),
                    'plate' => $this->explore->collections('plate', 0, 10, 'new'),
                ];
            }
            if ($enabled('photographers')) $sections['photographers'] = $this->explore->photographers(0, 6);
            if ($enabled('equipment')) $sections['equipment'] = $this->explore->equipment();
        } elseif ($section === 'kunye') {
            $post = (int) Arr::get($q, 'post', 0);
            $items = $this->explore->kunye($post);
            $sections['kunye'] = ['items' => $items, 'similar' => $items ? $this->explore->similar($post) : [], 'truck' => $items && $this->explore->isTruck($post)];
        } elseif ($section === 'viewed') {
            $sections['viewed'] = ['ids' => $this->explore->mostViewed((string) Arr::get($q, 'tag', ''))];
        } elseif ($section === 'popular') {
            $period = $this->period((string) Arr::get($q, 'period', 'week'));
            $sections['popular'] = ['period' => $period, 'ids' => $this->explore->popularIds($period)];
        } elseif ($section === 'recent') {
            $filter = array_filter(Arr::only($q, ['tag', 'brand', 'model', 'company', 'city', 'year', 'plate']), 'is_string');
            $offset = max(0, (int) Arr::get($q, 'offset', 0));
            $sections['recent'] = ['offset' => $offset, 'ids' => $this->explore->recentIds($filter, $offset)];
            // Bölüm değişince marka/şehir/yıl sayıları o bölüme göre yenilenir
            if ($offset === 0) $sections['facets'] = $this->explore->facets((string) ($filter['tag'] ?? ''));
        } else {
            if ($enabled('potd')) {
                $potd = $this->explore->potd();
                $sections['potd'] = $potd;
            }
            if ($enabled('popular')) {
                $period = $this->period((string) $this->explore->setting('popular_default', 'week'));
                $sections['popular'] = ['period' => $period, 'ids' => $this->explore->popularIds($period)];
            }
            if ($enabled('recent')) {
                $sections['recent'] = ['offset' => 0, 'ids' => $this->explore->recentIds([])];
                $sections['facets'] = $this->explore->facets();
            }
            if ($enabled('collections')) {
                $sections['collections'] = [
                    ['title' => 'En çok fotoğraflanan modeller', 'items' => $this->explore->collections('model', 0, 12)],
                    ($month = $this->explore->collections('company', 30, 12))
                        ? ['title' => 'Bu ay en çok çekilen firmalar', 'items' => $month]
                        : ['title' => 'En çok fotoğraflanan firmalar', 'items' => $this->explore->collections('company', 0, 12)],
                    ['title' => 'Yeni eklenen plakalar', 'items' => $this->explore->collections('plate', 0, 12, 'new')],
                ];
            }
            if ($enabled('photographers')) {
                $sections['photographers'] = $this->explore->photographers();
            }
            if ($enabled('equipment')) {
                $sections['equipment'] = $this->explore->equipment();
            }
        }

        foreach ($sections as $key => $sec) {
            if (isset($sec['ids'])) $ids = array_merge($ids, $sec['ids']);
            if ($key === 'potd' && !empty($sec['post_id'])) $ids[] = $sec['post_id'];
            if ($key === 'photographers') foreach ($sec as $p) $ids = array_merge($ids, $p['postIds']);
        }

        $doc = $this->gallery->toDocument($this->explore->postsInOrder(array_values(array_unique($ids))), $request, ['explore' => $sections]);

        return new JsonResponse($doc);
    }

    protected function period(string $p): string
    {
        return in_array($p, ['day', 'week', 'month', 'year', 'all'], true) ? $p : 'week';
    }
}
