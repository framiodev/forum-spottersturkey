import { isPhone } from '../../utils/newDesign';

/**
 * Ekranda tek gönderi: kaydırma iki gönderinin arasında durursa çoğu görünen gönderi yerine oturur.
 * Yalnız kullanıcının kendi kaydırmasında çalışır; yazı yazarken, pencere açıkken ve telefonda karışmaz.
 * Yerleşim less/yan-kunye.less içinde (--ekran).
 */
const SLOTS = '.PostStream-item > .Post.Ua-split, .CategoryFeed-Container .Post.Ua-split';
let timer;
let byUser = false;

export default function onePost() {
  const moved = () => (byUser = true);
  window.addEventListener('wheel', moved, { passive: true });
  window.addEventListener('keydown', (e) => /^(Arrow(Up|Down)|Page(Up|Down)| )$/.test(e.key) && moved());
  window.addEventListener(
    'scroll',
    () => {
      clearTimeout(timer);
      if (byUser) timer = setTimeout(settle, 170);
    },
    { passive: true }
  );
}

function settle() {
  byUser = false;
  if (isPhone() || document.querySelector('.Modal, .Viewer, .Composer.visible, .Dropdown.open')) return;
  const active = document.activeElement;
  if (active && active.matches('input, textarea, [contenteditable="true"]')) return;

  const top = (document.getElementById('header') || {}).offsetHeight || 0;
  const bottom = window.innerHeight;
  const room = bottom - top;
  for (const post of document.querySelectorAll(SLOTS)) {
    const box = post.getBoundingClientRect();
    const seen = Math.min(box.bottom, bottom) - Math.max(box.top, top);
    if (seen < room * 0.5) continue;
    // Ekrandan uzun gönderinin (altında yazı olan) içinde serbestçe gezilir
    const tall = box.height > room + 4;
    if (tall && box.top <= top && box.bottom >= bottom) return;
    const gap = tall && box.top < top ? box.bottom - bottom : box.top - top;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (Math.abs(gap) > 2) window.scrollBy({ top: gap, behavior: still ? 'auto' : 'smooth' });
    return;
  }
}
