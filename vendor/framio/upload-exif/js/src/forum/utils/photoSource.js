import app from 'flarum/forum/app';
import ArchivePickerModal, { hasArchiveSources } from '../components/ArchivePickerModal';
import drive from '../assistant/drive';
import folder from '../assistant/folder';

/** Bilgisayardaki bağlı klasörler tarayıcıda saklanır; menü açılmadan önce okunmuş olmalı */
export const loadSources = () => {
  if (app.session.user && folder.list === null) Promise.resolve(folder.load()).catch(() => {});
};

const hasDrive = () => {
  try {
    return drive.roots().length > 0;
  } catch (e) {
    return false;
  }
};

let closeOpen = null;

/**
 * Fotoğraf nereden seçilsin? Bağlı Drive'ı ya da klasörü olmayan üyeye sorulmaz, doğrudan cihaz açılır.
 *
 * @param {Element} anchor basılan düğme; menü onun yanında açılır
 * @param {{ device: () => void, archive: () => void }} pick
 */
export function askSource(anchor, pick) {
  const again = closeOpen && closeOpen.anchor === anchor;
  if (closeOpen) closeOpen();
  if (again) return;
  if (!app.session.user || !hasArchiveSources()) return pick.device();

  const menu = document.createElement('div');
  menu.className = 'PhotoSource';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Fotoğraf kaynağı');
  const option = (icon, text, run) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.innerHTML = `<i class="${icon}" aria-hidden="true"></i><span>${text}</span>`;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      close();
      run();
    });
    menu.appendChild(b);
    return b;
  };
  option('far fa-image', 'Cihazdan seç', pick.device);
  option(hasDrive() ? 'fab fa-google-drive' : 'fas fa-folder-open', hasDrive() ? 'Drive ve klasörlerimden seç' : 'Klasörlerimden seç', pick.archive);

  // Pencere klavye odağını kendi içinde tutar: menü de onun içinde durur
  (anchor.closest('.Modal') || document.body).appendChild(menu);
  const place = () => {
    if (!anchor.isConnected) return close();
    const a = anchor.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = menu;
    // Solda duran düğmede sola, sağda durandakinde sağa hizalanır
    const side = (a.left + a.right) / 2 < window.innerWidth / 2 ? a.left : a.right - w;
    const left = Math.max(8, Math.min(side, window.innerWidth - w - 8));
    const top = a.bottom + 6 + h <= window.innerHeight - 8 ? a.bottom + 6 : Math.max(8, a.top - h - 6);
    menu.style.left = '0px';
    menu.style.top = '0px';
    // Dönüştürülmüş bir üst öğe varsa sabit konum ona göre hesaplanır
    const zero = menu.getBoundingClientRect();
    menu.style.left = left - zero.left + 'px';
    menu.style.top = top - zero.top + 'px';
  };

  const outside = (e) => {
    if (!menu.contains(e.target) && !anchor.contains(e.target)) close();
  };
  const keys = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
      if (anchor.focus) anchor.focus();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopImmediatePropagation();
      const items = [...menu.children];
      items[(items.indexOf(document.activeElement) + 1) % items.length].focus();
    }
  };
  function close() {
    menu.remove();
    window.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('keydown', keys, true);
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', place, true);
    if (closeOpen === close) closeOpen = null;
  }
  close.anchor = anchor;
  closeOpen = close;
  place();
  menu.firstChild.focus({ preventScroll: true });
  window.addEventListener('pointerdown', outside, true);
  window.addEventListener('keydown', keys, true);
  // Sayfa kayarsa menü düğmeyi izler
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
}

/**
 * Bağlı Drive ve klasörlerden seçim. stacked: açık pencerenin üstünde açılır, seçince o pencereye dönülür.
 *
 * @param {(files: File[], plan: Date | null) => void} onFiles plan: ileri tarih seçildiyse
 */
export function pickFromArchive(onFiles, { single = false, stacked = false } = {}) {
  app.modal.show(
    ArchivePickerModal,
    {
      single,
      // Açık pencereye fotoğraf eklenirken planlama olmaz: o pencere zaten paylaşılacak gönderidir
      canPlan: !stacked,
      onPick: (files, plan) => {
        if (stacked) app.modal.close();
        onFiles(files, plan);
      },
    },
    stacked
  );
}
