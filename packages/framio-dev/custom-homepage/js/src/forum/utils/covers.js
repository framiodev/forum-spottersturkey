import app from 'flarum/forum/app';

/**
 * Günün en çok görüntülenen fotoğrafları (sunucuda her gece yenilenir: Explore::covers).
 * Karşılama alanı (HomeWelcome) kullanır; kategoride o kategorinin fotoğrafları gelir.
 */
const cache = {}; // kısa ad → { day, groups, ratios }
const today = () => new Date().toDateString();

export const cachedCovers = (slug = '') => (cache[slug] && cache[slug].day === today() ? cache[slug] : null);

/** @param gallery ShowcaseGallery örneği (toGroups / getDisplayUrl için) */
export function loadCovers(slug, gallery) {
  return app
    .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/explore', params: { section: 'covers', tag: slug || undefined } })
    .then((doc) => {
      const byId = {};
      gallery.toGroups(doc).forEach((g) => (byId[String(g.real_post_id)] = g));
      const groups = (doc.meta.explore.covers.ids || []).map((id) => byId[String(id)]).filter(Boolean);
      const dims = doc.meta.spotterExifMap || {};
      const ratios = groups.map((g) => {
        let file = gallery.getDisplayUrl(g.images[0]).split('?')[0].split('/').pop();
        try {
          file = decodeURIComponent(file);
        } catch (e) {}
        const d = dims['dim_' + file] || dims['dim_' + file.replace(/^thumb_/, '')];
        return d && d[1] ? d[0] / d[1] : 1.5;
      });
      return (cache[slug] = { day: today(), groups, ratios });
    })
    .catch(() => ({ groups: [], ratios: [] }));
}
