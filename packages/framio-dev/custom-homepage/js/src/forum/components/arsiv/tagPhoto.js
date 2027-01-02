import app from 'flarum/forum/app';
import ShowcaseGallery from '../ShowcaseGallery';
import coverUrl from '../../../common/coverUrl';
import { cachedCovers, loadCovers } from '../../utils/covers';

// Yalnız eşleştirme yöntemleri için: çizilmez
const helper = Object.create(ShowcaseGallery.prototype);
helper.coverOverrides = [];
const asked = {};

/** Yönetim → Kategori Kartları'nda seçilen kapak; yoksa kategorinin en çok görüntülenen fotoğrafı */
export default function tagPhoto(tag, width) {
  let saved = {};
  try {
    saved = JSON.parse(app.forum.attribute('framioTagCovers') || '{}') || {};
  } catch (e) {}
  const own = saved[tag.id()] || saved[tag.slug()];
  const url = own && (typeof own === 'string' ? own : own.url || own.image);
  if (url) return coverUrl(url, width);

  const slug = tag.slug();
  const ready = cachedCovers(slug);
  if (!ready && !asked[slug]) {
    asked[slug] = true;
    loadCovers(slug, helper).then(() => m.redraw());
  }
  const g = ready && ready.groups[0];
  return g ? helper.getSizedUrl(g.images[0], width) : '';
}

const order = (a, b) => (a.position() ?? 999) - (b.position() ?? 999);
const roots = () => app.store.all('tags').filter((t) => t.position() !== null && !t.isChild()).sort(order);

/** { vehicles, rest }: panoda yan yana duran fotoğraf kategorileri ve kalanlar */
export function categories() {
  const wanted = String(app.forum.attribute('framioPanorama') || '').split(/[\s,]+/).filter(Boolean);
  const all = roots();
  const vehicles = wanted.length ? wanted.map((s) => all.find((t) => t.slug() === s)).filter(Boolean) : all.filter((t) => /foto/i.test(t.slug() + t.name())).slice(0, 4);
  return { vehicles, rest: all.filter((t) => !vehicles.includes(t)) };
}

/** Alt kategoriler; "Diğer konular" ve "Arşiv içerikleri" kısa listede yer almaz */
export const children = (tag) =>
  app.store.all('tags').filter((t) => t.parent() && t.parent().id() === tag.id()).sort(order);
export const brands = (tag) => children(tag).filter((t) => !/di[ğg]er|ar[şs]iv/i.test(t.name()));
