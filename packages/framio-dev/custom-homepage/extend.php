<?php

use Flarum\Extend;
use Framio\CustomHomepage\Api\Controller\GalleryPostsController;
use Framio\CustomHomepage\Api\Controller\FlushCacheController;
use Framio\CustomHomepage\Api\Controller\ExploreController;
use Framio\CustomHomepage\Api\Controller\ExplorePotdController;
use Framio\CustomHomepage\Support\Explore;
use Framio\CustomHomepage\Support\GalleryPosts;
use Framio\CustomHomepage\Support\InstagramFeed;
use Framio\CustomHomepage\Support\PostReactions;
use Framio\CustomHomepage\Api\Controller\InstagramController;
use Framio\CustomHomepage\Console\InstagramCommand;

$flushGallery = function () {
    resolve(GalleryPosts::class)->flush();
    resolve(Explore::class)->flush();
};

// Aynı istekte değişen mesajın yanıtı eski sayıyı göstermesin
$forgetReactions = fn ($event) => PostReactions::forget((int) $event->post->id);

return [
    // Dil paketindeki "sen" ifadeleri "siz" olur
    (new Extend\ServiceProvider())->register(\Framio\CustomHomepage\Provider\TextOverrides::class),

    (new Extend\Frontend('forum'))
        ->js(__DIR__.'/js/dist/forum.js')
        ->css(__DIR__.'/less/forum.less')
        // Telefon kırılımı iyileştirmeleri
        ->css(__DIR__.'/less/mobile.less')
        ->css(__DIR__.'/less/mobile-v2.less')
        ->css(__DIR__.'/less/mobile-home.less')
        ->css(__DIR__.'/less/mobile-discussion.less')
        ->css(__DIR__.'/less/mobile-pages.less')
        ->css(__DIR__.'/less/mobile-spotters.less')
        ->css(__DIR__.'/less/mobile-modals.less')
        ->css(__DIR__.'/less/mobile-composer.less')
        ->css(__DIR__.'/less/composer.less')
        // Yeni tasarım açıkken <html class="St-New">: spotters-theme.less yalnızca o zaman uygulanır
        ->extraDocumentClasses(function () {
            $settings = resolve(\Flarum\Settings\SettingsRepositoryInterface::class);
            $new = $settings->get('framio-custom-homepage.new_design') === '1';

            // Ly-yan: künye fotoğrafın yanında (less/yan-kunye.less)
            return [
                'St-New' => $new,
                'Ly-yan' => $new && \Framio\CustomHomepage\Support\Layout::post($settings) === 'yan',
                // Tam ekran fotoğraf penceresi (less/pencere-tam.less)
                'Ly-tam' => $new && \Framio\CustomHomepage\Support\Layout::viewer($settings) === 'tam',
            ];
        })
        ->route('/gallery', 'spotters.gallery')
        // Keşfet (Jetphotos tarzı fotoğraf vitrini). Ana sayfa yapmak için:
        // Yönetim → Temel → Varsayılan Rota = /kesfet
        ->route('/kesfet', 'framio.explore'),

    // Sitenin tasarımına uygun 404 sayfası (çekirdeğin sade sayfası yerine)
    (new Extend\View())->extendNamespace('flarum.forum', __DIR__.'/views'),

    (new Extend\Middleware('forum'))
        ->add(Framio\CustomHomepage\Middleware\LightboxRedirectMiddleware::class),

    (new Extend\Frontend('admin'))
        ->js(__DIR__.'/js/dist/admin.js')
        ->css(__DIR__.'/less/admin.less'),

    (new Extend\Routes('api'))
        ->get('/framio/homepage-posts', 'framio.homepage-posts', GalleryPostsController::class)
        ->get('/framio/mobile-thumbs', 'framio.mobile-thumbs', \Framio\CustomHomepage\Api\Controller\MobileThumbsController::class)
        ->get('/framio/latest-activity', 'framio.latest-activity', \Framio\CustomHomepage\Api\Controller\LatestActivityController::class)
        ->get('/framio/category-posts', 'framio.category-posts', GalleryPostsController::class)
        ->post('/framio/homepage-cache/flush', 'framio.homepage-cache.flush', FlushCacheController::class)
        ->get('/framio/instagram', 'framio.instagram', InstagramController::class)
        ->get('/framio/instagram/accounts', 'framio.instagram.accounts', InstagramController::class)
        ->post('/framio/instagram/accounts', 'framio.instagram.sync', InstagramController::class)
        ->get('/framio/post-reactions/{id}', 'framio.post-reactions', \Framio\CustomHomepage\Api\Controller\PostReactionsController::class)
        ->get('/framio/search', 'framio.search', \Framio\CustomHomepage\Api\Controller\ArchiveSearchController::class)
        ->get('/framio/topic-months/{id}', 'framio.topic-months', \Framio\CustomHomepage\Api\Controller\TopicMonthsController::class)
        ->get('/framio/photographers', 'framio.photographers', \Framio\CustomHomepage\Api\Controller\PhotographersController::class)
        ->get('/framio/latest-photos', 'framio.latest-photos', \Framio\CustomHomepage\Api\Controller\LatestPhotosController::class)
        ->get('/framio/gear/{id:[0-9]+}', 'framio.gear', \Framio\CustomHomepage\Api\Controller\GearSuggestionsController::class)
        ->get('/framio/explore', 'framio.explore.data', ExploreController::class)
        ->get('/framio/explore/potd', 'framio.explore.potd', ExplorePotdController::class)
        ->post('/framio/explore/potd', 'framio.explore.potd.set', ExplorePotdController::class),

    (new Extend\Console())
        ->command(InstagramCommand::class)
        ->schedule(InstagramCommand::class, fn ($event) => $event->hourly()->withoutOverlapping()),

    (new Extend\Settings())
        // Fotoğraf odaklı yeni tasarım: 0 = eski görünüm, 1 = yeni
        // Eski mobil stil yalnız kapalıyken derlenir (less/mobile*.less)
        ->registerLessConfigVar('framio-new-design', 'framio-custom-homepage.new_design', fn ($value) => $value === '1' ? 1 : 0)
        ->serializeToForum('framioNewDesign', 'framio-custom-homepage.new_design', 'strval', '0')
        // Gönderi düzeni (yan | alt) ve ana sayfa kategorileri (pano | kart); boşsa yan ve pano (Support/Layout.php)
        ->serializeToForum('framioPostLayout', 'framio-custom-homepage.post_layout', fn () => \Framio\CustomHomepage\Support\Layout::post(resolve(\Flarum\Settings\SettingsRepositoryInterface::class)))
        ->serializeToForum('framioViewer', 'framio-custom-homepage.viewer_style', fn () => \Framio\CustomHomepage\Support\Layout::viewer(resolve(\Flarum\Settings\SettingsRepositoryInterface::class)))
        ->serializeToForum('framioHomeCards', 'framio-custom-homepage.home_cards', fn () => \Framio\CustomHomepage\Support\Layout::cards(resolve(\Flarum\Settings\SettingsRepositoryInterface::class)))
        // Genişleyen panodaki kategoriler: satır başına bir kısa ad (boşsa fotoğraf kategorileri)
        ->serializeToForum('framioPanorama', 'framio-custom-homepage.panorama_tags', 'strval', '')
        // Ana sayfadaki Instagram paneli: gösterilecek bağlı hesap var mı (hesaplar Sosyal Paylaşım eklentisinden)
        ->serializeToForum('framioInstagram', InstagramFeed::ACCOUNTS, fn () => resolve(InstagramFeed::class)->available())
        // Genel & Metinler (boşsa forum başlığı / varsayılan metin kullanılır)
        // Menü yöneticisi: öğe sırası, adları, ikonları, görünürlüğü (yatay / dikey)
        ->serializeToForum('framioNavMenu', 'framio-custom-homepage.nav_menu', 'strval', '[]')
        // Forumda bulunan menü öğeleri (yönetici ziyaretinde kaydedilir; admin listesi için)
        ->serializeToForum('framioNavNewDiscussion', 'framio-custom-homepage.nav_new_discussion', 'strval', '{}')
        ->serializeToForum('framioPageHeroes', 'framio-custom-homepage.page_heroes', 'strval', '{}')
        ->serializeToForum('framioNavHeader', 'framio-custom-homepage.nav_header', 'strval', '{}')
        ->serializeToForum('framioNavDiscovered', 'framio-custom-homepage.nav_discovered', 'strval', '[]')
        ->serializeToForum('framioHomeSiteLabel', 'framio-custom-homepage.site_label', 'strval', '')
        ->serializeToForum('framioHomeLoadingText', 'framio-custom-homepage.loading_text', 'strval', '')
        ->serializeToForum('framioHomeEmptyText', 'framio-custom-homepage.empty_text', 'strval', '')
        ->serializeToForum('framioMobileHomeFeed', 'framio-custom-homepage.mobile_home_feed', 'strval', '1')
        ->serializeToForum('framioChipNames', 'framio-custom-homepage.chip_names', 'strval', '')
        // Sayfa altındaki kısa cümle ve Instagram adresi
        ->default('framio-custom-homepage.footer_text', 'Karayolunun ağır vasıtaları, fotoğraf fotoğraf.')
        ->default('framio-custom-homepage.footer_instagram', 'https://www.instagram.com/spottersturkey/')
        ->serializeToForum('framioFooterText', 'framio-custom-homepage.footer_text', 'strval')
        ->serializeToForum('framioFooterInstagram', 'framio-custom-homepage.footer_instagram', 'strval')
        ->serializeToForum('framioHomeShareText', 'framio-custom-homepage.share_text', 'strval', '')
        ->default('framio-custom-homepage.gallery_post_limit', '60')
        ->default('framio-custom-homepage.cache_minutes', '5')
        ->serializeToForum('framioCustomHomepageClickBehavior', 'framio-custom-homepage.click_behavior', 'strval', 'lightbox')
        ->serializeToForum('framioCustomHomepageGalleryMode', 'framio-custom-homepage.gallery_mode', 'strval', 'recent')
        ->serializeToForum('framioCustomHomepageCurated', 'framio-custom-homepage.curated_images', 'strval', '[]')
        ->serializeToForum('framioCustomHomepageCoverOverrides', 'framio-custom-homepage.cover_overrides', 'strval', '[]')
        
        ->serializeToForum('framioSliderActive', 'framio-custom-homepage.slider_active', 'strval', '1')
        ->serializeToForum('framioSliderLayoutMode', 'framio-custom-homepage.slider_layout_mode', 'strval', 'grid-8')
        
        ->serializeToForum('framioGalleryActive', 'framio-custom-homepage.gallery_active', 'strval', '1')
        ->serializeToForum('framioCoversActive', 'framio-custom-homepage.covers_active', 'strval', '1')
        
        ->serializeToForum('framioCategoryGalleryActive', 'framio-custom-homepage.category_gallery_active', 'strval', '1')
        ->serializeToForum('framioCategoryGalleryLayout', 'framio-custom-homepage.category_gallery_layout', 'strval', '3')
        
        ->serializeToForum('framioPrimaryGalleryActive', 'framio-custom-homepage.primary_gallery_active', 'strval', '1')
        ->serializeToForum('framioPrimaryDefaultSort', 'framio-custom-homepage.primary_default_sort', 'strval', 'gallery')
        ->serializeToForum('framioPrimaryOtherTabsActive', 'framio-custom-homepage.primary_other_tabs_active', 'strval', '1')
        ->serializeToForum('framioPrimaryGalleryPosition', 'framio-custom-homepage.primary_gallery_position', 'strval', 'top')
        
        ->serializeToForum('framioSecondaryGalleryActive', 'framio-custom-homepage.secondary_gallery_active', 'strval', '1')
        ->serializeToForum('framioSecondaryDefaultSort', 'framio-custom-homepage.secondary_default_sort', 'strval', 'gallery')
        ->serializeToForum('framioSecondaryOtherTabsActive', 'framio-custom-homepage.secondary_other_tabs_active', 'strval', '1')
        ->serializeToForum('framioSecondaryGalleryPosition', 'framio-custom-homepage.secondary_gallery_position', 'strval', 'top')
        
        ->serializeToForum('framioTagGalleryOverrides', 'framio-custom-homepage.tag_gallery_overrides', 'strval', '{}')
        
        ->serializeToForum('framioSliderData', 'framio-custom-homepage.slider_data', 'strval', '[]')
        ->serializeToForum('framioSliderHeight', 'framio-custom-homepage.slider_height', 'strval', '450px')
        ->serializeToForum('framioSliderWidth', 'framio-custom-homepage.slider_width', 'strval', '100%')
        
        ->serializeToForum('framioTagLayoutMode', 'framio-custom-homepage.tag_layout_mode', 'strval', 'default')
        ->serializeToForum('framioTagCardStyle', 'framio-custom-homepage.tag_card_style', 'strval', 'image')
        ->serializeToForum('framioTagCarouselWidth', 'framio-custom-homepage.tag_carousel_width', 'strval', 'calc((100% - 40px) / 3)')
        ->serializeToForum('framioTagCarouselHeight', 'framio-custom-homepage.tag_carousel_height', 'strval', '250px')
        ->serializeToForum('framioTagCovers', 'framio-custom-homepage.tag_covers', 'strval', '{}')
        
        ->serializeToForum('framioFeedRefreshBehavior', 'framio-custom-homepage.feed_refresh_behavior', 'strval', 'B')

        // Keşfet sayfası
        ->serializeToForum('framioExploreActive', 'framio-custom-homepage.explore_active', 'strval', '1')
        ->serializeToForum('framioExploreTitle', 'framio-custom-homepage.explore_title', 'strval', 'Keşfet')
        ->serializeToForum('framioExploreSubtitle', 'framio-custom-homepage.explore_subtitle', 'strval', '')
        ->serializeToForum('framioExploreOrder', 'framio-custom-homepage.explore_order', 'strval', 'potd,popular,recent,collections,photographers,equipment'),

    // Galeri önbelleği içerik değişince temizlenir
    (new Extend\Event())
        ->listen(\Flarum\Post\Event\Posted::class, $flushGallery)
        ->listen(\Flarum\Post\Event\Hidden::class, $flushGallery)
        ->listen(\Flarum\Post\Event\Restored::class, $flushGallery)
        ->listen(\Flarum\Post\Event\Deleted::class, $flushGallery)
        ->listen(\Flarum\Post\Event\Revised::class, $flushGallery)
        ->listen(\Flarum\Discussion\Event\Hidden::class, $flushGallery)
        ->listen(\Flarum\Discussion\Event\Deleted::class, $flushGallery),

    // Üyeler sayfası: "En çok fotoğraf"
    (new Extend\ApiResource(\Flarum\Api\Resource\UserResource::class))
        ->sorts(fn () => [\Flarum\Api\Sort\SortColumn::make('photoCount')->descendingAlias('most_photos')])
        // Profilin "Hakkında" sekmesindeki ekipman
        ->fields(fn () => [
            \Flarum\Api\Schema\Arr::make('gear')
                ->nullable()
                ->get(fn (\Flarum\User\User $user) => \Framio\CustomHomepage\Support\Gear::clean(json_decode((string) $user->framio_gear, true)))
                ->writable(fn (\Flarum\User\User $user, \Flarum\Api\Context $context) => \Framio\CustomHomepage\Support\Gear::canEdit($context->getActor(), $user))
                ->set(function (\Flarum\User\User $user, ?array $value) {
                    $gear = \Framio\CustomHomepage\Support\Gear::clean($value);
                    $user->framio_gear = $gear ? json_encode($gear, JSON_UNESCAPED_UNICODE) : null;
                }),
        ]),
    (new Extend\SearchDriver(\Flarum\Search\Database\DatabaseSearchDriver::class))
        ->addMutator(\Flarum\User\Search\UserSearcher::class, \Framio\CustomHomepage\Support\PhotoCountSort::class),

    // Künyenin simgesi: çekici, TIR ve kamyon kategorilerindeki mesajlar
    (new Extend\ApiResource(\Flarum\Api\Resource\PostResource::class))
        ->fields(fn () => [
            \Flarum\Api\Schema\Boolean::make('isTruck')
                ->get(fn ($post) => $post->type === 'comment'
                    && isset(resolve(\Framio\CustomHomepage\Support\GalleryPosts::class)->truckDiscussions([(int) $post->discussion_id])[(int) $post->discussion_id])),
            // Tek "Beğen" düğmesi: beğeniler ve ifadeler birlikte
            \Flarum\Api\Schema\Arr::make('framioReactions')
                ->visible(fn ($post) => $post->type === 'comment' && !$post->hidden_at)
                ->get(fn ($post, \Flarum\Api\Context $context) => resolve(PostReactions::class)->summary($post, $context->getActor())),
        ])
        ->endpoint(\Flarum\Api\Endpoint\Index::class, fn ($endpoint) => $endpoint->beforeSerialization(
            function (\Flarum\Api\Context $context, array $results) {
                $ids = [];
                foreach ($results['models'] as $post) $ids[] = $post->id;
                resolve(PostReactions::class)->load($ids);
            }
        )),

    (new Extend\Event())
        ->listen(\Flarum\Likes\Event\PostWasLiked::class, $forgetReactions)
        ->listen(\Flarum\Likes\Event\PostWasUnliked::class, $forgetReactions)
        ->listen('Framio\Engagement\Reactions\Event\PostWasReacted', $forgetReactions)
        ->listen('Framio\Engagement\Reactions\Event\PostWasUnreacted', $forgetReactions),
];
