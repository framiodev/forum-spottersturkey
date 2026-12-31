import app from 'flarum/forum/app';

/** Fotoğraf görünümü, sayfa başına ('' = Galeri, yoksa kategori): 'recent' | 'viewed'. Gidip gelince korunur. */
const views = {};
export const galleryView = {
  of: (slug = '') => views[slug] || 'recent',
  set: (slug, name) => {
    views[slug || ''] = name;
  },
};

/** Kategori / Galeri fotoğraf duvarının verisi (PhotoWall). slug boşsa bütün forum; VIEWED + slug ise en çok görüntülenenler. */
export const VIEWED = '@viewed';
const FILTERED = '@filtre?';

/** Galeri filtreleri ve adresteki adları: /all?sort=gallery&marka=man&sehir=ankara */
export const FILTERS = { brand: 'marka', city: 'sehir', year: 'yil', camera: 'kamera', lens: 'lens' };
let filter = {};

/** Seçili filtreler adresten okunur; büyük görünüm açıkken adres konuya döndüğü için son bilinen hali geçerli kalır */
export function galleryFilter() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('sort') === 'gallery') {
    filter = {};
    Object.keys(FILTERS).forEach((key) => {
      const value = params.get(FILTERS[key]);
      if (value) filter[key] = value;
    });
  }
  return filter;
}

export function setGalleryFilter(next) {
  const params = new URLSearchParams(window.location.search);
  Object.keys(FILTERS).forEach((key) => (next[key] ? params.set(FILTERS[key], next[key]) : params.delete(FILTERS[key])));
  window.history.replaceState(window.history.state, '', window.location.pathname + '?' + params);
}

/** Galeri duvarının liste adı: görünüm + filtreler */
export function gallerySource() {
  const active = galleryFilter();
  const view = galleryView.of();
  if (!Object.keys(active).length) return view === 'viewed' ? VIEWED : '';
  return FILTERED + new URLSearchParams({ view, ...active });
}

/** Üyenin ya da konunun fotoğrafları: ownedFeed('user', 1) */
export const ownedFeed = (kind, id) => FILTERED + new URLSearchParams({ view: 'recent', [kind]: id });

const feeds = new Map();
const FRESH_MS = 30000;

window.addEventListener('framio:posted', () => feeds.clear());

export function getFeed(slug = '') {
  if (!feeds.has(slug)) feeds.set(slug, { groups: [], loading: true, busy: false, hasMore: false, failed: false, received: 0, at: 0 });
  return feeds.get(slug);
}

/** @param gallery ShowcaseGallery örneği (toGroups için) */
export function loadFeed(slug, gallery, more = false) {
  const feed = getFeed(slug);
  if (feed.busy || (!more && feed.at && Date.now() - feed.at < FRESH_MS)) return;
  feed.busy = true;
  const viewed = slug.startsWith(VIEWED);
  const filtered = slug.startsWith(FILTERED);
  const offset = more ? feed.received : undefined;
  let params = { tag: slug || undefined, offset };
  if (viewed) params = { section: 'viewed', tag: slug.slice(VIEWED.length) || undefined };
  if (filtered) params = { section: 'gallery', offset, ...Object.fromEntries(new URLSearchParams(slug.slice(FILTERED.length))) };

  app
    .request({
      method: 'GET',
      url: app.forum.attribute('apiUrl') + (viewed || filtered ? '/framio/explore' : '/framio/category-posts'),
      params,
    })
    .then((doc) => {
      let groups = gallery.toGroups(doc);
      const picked = viewed ? doc.meta.explore.viewed : filtered ? doc.meta.explore.gallery : null;
      if (picked) {
        // Belge mesajları tarihe göre verir; asıl sıra kimlik listesindedir
        const order = picked.ids.map(String);
        const at = (g) => order.indexOf(String(g.real_post_id));
        groups = groups.filter((g) => at(g) >= 0).sort((a, b) => at(a) - at(b));
      }
      const count = picked ? picked.ids.length : (doc.data || []).length;
      if (more) {
        const seen = new Set(feed.groups.map((g) => g.group_id));
        feed.groups = feed.groups.concat(groups.filter((g) => !seen.has(g.group_id)));
        feed.received += count;
      } else {
        feed.groups = groups;
        feed.received = count;
        feed.at = Date.now();
      }
      feed.hasMore = !!(picked ? picked.hasMore : doc.meta && doc.meta.hasMore);
      feed.total = picked ? picked.total : undefined;
      feed.failed = false;
    })
    .catch(() => {
      feed.failed = true;
    })
    .finally(() => {
      feed.loading = false;
      feed.busy = false;
      m.redraw();
    });
}

/** Akış ve Galeri başlık ayarı (admin → Akış & Galeri Sayfaları) */
export function pageHero(sort) {
  try {
    return (JSON.parse(app.forum.attribute('framioPageHeroes') || '{}') || {})[sort] || {};
  } catch (e) {
    return {};
  }
}
