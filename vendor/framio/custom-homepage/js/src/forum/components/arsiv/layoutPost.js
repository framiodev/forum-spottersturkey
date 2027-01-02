import { ROUTE } from './kunyeOf';

/**
 * Arşiv görünümünde gönderi iki bölümdür: solda fotoğraf, sağda üye, künye, çekim bilgileri ve işlemler.
 * Yerleşimi less/arsiv/konu.less yapar (grid ve display: contents); mesajın HTML'i taşınmaz, yalnız işaretlenir:
 *   Ua-split   fotoğraf kartı tek (tek fotoğraf ya da kaydırmalı gönderi)
 *   Ua-text    fotoğrafsız gönderi: metin sol bölümü kullanır
 * İkisi de yoksa (fotoğrafları alt alta gösteren üye tercihi) gönderi eski sırasıyla kalır.
 */
export default function layoutPost(el, body) {
  const post = el.matches('.Post') ? el : el.querySelector('.Post');
  if (!post) return;
  const mark = () => {
    if (!post.isConnected) return;
    const plain = post.matches('.Post--hidden, .editing') || !!post.querySelector('.Post-body .Composer');
    const photos = body.querySelectorAll('.framio-image-container').length;
    const cards = body.querySelectorAll('.framio-image-container .spotter-exif-placeholder:not(:empty)').length;
    post.classList.toggle('Ua-split', !plain && photos > 0 && cards === 1);
    post.classList.toggle('Ua-text', !plain && !photos && !body.querySelector('img:not(.emoji), iframe, video'));
    post.classList.toggle('Ua-multi', !!body.querySelector('.SpotterCarousel-Bar'));
    routes(body);
    thumbs(body);
  };
  mark();
  // Fotoğraf kartı mesajdan sonra kurulur
  clearTimeout(post.uaTimer);
  post.uaTimer = setTimeout(mark, 60);
}

/** Hat satırı: "34BZ Zincirlikuyu - Beylikdüzü" → bordo numara, duraklar ve aradaki çizgi */
function routes(body) {
  body.querySelectorAll('.Kunye-cell.is-route .Kunye-value:not(.Ua-route), .Kunye-cell.is-info .Kunye-value:not(.Ua-route)').forEach((cell) => {
    const m = ROUTE.exec(cell.textContent);
    if (!m) return;
    cell.classList.add('Ua-route');
    const no = document.createElement('b');
    no.textContent = m[1];
    const way = document.createElement('span');
    m[2].split(/\s+[-–>]\s+/).forEach((stop, i) => {
      if (i) way.append(Object.assign(document.createElement('i'), { ariaHidden: 'true' }));
      way.append(stop);
    });
    cell.replaceChildren(no, ' ', way);
  });
}

/** Fotoğrafın altındaki çizgilerin üstüne gelince görünecek küçük fotoğraflar (yan-kunye.less) */
function thumbs(body) {
  const bar = body.querySelector('.SpotterCarousel-Bar');
  if (!bar) return;
  const slides = body.querySelectorAll('.SpotterCarousel-Slide img');
  const buttons = bar.querySelectorAll('button');
  buttons.forEach((b, i) => {
    const src = slides[i] && slides[i].src;
    if (src && !b.style.getPropertyValue('--thumb')) b.style.setProperty('--thumb', 'url("' + src.split('?')[0] + '?w=250")');
  });
}
