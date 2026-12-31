import app from 'flarum/forum/app';

/**
 * Framio Custom Homepage'in "Yeni tasarım"ı açık mı (768px ve üstü)? Açıksa karşılama alanı bileşenini döndürür;
 * eklenti yoksa ya da kapalıysa null: /arac sayfaları kendi özgün görünümüyle çalışır.
 */
export default function showcaseWelcome() {
  const s = window.FramioShowcase;
  return s && s.isShowcase() ? s.Welcome : null;
}

/** Tam adresten forum içi yol: Link bileşeni sayfayı yenilemeden açsın */
export function localPath(url) {
  const base = app.forum.attribute('baseUrl');
  return url.indexOf(base) === 0 ? url.slice(base.length) || '/' : url;
}
