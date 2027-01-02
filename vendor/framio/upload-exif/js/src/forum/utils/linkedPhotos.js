/**
 * Adresle eklenmiş eski fotoğraflar (ör. Flickr): yalnız fotoğraftan oluşan paragraf, yüklenen fotoğraflarla aynı kart
 * yapısına alınır. Böylece künye yanına gelir, birden çok fotoğraf kaydırmalı olur. Mesajın kayıtlı hali değişmez.
 *
 * Mesaj düzenlenince Mithril yalnız kendi düğümlerini, sayarak siler; araya eklediklerimiz sayıyı kaydırır. Bu yüzden
 * eski düğümler işaretlenir ve yeni içerik geldiğinde geride kalanlar temizlenir.
 */
const OLD = Symbol('eski içerik');

const isPhoto = (n) => n.nodeName === 'IMG' && !n.matches('.emoji, .Avatar');
const isBlank = (n) => n.nodeName === 'BR' || (n.nodeType === 3 && !n.nodeValue.trim()) || n.nodeType === 8;
const photoOf = (n) => {
  if (isPhoto(n)) return n;
  if (n.nodeName !== 'A') return null;
  const inside = Array.from(n.childNodes).filter((c) => !isBlank(c));
  return inside.length === 1 && isPhoto(inside[0]) ? inside[0] : null;
};

export default function linkedPhotos(body) {
  const moved = body.querySelector(':scope > .is-linked');
  if (moved && moved.source.parentNode !== body) {
    Array.from(body.childNodes).forEach((n) => (n[OLD] || (n.matches && n.matches('.SpotterCarousel-Dots-Container'))) && n.remove());
  }

  body.querySelectorAll(':scope > p').forEach((p) => {
    const parts = Array.from(p.childNodes).filter((n) => !isBlank(n));
    const photos = parts.map(photoOf);
    if (!photos.length || photos.some((x) => !x)) return;

    Array.from(body.childNodes).forEach((n) => (n[OLD] = true));
    photos.forEach((img) => {
      const box = document.createElement('div');
      box.className = 'framio-image-container is-linked SpotterCard';
      box.dataset.id = '';
      box.source = p;
      box[OLD] = true;
      const wrapper = document.createElement('div');
      wrapper.className = 'SpotterCard-image-wrapper';
      const holder = document.createElement('div');
      holder.className = 'spotter-exif-placeholder';
      wrapper.append(img);
      box.append(wrapper, holder);
      p.before(box);
    });
    p.style.setProperty('display', 'none', 'important');
  });
}
