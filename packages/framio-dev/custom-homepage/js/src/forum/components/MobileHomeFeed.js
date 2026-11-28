import app from 'flarum/forum/app';
import humanTime from 'flarum/common/helpers/humanTime';
import { siteLabel, photoFallbackTitle } from '../texts';

/**
 * Aşama 2 — Telefon ana sayfası: hero, kategori kartları, "Son Gönderilen Mesajlar" kartları.
 * Masaüstündeki tablonun sütunları (kullanıcı, içerik bilgisi, konu başlığı, cevap) kartta yaşar.
 * CustomHomepage örneğinden veri ve yardımcıları (galleryPosts, getSizedUrl, openMobileLightbox...) alır.
 */

const svg = (children, size = 22, extra = {}) =>
    m('svg', Object.assign({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, extra), children);

const ICONS = {
    bus: 'M4 5h16v11H4zM4 11h16M7 19v-3M17 19v-3',
    minibus: 'M3 14l2-6h14l2 6M3 14v4h18v-4M7 18v2M17 18v2',
    city: 'M3 21V9l6-3v15M9 21V12l6-3v12M15 21V5l6-2v16',
    truck: 'M2 6h12v9H2zM14 9h4l3 3v3h-7M6 18.5a1.5 1.5 0 100-.01M17 18.5a1.5 1.5 0 100-.01',
    chat: 'M4 5h16v11H9l-5 4z',
    info: 'M12 3a9 9 0 100 18 9 9 0 000-18M12 11v5M12 8v.01',
};

const GRADIENTS = [
    'linear-gradient(135deg,#800000,#3b0000)',
    'linear-gradient(135deg,#3a3f47,#15171a)',
    'linear-gradient(135deg,#7a2a1a,#2e1008)',
    'linear-gradient(135deg,#4a4a4a,#161616)',
    'linear-gradient(135deg,#5a1a1a,#1d0a0a)',
    'linear-gradient(135deg,#2b2f36,#0f1114)',
];

const iconFor = (name) => {
    const n = (name || '').toLocaleLowerCase('tr');
    if (n.indexOf('tır') !== -1 || n.indexOf('kamyon') !== -1 || n.indexOf('çekici') !== -1) return ICONS.truck;
    if (n.indexOf('şehiriçi') !== -1 || n.indexOf('şehir içi') !== -1) return ICONS.city;
    if (n.indexOf('turizm') !== -1 || n.indexOf('servis') !== -1) return ICONS.minibus;
    if (n.indexOf('şehirlerarası') !== -1) return ICONS.bus;
    if (n.indexOf('forum') !== -1 || n.indexOf('genel') !== -1) return ICONS.info;
    return ICONS.chat;
};

/** "Firma | Plaka / Model / Şehir / 'yy" künyesini mesaj gövdesinden okur. */
export function parseKunye(html) {
    if (!html) return null;
    const box = document.createElement('div');
    box.innerHTML = String(html).replace(/<img[^>]*>/gi, '');
    const rows = Array.prototype.map.call(box.querySelectorAll('li strong'), (e) => e.textContent.trim()).filter(Boolean);
    if (!rows.length) return null;
    let firm = rows[0];
    let plate = '';
    if (firm.indexOf('|') !== -1) {
        const parts = firm.split('|');
        firm = parts[0].trim();
        plate = parts.slice(1).join('|').trim();
    }
    return { firm, plate, model: rows[1] || '', place: rows[2] || '' };
}

/** Masaüstündeki hero slider'ın fotoğrafları (admin → Slider): { url, discussionId, postNumber } */
const sliderPhotos = () => {
    let raw = [];
    try {
        raw = JSON.parse(app.forum.attribute('framioSliderData') || '[]');
    } catch (e) {}
    return (raw || []).filter((x) => x && x.url && String(x.url).trim() !== '').slice(0, 8);
};

/** Slaytları 5 sn'de bir değiştirir; sayfa değişince ya da sekme gizliyken durur. */
const startHeroTimer = (ctx, n) => {
    if (n < 2 || ctx._heroTimer) return;
    ctx._heroTimer = setInterval(() => {
        if (!document.querySelector('.UA-Hero')) {
            clearInterval(ctx._heroTimer);
            ctx._heroTimer = null;
            return;
        }
        if (document.hidden) return;
        ctx.mobHero = ((ctx.mobHero || 0) + 1) % n;
        m.redraw();
    }, 5000);
};

const renderHero = (ctx, posts) => {
    let photos = sliderPhotos();
    if (!photos.length) {
        // Yedek: slider tanımlı değilse son paylaşımların fotoğrafları
        photos = posts
            .filter((p) => p.images && p.images[0])
            .slice(0, 6)
            .map((p) => ({ url: ctx.getSizedUrl(p.images[0], 800), discussionId: p.discussion_id, postNumber: p.post_number }));
    }

    const n = photos.length;
    const idx = n ? (ctx.mobHero || 0) % n : 0;
    startHeroTimer(ctx, n);

    const title = app.forum.attribute('welcomeTitle') || siteLabel();
    const text = app.forum.attribute('welcomeMessage') || '';
    const ph = photos[idx];
    const openPath = ph && ph.discussionId ? `/d/${ph.discussionId}${ph.postNumber ? '/' + ph.postNumber : ''}` : null;

    return m('section.UA-Hero', { 'aria-label': 'Öne çıkan' }, [
        photos.map((x, i) => m('img.UA-Hero-bg' + (i === idx ? '.is-on' : ''), { key: i, src: x.url, alt: '', loading: i === 0 ? 'eager' : 'lazy' })),
        m('div.UA-Hero-shade'),
        openPath ? m('a.UA-Hero-link', { href: openPath, 'aria-label': 'Fotoğrafı aç', onclick: (e) => { e.preventDefault(); m.route.set(openPath); } }) : null,
        m('div.UA-Hero-body', [
            m('h2.UA-Hero-title', title),
            text ? m('p.UA-Hero-text', text) : null,
            m('button.UA-Hero-btn', { type: 'button', onclick: () => m.route.set(app.route('index', { sort: 'gallery' })) }, 'Fotoğrafları keşfet'),
        ]),
        n > 1
            ? m(
                  'div.UA-Hero-dots',
                  photos.map((x, i) =>
                      m('button.UA-Hero-dotBtn', { type: 'button', 'aria-label': 'Slayt ' + (i + 1), 'aria-current': i === idx ? 'true' : null, onclick: () => { ctx.mobHero = i; } }, m('span.UA-Hero-dot' + (i === idx ? '.is-on' : '')))
                  )
              )
            : null,
    ]);
};

const renderCategories = () => {
    const tags = ((app.store && app.store.all('tags')) || [])
        .filter((t) => !t.isChild() && !(t.isHidden && t.isHidden()))
        .sort((a, b) => (a.position() ?? 999) - (b.position() ?? 999));
    if (!tags.length) return null;

    let covers = {};
    try {
        covers = JSON.parse(app.forum.attribute('framioTagCovers') || '{}');
    } catch (e) {}

    return m('section.UA-HomeSection', [
        m('div.UA-SectionHead', [m('h2.UA-SectionTitle', 'Kategoriler')]),
        m(
            'div.UA-CatRow',
            tags.map((tag, i) => {
                const cover = covers[tag.id()] || (typeof tag.backgroundUrl === 'function' ? tag.backgroundUrl() : null);
                const count = tag.discussionCount ? tag.discussionCount() : 0;
                return m(
                    'button.UA-CatCard',
                    { type: 'button', style: { background: GRADIENTS[i % GRADIENTS.length] }, onclick: () => m.route.set(app.route.tag(tag)) },
                    [
                        cover ? m('img.UA-CatCard-img', { src: cover, alt: '', loading: 'lazy' }) : null,
                        m('span.UA-CatCard-shade'),
                        svg([m('path', { d: iconFor(tag.name()) })], 26, { class: 'UA-CatCard-icon' }),
                        m('span.UA-CatCard-text', [m('span.UA-CatCard-name', tag.name()), m('span.UA-CatCard-count', count + ' konu')]),
                    ]
                );
            })
        ),
    ]);
};

const renderCard = (ctx, post, index) => {
    const img = post.images && post.images[0];
    if (!img) return null;

    const title = ctx.decodeHtml(post.discussionTitle || img.title || photoFallbackTitle());
    const author = post.username || (app.forum.attribute('title') || '');
    const discussionId = post.discussionId || post.discussion_id;
    const discussionUrl = discussionId ? `/d/${discussionId}${post.post_number ? '/' + post.post_number : ''}` : '/';
    const kunye = post._kunye || (post._kunye = parseKunye(post.postContentHtml));
    const count = post.images.length;
    const hot = typeof post.replies === 'number' && post.replies >= 20;

    return m('article.UA-HomeCard', { key: post.group_id || index }, [
        m('div.UA-HomeCard-head', [
            m('button.UA-HomeCard-author', { type: 'button', onclick: () => m.route.set(discussionUrl) }, [
                post.avatarUrl ? m('img.UA-HomeCard-avatar', { src: post.avatarUrl, alt: '' }) : m('span.UA-HomeCard-avatar.is-letter', author.charAt(0).toUpperCase()),
                m('span.UA-HomeCard-who', [m('span.UA-HomeCard-user', author), post.createdAt ? m('span.UA-HomeCard-time', humanTime(post.createdAt)) : null]),
            ]),
            m(
                'button.UA-HomeCard-more',
                { type: 'button', 'aria-label': 'Konuya git', onclick: () => m.route.set(discussionUrl) },
                svg([m('circle', { cx: 5, cy: 12, r: 1.8, fill: 'currentColor' }), m('circle', { cx: 12, cy: 12, r: 1.8, fill: 'currentColor' }), m('circle', { cx: 19, cy: 12, r: 1.8, fill: 'currentColor' })], 22)
            ),
        ]),

        m('div.UA-HomeCard-media', [
            m('button.UA-HomeCard-photo', { type: 'button', 'aria-label': 'Fotoğrafı büyüt', onclick: () => ctx.openMobileLightbox(post, index, false) }, m('img', { src: ctx.getSizedUrl(img, 800), alt: title, loading: index < 2 ? 'eager' : 'lazy' })),
            m('a.UA-HomeCard-hq', { href: String(ctx.getSizedUrl(img, 800) || '').replace(/([?&])w=\d+&?/, '$1').replace(/[?&]$/, ''), target: '_blank', rel: 'noopener', 'aria-label': 'Yüksek kalitede aç' }, 'Yüksek Kalite'),
            count > 1 ? m('span.UA-HomeCard-count', '1 / ' + count) : null,
            m('button.UA-HomeCard-info', { type: 'button', 'aria-label': 'EXIF ve künye', onclick: () => ctx.openMobileLightbox(post, index, true) }, 'i'),
        ]),

        m('div.UA-HomeCard-body', [
            m('h3.UA-HomeCard-title', [hot ? svg([m('path', { d: 'M12 2c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-9z', fill: 'currentColor', stroke: 'none' })], 16, { class: 'UA-HomeCard-hot' }) : null, title]),
            kunye
                ? m('p.UA-HomeCard-info-line', [
                      svg([m('rect', { x: 3, y: 7, width: 18, height: 13, rx: 2 }), m('circle', { cx: 12, cy: 13.5, r: 3.5 }), m('path', { d: 'M8 7l1.5-3h5L16 7' })], 14),
                      m('span', [kunye.firm, kunye.plate ? ' | ' + kunye.plate : ''].join('')),
                  ])
                : null,
        ]),

        m('div.UA-HomeCard-foot', [
            m('button.UA-HomeCard-open', { type: 'button', onclick: () => m.route.set(discussionUrl) }, 'Konuyu aç'),
            typeof post.replies === 'number' ? m('span.UA-HomeCard-replies', post.replies + ' cevap') : null,
            m('button.UA-HomeCard-act', { type: 'button', 'aria-label': 'Beğen', onclick: () => m.route.set(discussionUrl) }, svg([m('path', { d: 'M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z' })], 24)),
            m(
                'button.UA-HomeCard-act',
                {
                    type: 'button',
                    'aria-label': 'Paylaş',
                    onclick: () => {
                        if (navigator.share) navigator.share({ title, url: window.location.origin + discussionUrl }).catch(() => {});
                        else m.route.set(discussionUrl);
                    },
                },
                svg([m('path', { d: 'M21 3L3 10l7 3 3 7z' })], 22)
            ),
        ]),
    ]);
};

export default function renderMobileHome(ctx) {
    const posts = (ctx.galleryPosts || []).slice(0, Math.max(ctx.visibleLimit || 0, 10));

    return m('div.UA-MobileFeed.UA-Home', [
        ctx.loadingGallery ? m('div.UA-HomeSkeleton', [m('div.UA-HomeSkeleton-hero'), m('div.UA-HomeSkeleton-card'), m('div.UA-HomeSkeleton-card')]) : renderHero(ctx, posts),
        renderCategories(),

        m('section.UA-HomeSection', [
            m('div.UA-SectionHead', [
                m('h2.UA-SectionTitle', 'Son Gönderilen Mesajlar'),
                m('button.UA-SectionLink', { type: 'button', onclick: () => m.route.set(app.route('index', { sort: 'gallery' })) }, 'Tümü ›'),
            ]),
            ctx.loadingGallery ? null : m('div.UA-HomeStream', posts.map((p, i) => renderCard(ctx, p, i))),
        ]),

        // Aşağı kaydırdıkça yeni gönderiler otomatik yüklenir; hepsi bitince galeriye giden düğme çıkar
        !ctx.loadingGallery && posts.length > 0 && posts.length < (ctx.galleryPosts || []).length
            ? m('div.UA-HomeSentinel', {
                  style: { height: '60px' },
                  oncreate: (vnode) => {
                      if (!window.IntersectionObserver) { ctx.loadMore(); return; }
                      vnode.state.io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) ctx.loadMore(); }, { rootMargin: '600px 0px' });
                      vnode.state.io.observe(vnode.dom);
                  },
                  // Gönderi eklendikçe yeniden gözlenir (kenarda kaldıysa tekrar yükler)
                  onupdate: (vnode) => { if (vnode.state.io) { vnode.state.io.unobserve(vnode.dom); vnode.state.io.observe(vnode.dom); } },
                  onremove: (vnode) => vnode.state.io && vnode.state.io.disconnect(),
              })
            : !ctx.loadingGallery && posts.length > 0
            ? m('div.UA-MobileFeed-footer', m('button.UA-HomeMore', { type: 'button', onclick: () => m.route.set('/all', { sort: 'gallery' }) }, 'Daha fazla göster'))
            : null,
    ]);
}
