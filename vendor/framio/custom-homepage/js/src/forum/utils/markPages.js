/**
 * Mesajlar, sosyal yönetim, kaydedilenler ve topluluk sayfaları <html> üstünde işaretlenir (Has-Dm, Has-Sy, Has-Ek, Has-Tp).
 * Stillerde .St-New:has(.Dm-page) yazmak, sayfadaki her küçük değişiklikte bütün stili yeniden hesaplatıyordu (~45 ms).
 */
const PAGES = { Dm: '.Dm-page', Sy: '.Sy-page', Ek: '.Ek-saved', Tp: '.Tp-page' };

export default function markPages() {
  const root = document.getElementById('app') || document.body;
  const html = document.documentElement.classList;
  const names = Object.keys(PAGES);
  let last = '';
  const mark = () => {
    const now = names.filter((k) => root.querySelector(PAGES[k])).join(' ');
    if (now === last) return;
    last = now;
    names.forEach((k) => html.toggle('Has-' + k, now.split(' ').includes(k)));
  };
  // Çizimden önce çalışır: sayfa bir an bile işaretsiz görünmez
  new MutationObserver(mark).observe(root, { childList: true, subtree: true });
  mark();
}
