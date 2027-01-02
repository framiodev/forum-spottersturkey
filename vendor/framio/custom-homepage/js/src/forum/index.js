import { GearList } from './components/Gear';
import { canEditAbout } from './components/AboutEditor';
import Band from './components/Band';
import Thumb from './components/Thumb';
import installPages from './pages';
import installTopicRows from './topicRows';
import installTopicPane from './topicPane';
import AboutSide from './components/AboutSide';
import { editProfile } from './components/ProfileEditor';
import latestPhotos from './utils/latestPhotos';
import * as people from './utils/people';
import app from 'flarum/forum/app';
import { extend, override } from 'flarum/common/extend';
import IndexPage from 'flarum/forum/components/IndexPage';
import IndexSidebar from 'flarum/forum/components/IndexSidebar';
import PageStructure from 'flarum/forum/components/PageStructure';
import DiscussionList from 'flarum/forum/components/DiscussionList';
import DiscussionListState from 'flarum/forum/states/DiscussionListState';
import LinkButton from 'flarum/common/components/LinkButton';
import CustomHomepage from './components/CustomHomepage';
import GalleryPage from './components/GalleryPage';
import HeroSlider from './components/HeroSlider';
import LatestActivity from './components/LatestActivity'; 
import TagCarousel from './components/TagCarousel'; 
import CategoryGallery from './components/CategoryGallery';
import CategoryFeed from './components/CategoryFeed';
import CategorySubTags from './components/CategorySubTags';
import PortfolioCategoryMenu from './components/PortfolioCategoryMenu';
import HomeShowcase from './components/HomeShowcase';
import HomeWelcome from './components/HomeWelcome';
import PhotoViewer from './components/PhotoViewer';
import ExifCard from './components/ExifCard';
import decoratePost, { splitPost } from './utils/kunye';
import installProfile from './profile';
import installTopic, { registerTopicSidebar } from './topic';
import installMemberCard from './memberCard';
import registerPostBar from './postBar';
import installDialogs from './dialogs';
import installComposer from './composerShowcase';
import CategoryHead, { categorySort } from './components/CategoryHead';
import PhotoWall from './components/PhotoWall';
import GalleryHead from './components/GalleryHead';
import { isNewDesign, isSidePost, isShowcase, isWidePage, shortTagName } from './utils/newDesign';
import { pageHero, galleryView, galleryFilter, gallerySource, VIEWED } from './utils/photoFeed';
import watchTopicPhotos from './utils/topicPhotos';
import registerNavMenu from './navMenu';
import ExplorePage from './components/ExplorePage';
import Component from 'flarum/common/Component';
import layoutPost from './components/arsiv/layoutPost';
import markPages from './utils/markPages';
import SiteFooter from './components/SiteFooter';
import MobileBottomNav from './components/MobileBottomNav';
import MobileTabs from './components/MobileTabs';
import MobileCategoryTiles from './components/MobileCategoryTiles';
import MobileTopActions from './components/MobileTopActions';
import MobileDrawerExtras from './components/MobileDrawerExtras';
import composerPhotoButton from './composerPhotoButton';
import MobileTagHeader from './components/MobileTagHeader';
import MobileProfileGrid from './components/MobileProfileGrid';
import { applyDiscussionThumbs } from './utils/mobileThumbs';
import installMobileViewer from './components/MobileViewer';
import imageFallback from '../common/imageFallback';

const COMPOSER_TEXTS = {
    'core.forum.composer_discussion.submit_button': 'Yayınla',
    'core.forum.composer_discussion.title_placeholder': 'Başlık',
    'core.forum.composer_discussion.body_placeholder': 'Bir şeyler yazın',
    'core.forum.composer_reply.submit_button': 'Gönder',
    'core.forum.composer_reply.body_placeholder': 'Yanıtınızı yazın',
    'core.forum.composer_edit.submit_button': 'Kaydet',
};

/** /gallery → galeri görünümü (yönlendirme) */
class GalleryRedirect extends Component {
    oninit(vnode) {
        super.oninit(vnode);
        setTimeout(() => m.route.set(app.route('index', { sort: 'gallery' }), null, { replace: true }), 0);
    }

    view() {
        return null;
    }
}

// Menü yöneticisi (en son çalışan başlatıcı olarak kaydolur)
registerNavMenu();
registerTopicSidebar();
registerPostBar();

