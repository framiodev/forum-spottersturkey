/**
 * Yeni tasarımda konu sayfasındaki dik fotoğrafları işaretler: genişliğe zorlanıp kesilmek yerine
 * tam kare gösterilirler (less/topic.less).
 */
function markPortrait(img) {
  if (img.dataset.stPhoto) return;
  img.dataset.stPhoto = '1';

  const w = Number(img.getAttribute('width'));
  const h = Number(img.getAttribute('height'));
  const mark = () => img.classList.toggle('is-portrait', (h || img.naturalHeight) > (w || img.naturalWidth));
  if ((w && h) || (img.complete && img.naturalWidth)) mark();
  else img.addEventListener('load', mark, { once: true });
}

/** @returns {Function} izlemeyi durdurur */
export default function watchTopicPhotos(root) {
  const scan = () => root.querySelectorAll('.Post-body img.spotter-lazy').forEach(markPortrait);
  scan();
  // Mesajlar kaydırdıkça, kaydırıcılar mesajdan sonra eklenir
  const observer = new MutationObserver(scan);
  observer.observe(root, { childList: true, subtree: true });
  return () => observer.disconnect();
}
