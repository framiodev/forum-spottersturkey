import app from 'flarum/forum/app';

const tagSlug = () => app.forum.attribute('framio-upload-exif.city_tag_slug') || 'sehirici-ulasim-araclari-fotograflari';

/** Adreste ya da etikette şehir içi geçiyor mu ("sehir-ici-otobusler") */
export const isCitySlug = (slug) => !!slug && (slug.includes(tagSlug()) || slug.includes('sehirici') || slug.includes('sehir-ici'));

/** Şehir içi araç konusu: etiketi ya da konunun kendi adresi şehir içi. Künye bu konularda filo kodu ve hat ister. */
export function isCityDiscussion(discussion) {
  if (!discussion) return false;
  const slug = typeof discussion.slug === 'function' ? discussion.slug() : '';
  const tags = typeof discussion.tags === 'function' ? discussion.tags() : null;
  return isCitySlug(slug) || (Array.isArray(tags) && tags.some((t) => t && typeof t.slug === 'function' && isCitySlug(t.slug())));
}
