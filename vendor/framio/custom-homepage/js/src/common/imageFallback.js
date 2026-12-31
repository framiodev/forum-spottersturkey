import coverUrl from './coverUrl';

/** Eski küçük görsellerin (thumb_) dosyası depoda kalmamışsa aynı fotoğraf görsel sunucusundan gelir (site ve panel) */
export default function imageFallback() {
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!img || img.tagName !== 'IMG' || img.dataset.fallback) return;
      const src = img.currentSrc || img.src;
      const next = coverUrl(src, 640);
      if (!next || next === src) return;
      img.dataset.fallback = '1';
      img.removeAttribute('srcset');
      img.src = next;
    },
    true
  );
}
