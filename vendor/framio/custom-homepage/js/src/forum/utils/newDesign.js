import app from 'flarum/forum/app';

/** Yeni tasarım açık mı? (Yönetim → Genel & Metinler → Yeni tasarım). Kapalıyken eski görünüm aynen çalışır. */
export const isNewDesign = () => app.forum.attribute('framioNewDesign') === '1';

/** Görünüm: Ulaşım Arşiv mi? (Yönetim → Genel → Görünüm). Bileşenleri components/arsiv, stilleri less/arsiv altında. */
export const isArchive = () => isNewDesign() && app.forum.attribute('framioSkin') === 'arsiv';

/** Künye fotoğrafın yanında mı, altında mı; ana sayfada genişleyen pano mu, kartlar mı (Support/Layout.php) */
export const isSidePost = () => isNewDesign() && app.forum.attribute('framioPostLayout') === 'yan';
export const isPanorama = () => isNewDesign() && app.forum.attribute('framioHomeCards') === 'pano';

/** Fotoğraf penceresi tam ekran mı (less/pencere-tam.less), yan panelli mi */
export const isFullViewer = () => isNewDesign() && app.forum.attribute('framioViewer') === 'tam';

const phoneQuery = window.matchMedia('(max-width: 767px)');
export const isPhone = () => phoneQuery.matches;

// Kırılım geçilince (pencere daralınca / telefon döndürülünce) doğru ana sayfa çizilsin
if (phoneQuery.addEventListener) phoneQuery.addEventListener('change', () => m.redraw());

/** Yeni tasarımın bileşenleri: bilgisayar, tablet ve telefonda aynı; telefona göre yerleşim less/phone.less'te */
export const isShowcase = isNewDesign;

/** Kapaklı, tam genişlik düzen: kategori sayfaları ve Galeri (Akış ve arama sonuçları eski düzende kalır) */
export const isWidePage = () => {
  if (!isShowcase()) return false;
  const route = app.current.get('routeName');
  return route === 'tag' || (route === 'index' && m.route.param('sort') === 'gallery');
};

/**
 * Kategori şeridi için kısa ad: önce admin'deki "Mobil kategori çipleri" (kısa-adres = Ad),
 * yoksa uzun addan "Fotoğrafları" ve "ve Haberler" kalıpları düşürülür.
 */
export function shortTagName(tag) {
  const lines = String(app.forum.attribute('framioChipNames') || '').split('\n');
  for (const line of lines) {
    const i = line.indexOf('=');
    if (i > 0 && line.slice(0, i).trim() === tag.slug() && line.slice(i + 1).trim()) return line.slice(i + 1).trim();
  }
  return tag
    .name()
    .split(' - ')
    .pop()
    .replace(/\s+Fotoğrafları/i, '')
    .replace(/\s+ve Haberler$/i, '')
    .trim();
}