app.initializers.add('framio-custom-homepage', () => {
    markPages();
  imageFallback();

    // Diğer Framio eklentilerinin sayfaları (ör. SEO paketinin /arac sayfaları) aynı karşılama alanını kullanabilsin
    window.FramioShowcase = { Welcome: HomeWelcome, Viewer: PhotoViewer, ExifCard, isShowcase, isSidePost, splitPost, AboutSide, latestPhotos, people, editProfile, GearList, canEditAbout, Band, Thumb };

    // Keşfet sayfası (/kesfet). Ana sayfa yapmak için Yönetim → Temel → Varsayılan Rota = /kesfet
    app.routes['framio.explore'] = { path: '/kesfet', component: ExplorePage };

    // Telefon alt sekme çubuğu: uygulama kökünün dışında kendi bağlama noktasında yaşar.
    // Uygulama ve oturum hazır olduktan sonra (ilk sayfa çizildiğinde) bir kez bağlanır.

    // Telefonda galeri kartları (kategori, Keşfet, ana sayfa) eski lightbox yerine yeni görüntüleyiciyi açar
    const phoneViewer = function (original, e, postIndex) {
        const v = window.FramioMobileViewer;
        const list = this.galleryPosts || [];
        const group = list[postIndex];
        if (!v || !v.isPhone() || !group || !group.real_post_id) return original(e, postIndex);
        if (e && e.preventDefault) e.preventDefault();
        // Dokunulan kart ve ardından gelen 15 gönderi: görüntüleyicide kaydırarak sıradakine geçilir
        const ids = list.slice(postIndex, postIndex + 16).map((g) => g && g.real_post_id).filter(Boolean).map(String);
        const ordered = () => ids.map((id) => app.store.getById('posts', id)).filter((p) => p && p.contentHtml && p.contentHtml());
        const show = () => { if (!v.openPosts(ordered(), 0)) original(e, postIndex); };
        const missing = ids.filter((id) => { const p = app.store.getById('posts', id); return !(p && p.contentHtml && p.contentHtml()); });
        if (!missing.length) show();
        else app.store.find('posts', { filter: { id: missing.join(',') } }).then(show).catch(() => original(e, postIndex));
    };
    override(CategoryGallery.prototype, 'handlePostClick', phoneViewer);
    override(CustomHomepage.prototype, 'handlePostClick', phoneViewer);
    // Ana sayfa kartları da aynı görüntüleyiciyi açsın (iki farklı lightbox olmasın)
    override(CustomHomepage.prototype, 'openMobileLightbox', function (original, post, index, openInfo) {
        return phoneViewer.call(this, (e, i) => original.call(this, post, i, openInfo), null, index);
    });

    // Telefon profil sayfası (onaylı maket 4): Fotoğraflar / Mesajlar sekmesi; Fotoğraflar = 3 sütunlu ızgara
    override('flarum/forum/components/PostsUserPage', 'content', function (original, ...args) {
        if (isShowcase() || !window.matchMedia('(max-width: 767px)').matches) return original(...args);
        if (this.mobileTab === undefined) this.mobileTab = 'photos';
        const tab = (key, ic, label) => (
            <button type="button" className={this.mobileTab === key ? 'on' : ''} onclick={() => { this.mobileTab = key; }}>
                <i className={'icon ' + ic} /> {label}
            </button>
        );
        return (
            <div className="PostsUserPage MobileProfile">
                <div className="MobileTagHeader-seg MobileProfile-seg" role="tablist">
                    {tab('photos', 'fas fa-th', 'Fotoğraflar')}
                    {tab('posts', 'fas fa-comment', 'Mesajlar')}
                </div>
                {this.mobileTab === 'photos' ? <MobileProfileGrid state={this.posts} /> : original(...args)}
            </div>
        );
    });

    installMobileViewer();

    // Telefonda sekmeler tek satırda yana kayar: etkin olan ekranın dışında kalmasın
    const SCROLLERS = '.CategoryHead, .Tp-band nav, .ProfileTabs > ul, .Ay > nav';
    const showActiveTab = () => {
        if (!isShowcase() || !window.matchMedia('(max-width: 767px)').matches) return;
        document.querySelectorAll(SCROLLERS).forEach((row) => {
            const on = row.querySelector('.is-active, .is-on, .active');
            if (on && row.scrollWidth > row.clientWidth) row.scrollLeft += on.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - on.offsetWidth) / 2;
        });
    };
    extend('flarum/common/components/Page', 'oncreate', () => [60, 600].forEach((wait) => setTimeout(showActiveTab, wait)));
    window.addEventListener('popstate', () => setTimeout(showActiveTab, 200));
    document.addEventListener('click', (e) => e.target.closest && e.target.closest(SCROLLERS) && setTimeout(showActiveTab, 200));


    // Lightbox açıkken konan yenileme çerezi, yeni sekmede açılan bağlantılarla
    // (Konuya Git vb.) sunucuya gidip o sekmeyi ana sayfaya yönlendiriyordu.
    // Bağlantıya tıklanırken çerez kısa süre kaldırılır, sonra geri konur.
    const releaseLightboxCookie = (e) => {
        const a = e.target.closest && e.target.closest('a[href]');
        if (!a || !/(^|; )framio_lightbox_open=1/.test(document.cookie)) return;
        document.cookie = 'framio_lightbox_open=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
        setTimeout(() => {
            if (document.querySelector('.SpottersGallery-Lightbox, .Viewer')) document.cookie = 'framio_lightbox_open=1; path=/';
        }, 2000);
    };
    document.addEventListener('click', releaseLightboxCookie, true);
    document.addEventListener('auxclick', releaseLightboxCookie, true);

    // Telefonda çekirdek başlık logoyu çekmeceye taşıyor; üst çubukta hamburgerin yanında logo göster
    // Başlatıcılar forum verisi yüklenmeden çalışır: veri gelince ekle
    const addMobileLogo = () => {
    if (!app.forum) { setTimeout(addMobileLogo, 100); return; }
    const logoUrl = app.forum.attribute('logoUrl');
    if (logoUrl && !document.querySelector('.Framio-MobileLogo')) {
        const a = document.createElement('a');
        a.className = 'Framio-MobileLogo';
        a.href = app.forum.attribute('baseUrl') || '/';
        a.setAttribute('aria-label', app.forum.attribute('title') || '');
        const img = document.createElement('img');
        img.src = logoUrl;
        img.alt = app.forum.attribute('title') || '';
        a.appendChild(img);
        a.addEventListener('click', (e) => { e.preventDefault(); m.route.set('/'); });
        document.body.appendChild(a);
    }
    };
    addMobileLogo();

    // Instagram/Flickr tarzı minimalist mobil alt gezinme çubuğu (yalnızca <=767px)
    const mountMobileBottomNav = () => {
        if (!app.forum) { setTimeout(mountMobileBottomNav, 120); return; }
        if (!document.getElementById('ua-mobile-bottom-nav-root')) {
            const root = document.createElement('div');
            root.id = 'ua-mobile-bottom-nav-root';
            document.body.appendChild(root);
            m.mount(root, MobileBottomNav);
        }
    };
    mountMobileBottomNav();

    // Sayfa altı: uygulama ve etiketler hazır olunca bir kez bağlanır
    const mountFooter = () => {
        const footer = document.getElementById('footer');
        if (!app.forum || !footer) { setTimeout(mountFooter, 120); return; }
        if (!isNewDesign() || document.getElementById('framio-footer')) return;
        const root = document.createElement('div');
        root.id = 'framio-footer';
        footer.appendChild(root);
        m.mount(root, SiteFooter);
    };
    mountFooter();

    // Aşama 1 mobil iskelet: sekmeler (Akış/Galeri/Keşfet), üst çubuk arama düğmesi, çekmece içeriği.
    // Hepsi yalnızca telefon kırılımında CSS ile görünür; masaüstünde gizli kalır.
    const mountMobileChrome = () => {
        if (!app.forum) { setTimeout(mountMobileChrome, 120); return; }
        const mountOnce = (id, Comp, parent) => {
            if (document.getElementById(id)) return;
            const root = document.createElement('div');
            root.id = id;
            (parent || document.body).appendChild(root);
            m.mount(root, Comp);
        };
        mountOnce('ua-mobile-tabs-root', MobileTabs);
        mountOnce('ua-mobile-top-root', MobileTopActions);
        const drawer = document.getElementById('drawer');
        if (drawer) mountOnce('ua-drawer-extras-root', MobileDrawerExtras, drawer);
    };
    mountMobileChrome();
    // Telefonda yazma ekranının sağ üstüne "Fotoğraf yükle" düğmesi
    composerPhotoButton();
    
    // /gallery adresi (eski bağlantılar, menü) galeri görünümüne yönlenir; eskiden ana sayfaya düşüyordu
    app.routes['spotters.gallery'] = {
        path: '/gallery',
        component: GalleryRedirect,
    };

    const originalTrans = app.translator.trans.bind(app.translator);
    app.translator.trans = function(id, parameters, extract) {
        // Yazma ekranında kategori seçimi: "Etiketleri Seçin" yerine daha anlaşılır bir ifade
        if (id === 'flarum-tags.forum.composer_discussion.choose_tags_link') {
            return app.forum && isShowcase() ? 'Kategori seç' : 'Kategori seçin';
        }
        // Yazma penceresi (yeni tasarım): kısa düğme ve kutu yazıları
        if (COMPOSER_TEXTS[id] && app.forum && isShowcase()) return COMPOSER_TEXTS[id];
        if (id === 'core.forum.index_sort.gallery_button') {
            return 'Fotoğraflar';
        }
        if (id === 'core.forum.index_sort.feed_button') {
            return 'Akış';
        }
        if (id === 'flarum-tags.forum.index.tags_link' || id === 'tags.forum.index.tags_link') {
            return 'Ana Sayfa';
        }
        if (id === 'core.forum.index.meta_title_text') {
            if (app.current && app.current.get('routeName') === 'index') {
                if (m.route.param('sort') === 'feed') return 'Akış';
                if (m.route.param('sort') === 'gallery') return 'Galeri';
            }
        }
        // Üçüncü parametre düşerse arama seçenekleri (durum:okunmamış gibi) metin yerine dizi alır ve çalışmaz
        return originalTrans(id, parameters, extract);
    };

    const isHomePage = () => {
        const path = m.route.get();
        const routeName = app.current && app.current.get('routeName');
        // Yalnızca sitenin kök adresi: "Tüm Tartışmalar" (/all) ana sayfanın karşılama alanını ve tablosunu tekrar etmez
        return path === '/' || path === '' || path === '/tags' || routeName === 'tags';
    };

    // Galeri/akış görünümü kategoriye taşınmaz: Flarum sıralama parametresini (sort=gallery) bağlantılara
    // yapışık taşıdığı için başka sayfadan bir kategoriye girilince ?sort kaldırılır ve kategori kendi
    // varsayılan düzeniyle açılır. Kategorinin içinde galeriye geçmek serbesttir.
    let lastTag = null;
    extend(IndexPage.prototype, 'oninit', function () {
        const route = app.current.get('routeName');
        const tag = route === 'tag' ? m.route.param('tags') : null;
        const sort = m.route.param('sort');
        // Adres doğrudan açıldıysa (yenileme, paylaşılan bağlantı) görünüm bilerek seçilmiştir: korunur
        const arrived = app.previous && app.previous.type;
        if (arrived && tag && lastTag !== tag && (sort === 'gallery' || sort === 'feed')) {
            const params = Object.assign({}, m.route.param());
            delete params.sort;
            lastTag = tag;
            setTimeout(() => m.route.set(app.route('tag', params), null, { replace: true }), 0);
            return;
        }
        lastTag = tag;
    });

    extend(IndexPage.prototype, 'oncreate', function () {
        if (app.forum.attribute('framioCategoryGalleryActive') !== '0') {
            const isCarouselMode = app.forum.attribute('framioTagLayoutMode') === 'carousel';
            if (isHomePage() && isCarouselMode && !isShowcase()) {
                document.body.classList.add('Framio-CarouselMode-Active');
            }
            if (isHomePage()) {
                document.body.classList.add('Framio-HomePage-Active');
            }
        }
    });

    // İstatistik widget'ının yerleşimi artık Forum İstatistikleri ayarlarından yönetiliyor

    override(IndexSidebar.prototype, 'navItems', function (original) {
        const items = original();
        if (items.has('allDiscussions')) {
            items.remove('allDiscussions');
        }

        if (items.has('tags')) {
            const tagsItem = items.get('tags');
            if (tagsItem && tagsItem.attrs) {
                tagsItem.attrs.icon = 'fas fa-home';
            }
        }

        items.add(
            'akis',
            <LinkButton href={app.route('index', { sort: 'feed' })} icon="fas fa-stream" active={app.current.get('routeName') === 'index' && m.route.param('sort') === 'feed'}>
                Akış
            </LinkButton>,
            90
        );

        if (app.forum.attribute('framioExploreActive') !== '0') {
            items.add(
                'explore',
                <LinkButton href={app.route('framio.explore')} icon="fas fa-compass" active={app.current.get('routeName') === 'framio.explore'}>
                    {app.forum.attribute('framioExploreTitle') || 'Keşfet'}
                </LinkButton>,
                75
            );
        }

        if (app.forum.attribute('framioGalleryActive') !== '0') {
            items.add(
                'gallery',
                <LinkButton href={app.route('index', { sort: 'gallery' })} icon="fas fa-camera-retro" active={app.current.get('routeName') === 'index' && m.route.param('sort') === 'gallery'}>
                    Galeri
                </LinkButton>,
                80
            );
        }

        // Menü yöneticisinde sıra tanımlıysa varsayılan sıralama uygulanmaz
        const origToArray = items.toArray.bind(items);
        const managed = (() => { try { return JSON.parse(app.forum.attribute('framioNavMenu') || '[]').length > 0; } catch (e) { return false; } })();
        if (!managed) items.toArray = function () {
            if (this.has('tags')) this.setPriority('tags', 100);
            if (this.has('akis')) this.setPriority('akis', 90);
            if (this.has('gallery')) this.setPriority('gallery', 80);
            if (this.has('following')) this.setPriority('following', 70);
            if (this.has('subscriptions')) this.setPriority('subscriptions', 70);
            if (this.has('fof-user-directory')) this.setPriority('fof-user-directory', 60);
            return origToArray();
        };

        return items;
    });

    extend(IndexPage.prototype, 'oncreate', function () {
        if (isHomePage()) {
            document.body.classList.add('Framio-HomePage-Active');
            if (app.forum.attribute('framioTagLayoutMode') === 'carousel') {
                document.body.classList.add('Framio-CarouselMode-Active');
            }
            if (app.forum.attribute('framioSliderActive') !== '0') {
                document.body.classList.add('Framio-Slider-Active');
            }
        }
    });

    extend(IndexPage.prototype, 'view', function (vdom) {
        if (vdom && vdom.attrs) {
            const sortParam = m.route.param('sort');
            const isIndex = app.current.get('routeName') === 'index';
            
            // Clean up all instances of the classes
            vdom.attrs.className = (vdom.attrs.className || '')
                .replace(/\bFramio-Feed-Active\b/g, '')
                .replace(/\bFramio-Gallery-Active\b/g, '')
                .replace(/\bSt-(Wide|Feed|All)\b/g, '')
                .trim();
            
            if (isWidePage()) vdom.attrs.className += ' St-Wide';
            // Paylaşımlar solda, forum bilgisi sağda
            // Bütün konular ve arama sonuçları: aynı düzen, solda konu listesi
            const isAll = isShowcase() && isIndex && !isHomePage() && sortParam !== 'gallery' && sortParam !== 'feed';
            if (isAll) vdom.attrs.className += ' St-Feed St-All';
            else if (isShowcase() && (isIndex ? sortParam === 'feed' : isWidePage() && categorySort() === 'feed')) vdom.attrs.className += ' St-Feed';

            if (isIndex && sortParam === 'feed') {
                vdom.attrs.className += ' Framio-Feed-Active';
            } else if (isIndex && sortParam === 'gallery') {
                vdom.attrs.className += ' Framio-Gallery-Active';
            }
        }
    });

    // Telefon kategori sayfası, Tartışmalar sekmesi: satırın solunda tartışmanın ilk fotoğrafı
    // (görsel stil değişkeniyle verilir; bkz. utils/mobileThumbs.applyDiscussionThumbs)
    extend('flarum/forum/components/DiscussionListItem', 'oncreate', function () {
        if (document.documentElement.classList.contains('MobileTagPage')) setTimeout(applyDiscussionThumbs, 0);
    });

    // Telefon kategori sayfası (onaylı maket 2b): büyük başlık kutusu yerine kategori başlığı
    override(IndexPage.prototype, 'hero', function (original) {
        try {
            // Flarum 2'de IndexPage.currentTag yok: kategori adresteki kısa addan bulunur
            const slug = app.current.get('routeName') === 'tag' ? String(m.route.param('tags') || '').toLowerCase() : '';
            const tag = slug && app.store.all('tags').find((t) => t.slug().toLowerCase() === slug);
            if (tag && !isShowcase() && window.matchMedia('(max-width: 767px)').matches) {
                document.documentElement.classList.add('MobileTagPage');
                return <MobileTagHeader category={tag} />;
            }
        } catch (e) {}
        document.documentElement.classList.remove('MobileTagPage');
        return original();
    });

    // Akış ve Galeri sayfalarının başlık alanı (admin → Akış & Galeri Sayfaları)
    override(IndexPage.prototype, 'hero', function (original) {
        const sortParam = m.route.param('sort');
        const isIndex = app.current.get('routeName') === 'index';
        if (!isIndex || (sortParam !== 'feed' && sortParam !== 'gallery')) return original();

        const defaults = {
            feed: { title: 'Akış', icon: 'fas fa-stream' },
            gallery: { title: 'Galeri', icon: 'fas fa-camera-retro' },
        };
        let all = {};
        try { all = JSON.parse(app.forum.attribute('framioPageHeroes') || '{}') || {}; } catch (e) {}
        const c = { active: true, align: 'center', size: 'normal', ...defaults[sortParam], ...(all[sortParam] || {}) };
        if (c.active === false) return null;

        const pad = { compact: '12px', normal: '24px', large: '48px' }[c.size] || '24px';
        const style = { paddingTop: pad, paddingBottom: pad, textAlign: c.align };
        if (c.bgColor) style.background = c.bgColor;
        if (c.bgImage) {
            style.backgroundImage = (c.overlay !== false ? 'linear-gradient(rgba(0,0,0,.45), rgba(0,0,0,.45)), ' : '') + 'url(' + c.bgImage + ')';
            style.backgroundSize = 'cover';
            style.backgroundPosition = 'center';
        }
        const color = c.textColor || (c.bgImage ? '#fff' : undefined);

        return m('header', { className: 'Hero TagHero Framio-PageHero Framio-PageHero--' + sortParam, style },
            m('div', { className: 'container' },
                m('div', { className: 'containerNarrow', style: { margin: c.align === 'center' ? '0 auto' : undefined, maxWidth: c.align === 'center' ? undefined : 'none' } }, [
                    c.title || c.icon ? m('h1', { className: 'Hero-title', style: { textAlign: c.align, marginBottom: c.subtitle ? '6px' : 0, color } }, [
                        c.icon ? m('i', { className: 'icon ' + c.icon, style: { marginRight: c.title ? '10px' : 0 } }) : null,
                        c.title,
                    ]) : null,
                    c.subtitle ? m('div', { className: 'Hero-subtitle', style: { textAlign: c.align, color, opacity: .85 } }, c.subtitle) : null,
                ])
            )
        );
    });

    // Dosyası silinmiş profil fotoğrafı kırık resim yerine boş yuvarlak olarak kalır (yeni tasarım)
    document.addEventListener('error', (e) => {
        const img = e.target;
        if (!img || img.tagName !== 'IMG' || !/avatar/i.test(img.className) || img.dataset.stBroken || !isShowcase()) return;
        img.dataset.stBroken = '1';
        img.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' fill='%23596172'/%3E%3Ccircle cx='20' cy='15' r='7' fill='%23fff'/%3E%3Cpath d='M6 38a14 14 0 0 1 28 0z' fill='%23fff'/%3E%3C/svg%3E";
    }, true);

    // Yeni tasarım: mesajlardaki künye alanlara ayrılır, Trivia başlıklı ve açılır olur
    const dressPost = function () {
        const body = isShowcase() && this.element && this.element.querySelector('.Post-body');
        if (!body) return;
        decoratePost(body);
        this.element.classList.toggle('is-authorOnline', !!this.element.querySelector('.PostUser-name .UserOnline'));
        // Künyenin simgesi: çekici, TIR ve kamyon kategorilerinde kamyon, diğerlerinde otobüs
        if (isSidePost()) layoutPost(this.element, body);
        body.classList.toggle('is-truck', !!(this.attrs.post && this.attrs.post.attribute('isTruck')));
    };
    extend('flarum/forum/components/CommentPost', 'oncreate', dressPost);
    extend('flarum/forum/components/CommentPost', 'onupdate', dressPost);

    installProfile();
    installPages();
    installTopicRows();
    installTopicPane();
    installDialogs();
    installComposer();
    installTopic();
    installMemberCard();

    // Yeni tasarım: konu sayfasında dik fotoğraflar kesilmeden gösterilir
    extend('flarum/forum/components/DiscussionPage', 'oncreate', function () {
        if (isShowcase()) this.stopTopicPhotos = watchTopicPhotos(this.element);
    });
    extend('flarum/forum/components/DiscussionPage', 'onremove', function () {
        if (this.stopTopicPhotos) this.stopTopicPhotos();
    });

    // Yeni tasarım: Akış, Galeri ve kategoriler ana sayfanın karşılama alanıyla açılır. Akış ve Galeri'nin yazısı
    // Yönetim → Akış & Galeri Sayfaları'ndan, kategorininki etiketin adı ve açıklamasından gelir.
    const pages = {
        feed: { title: 'Akış', text: 'Foruma gönderilen son paylaşımlar, en yenisi en üstte.', start: 8 },
        gallery: { title: 'Galeri', text: 'Forumda paylaşılan bütün araç fotoğrafları.', start: 4 },
    };
    override(IndexPage.prototype, 'hero', function (original) {
        const sort = m.route.param('sort');
        if (isShowcase() && app.current.get('routeName') === 'index' && pages[sort]) {
            const saved = pageHero(sort);
            if (saved.active === false) return null;
            return <HomeWelcome key={sort} page={{ ...pages[sort], title: saved.title || pages[sort].title, text: saved.subtitle || pages[sort].text }} />;
        }
        if (isShowcase() && app.current.get('routeName') === 'index' && !isHomePage()) {
            const q = m.route.param('q');
            const filter = q ? app.search.gambits.apply('discussions', { q }) : {};
            const unread = filter.unread && !filter.q;
            return <HomeWelcome key={'all-' + (q || '')} page={unread ? { title: 'Okunmamış konular', text: 'Son okuduğunuzdan beri yeni mesaj gelen konular.', start: 6 } : q ? { title: 'Arama sonuçları', text: '“' + q + '” için bulunan konular.', start: 6 } : { title: 'Bütün konular', text: 'Forumdaki konular, son mesajı en yeni olan en üstte.', start: 6 }} />;
        }
        if (!isWidePage()) return original();

        const slug = String(m.route.param('tags') || '').toLowerCase();
        const tag = app.store.all('tags').find((t) => t.slug().toLowerCase() === slug);
        if (!tag) return original();
        const parent = tag.parent();
        return (
            <HomeWelcome
                key={slug}
                page={{
                    slug: tag.slug(),
                    category: true,
                    title: tag.name(),
                    text: tag.description(),
                    parent: parent ? { title: shortTagName(parent), href: app.route('tag', { tags: parent.slug() }) } : null,
                }}
            />
        );
    });

    // Site içinden olmayan (silinmiş, adı değişmiş) bir kategoriye gelindi: sunucunun 404 sayfası gösterilsin, boş liste değil
    extend(IndexPage.prototype, 'oninit', () => {
        const slug = app.current.get('routeName') === 'tag' && m.route.param('tags');
        if (!slug || app.store.all('tags').some((t) => t.slug().toLowerCase() === slug.toLowerCase())) return;
        app.store.find('tags', slug, {}, { errorHandler: () => {} }).catch((e) => {
            if (e && e.status === 404 && m.route.param('tags') === slug) window.location.reload();
        });
    });

    extend(IndexPage.prototype, 'onremove', function () {
        document.body.classList.remove('Framio-HomePage-Active');
        document.body.classList.remove('Framio-CarouselMode-Active');
        document.body.classList.remove('Framio-Slider-Active');
    });

    extend(PageStructure.prototype, 'mainItems', function (items) {
        if (isHomePage() && isShowcase()) {
            items.add('framioHomeWelcome', <HomeWelcome />, 50);
            if (window.FramioAds) {
                items.add('framioAdAfterHero', <div className="container">{window.FramioAds.renderSlot('homepage_after_hero')}</div>, 35);
            }
            return;
        }

        if (isHomePage() && app.forum.attribute('framioSliderActive') !== '0') {
            // priority 50 is below 'hero' (100) and above 'container' (10)
            items.add('framioSlider', <HeroSlider />, 50);

            if (window.FramioAds) {
                items.add('framioAdAfterHero', <div className="container">{window.FramioAds.renderSlot('homepage_after_hero')}</div>, 35);
            }
        }
        
        if (isHomePage()) {
            // LatestActivity just above the main container (priority > 10)
            items.add('framioLatestActivity', <div className="container"><LatestActivity /></div>, 20);
        }
    });

    const injectToContentItems = function (items) {
        if (isHomePage()) {
            // Yeni tasarım: kategori şeridi, galeri, popülerler ve son mesajlar tek bileşende
            if (isShowcase()) {
                items.add('framioShowcase', <HomeShowcase />, 50);
                return;
            }

            // Priority reference for TagsPage:
            // tagTiles: 100
            
            // To be at the VERY BOTTOM (below categories), CustomHomepage must have priority < 100
            if (app.forum.attribute('framioGalleryActive') !== '0') {
                items.add('framioCustomHomepage', <CustomHomepage />, 50);
            }
        }
    };

    extend(IndexPage.prototype, 'contentItems', injectToContentItems);
    
    const TagsPage = (app.routes.tags && app.routes.tags.component) || (window.flarum && flarum.reg && flarum.reg.get('flarum-tags', 'forum/components/TagsPage'));
    if (TagsPage) {
        extend(TagsPage.prototype, 'oncreate', function () {
            if (isHomePage()) {
                document.body.classList.add('Framio-HomePage-Active');
                if (app.forum.attribute('framioTagLayoutMode') === 'carousel') {
                    document.body.classList.add('Framio-CarouselMode-Active');
                }
                if (app.forum.attribute('framioSliderActive') !== '0') {
                    document.body.classList.add('Framio-Slider-Active');
                }
            }
        });

        extend(TagsPage.prototype, 'onremove', function () {
            document.body.classList.remove('Framio-HomePage-Active');
            document.body.classList.remove('Framio-CarouselMode-Active');
            document.body.classList.remove('Framio-Slider-Active');
        });

        extend(TagsPage.prototype, 'contentItems', function (items) {
            injectToContentItems(items);
            
            const isCarouselMode = app.forum.attribute('framioTagLayoutMode') === 'carousel';

            if (isHomePage() && isCarouselMode && !isShowcase()) {
                items.add('framioTagCarousel', <TagCarousel />, 125);
            }
        });
    }

    override(DiscussionListState.prototype, 'sortMap', function (original) {
        const map = original();
        const currentRoute = app.current.get('routeName');
        
        if (currentRoute === 'tag' && app.forum.attribute('framioCategoryGalleryActive') !== '0') {
            const tagSlug = m.route.param('tags');
            const tag = app.store.all('tags').find(t => t.slug() === tagSlug);
            const isSecondary = tag && tag.parent() ? true : false;
            
            let overrides = {};
            try { overrides = JSON.parse(app.forum.attribute('framioTagGalleryOverrides') || '{}'); } catch(e) {}
            const tagOverride = overrides[tagSlug];
            const isCustom = tagOverride && tagOverride.override_active === '1';

            const isGalleryActive = isCustom 
                ? tagOverride.gallery_active !== '0' 
                : (isSecondary ? app.forum.attribute('framioSecondaryGalleryActive') !== '0' : app.forum.attribute('framioPrimaryGalleryActive') !== '0');
            
            const defaultSort = isCustom 
                ? tagOverride.default_sort || 'gallery' 
                : (isSecondary ? app.forum.attribute('framioSecondaryDefaultSort') || 'gallery' : app.forum.attribute('framioPrimaryDefaultSort') || 'gallery');

            if (isGalleryActive) {
                if (defaultSort === 'gallery') {
                    const newMap = { gallery: 'gallery', feed: 'feed' };
                    for (const key in map) newMap[key] = map[key];
                    return newMap;
                } else if (defaultSort === 'feed') {
                    const newMap = { feed: 'feed', gallery: 'gallery' };
                    for (const key in map) newMap[key] = map[key];
                    return newMap;
                } else {
                    const newMap = {};
                    for (const key in map) newMap[key] = map[key];
                    newMap['gallery'] = 'gallery';
                    newMap['feed'] = 'feed';
                    return newMap;
                }
            }
        } else if (currentRoute === 'index') {
            const newMap = {};
            for (const key in map) newMap[key] = map[key];
            newMap['feed'] = 'feed';
            newMap['gallery'] = 'gallery';
            return newMap;
        }
        
        return map;
    });

    override(DiscussionListState.prototype, 'requestParams', function (original) {
        const params = original();
        if (params.sort === 'gallery' || params.sort === 'feed') {
            delete params.sort;
        }
        return params;
    });

    override(DiscussionList.prototype, 'view', function (original) {
        const currentRoute = app.current.get('routeName');
        const state = this.attrs.state;

        if (currentRoute === 'index') {
            const sortParam = m.route.param('sort') || Object.keys(state.sortMap())[0];
            if (sortParam === 'feed') {
                return (
                    <div className={"DiscussionList" + (state.isSearchResults() ? " DiscussionList--searchResults" : "")}>
                        <div className="DiscussionList-FeedView">
                            <CategoryFeed sort={sortParam} />
                        </div>
                    </div>
                );
            }
            if (sortParam === 'gallery') {
                return (
                    <div className={"DiscussionList" + (state.isSearchResults() ? " DiscussionList--searchResults" : "")}>
                        <div className="DiscussionList-GalleryView">
                            {isShowcase() ? <PhotoWall key={gallerySource() || 'recent'} feed={gallerySource()} empty={Object.keys(galleryFilter()).length ? 'Bu seçime uyan fotoğraf yok. Filtrelerden birini kaldırın.' : undefined} /> : <CategoryGallery isMainGallery={true} sort={sortParam} />}
                        </div>
                    </div>
                );
            }
        }

        if (currentRoute === 'tag' && app.forum.attribute('framioCategoryGalleryActive') !== '0') {
            
            const tagSlug = m.route.param('tags');
            const tag = app.store.all('tags').find(t => t.slug() === tagSlug);
            const isSecondary = tag && tag.parent() ? true : false;
            
            let overrides = {};
            try { overrides = JSON.parse(app.forum.attribute('framioTagGalleryOverrides') || '{}'); } catch(e) {}
            const tagOverride = overrides[tagSlug];
            const isCustom = tagOverride && tagOverride.override_active === '1';

            const isGalleryActive = isCustom 
                ? tagOverride.gallery_active !== '0' 
                : (isSecondary ? app.forum.attribute('framioSecondaryGalleryActive') !== '0' : app.forum.attribute('framioPrimaryGalleryActive') !== '0');
                
            const showInOtherTabs = isCustom 
                ? tagOverride.other_tabs_active !== '0' 
                : (isSecondary ? app.forum.attribute('framioSecondaryOtherTabsActive') !== '0' : app.forum.attribute('framioPrimaryOtherTabsActive') !== '0');
                
            // Panelde seçilmemişse yeni tasarımda fotoğraflar altta: "Konular" sekmesi konularla başlasın
            const fallbackPosition = isShowcase() ? 'bottom' : 'top';
            const galleryPosition = (isCustom 
                ? tagOverride.position 
                : app.forum.attribute(isSecondary ? 'framioSecondaryGalleryPosition' : 'framioPrimaryGalleryPosition')) || fallbackPosition;

            if (!isGalleryActive) {
                return original();
            }

            const sortParam = m.route.param('sort') || Object.keys(state.sortMap())[0];
            
            if (sortParam === 'gallery') {
                return (
                    <div className={"DiscussionList" + (state.isSearchResults() ? " DiscussionList--searchResults" : "")}>
                        <div className="DiscussionList-GalleryView">
                            {isShowcase() ? (galleryView.of(tagSlug) === 'viewed' ? <PhotoWall key={VIEWED + tagSlug} feed={VIEWED + tagSlug} /> : <PhotoWall key={tagSlug} tagSlug={tagSlug} />) : <CategoryGallery tagSlug={tagSlug} isMainGallery={true} sort={sortParam} />}
                        </div>
                    </div>
                );
            }
            if (sortParam === 'feed') {
                return (
                    <div className={"DiscussionList" + (state.isSearchResults() ? " DiscussionList--searchResults" : "")}>
                        <div className="DiscussionList-FeedView">
                            <CategoryFeed tagSlug={tagSlug} sort={sortParam} />
                        </div>
                    </div>
                );
            }

            const origContent = original();
            
            if (showInOtherTabs) {
                return (
                    <div className="Framio-DiscussionList-WithGallery">
                        {galleryPosition === 'top' && (
                            <div className="DiscussionList-GalleryView" style={{ marginBottom: '30px' }}>
                                {isShowcase() ? <PhotoWall key={tagSlug} tagSlug={tagSlug} compact={true} /> : <CategoryGallery tagSlug={tagSlug} isMainGallery={false} sort={sortParam} />}
                            </div>
                        )}
                        
                        {origContent}
                        
                        {galleryPosition === 'bottom' && (
                            <div className="DiscussionList-GalleryView" style={{ marginTop: '30px' }}>
                                {isShowcase() ? <PhotoWall key={tagSlug} tagSlug={tagSlug} compact={true} /> : <CategoryGallery tagSlug={tagSlug} isMainGallery={false} sort={sortParam} />}
                            </div>
                        )}
                    </div>
                );
            }

            return origContent;
        }

        return original();
    });

    // Kategori içi & Galeri: sol menü yerine portfolyo tarzı 2 sütunlu açılır kategori menüsü + alt kategori şeridi
    extend(IndexPage.prototype, 'contentItems', function (items) {
        const routeName = app.current.get('routeName');
        const sortParam = m.route.param('sort');
        if (isWidePage()) {
            // Sekmeler araç çubuğunun (100) altında, galerinin (90) üstünde
            if (routeName === 'index') items.add('stHead', <GalleryHead />, 95);
            else items.add('stHead', <CategoryHead slug={String(m.route.param('tags') || '')} />, 96);
        } else if (routeName === 'tag' && isNewDesign()) {
            items.add('spottersCatMenu', <div className="Spotters-FeedTopBar"><PortfolioCategoryMenu tagSlug={m.route.param('tags')} /></div>, 170);
            items.add('spottersSubTags', <CategorySubTags />, 160);
        } else if (routeName === 'index' && sortParam === 'gallery' && isNewDesign()) {
            items.add('spottersCatMenu', <div className="Spotters-FeedTopBar"><PortfolioCategoryMenu label="Galeri" /></div>, 170);
        }
        // Aşama 4: alt kategori kartları (telefonda görünür)
        if (m.route.param('tags') && !isShowcase()) items.add('uaMobileCatTiles', <MobileCategoryTiles />, 150);
    });
});