import app from 'flarum/forum/app';

/**
 * Telefon tam ekran görüntüleyici (onaylı maket 5).
 * Kayan şerit tek gönderiyle sınırlı değildir: sayfadaki sıradaki gönderilerin fotoğrafları arkaya
 * eklenir, yana kaydırdıkça bir sonraki gönderiye geçilir. Her fotoğraf kendi gönderisinin EXIF kartını
 * (Upload & EXIF bileşeni), künyesini ve "Konuya git" adresini taşır.
 * Flarum bileşeni değildir: kendi katmanını body'ye ekler, kapanınca kaldırır.
 */
export default function installMobileViewer() {
  const isPhone = () => window.matchMedia('(max-width: 767px)').matches;

  // Orijinal dosya (indir düğmesi): ?w= küçültmesi kaldırılır
  const originalSrc = (src) => String(src || '').replace(/([?&])w=\d+&?/, '$1').replace(/[?&]$/, '');
  // Ekranda 1600 px yeterli: orijinaller 4K olabiliyor
  const screenSrc = (src) => {
    const o = originalSrc(src);
    return /img\.|\/assets\//.test(o) ? o + (o.includes('?') ? '&' : '?') + 'w=1600' : o;
  };

  /** Bir gönderinin HTML'inden görüntüleyici kayıtları: her fotoğraf için {src, id, url, kunyeHtml} */
  function entriesFromHtml(html, url, pid = '') {
    const body = document.createElement('div');
    body.innerHTML = html || '';
    const kunye = body.querySelector('.framio-kunye-card') || body.querySelector(':scope > ul');
    const kunyeHtml = kunye ? kunye.outerHTML : '';
    return [...body.querySelectorAll('img')]
      .filter((i) => !i.classList.contains('emoji') && (i.getAttribute('src') || i.getAttribute('data-src')))
      .map((i) => {
        const box = i.closest('.framio-image-container[data-id]');
        return { src: i.getAttribute('src') || i.getAttribute('data-src'), alt: i.getAttribute('alt') || '', id: box ? box.getAttribute('data-id') : '', url, pid, kunyeHtml };
      });
  }
  const entriesFromPost = (post) => entriesFromHtml(post.contentHtml(), app.route.post(post), String(post.id()));

  // Sayfadaki gönderi sırası (Akış kartları, mesaj sayfası)
  const pagePosts = () => [...document.querySelectorAll('.FeedCard[data-post-id]')]
    .map((el) => app.store.getById('posts', el.getAttribute('data-post-id')))
    .filter(Boolean);

  document.addEventListener('click', (e) => {
    if (!isPhone()) return;
    const img = e.target.closest && e.target.closest('.FeedCard-slide img, .Post .Post-body img');
    if (!img || img.classList.contains('emoji') || img.closest('.MobileViewer, .FeedCard-exif, .FeedCard-kunye')) return;

    const card = img.closest('.FeedCard[data-post-id]');
    let entries = [];
    let start = 0;
    if (card) {
      const posts = pagePosts();
      const at = posts.findIndex((p) => String(p.id()) === card.getAttribute('data-post-id'));
      const slideIndex = [...card.querySelectorAll('.FeedCard-slide img')].indexOf(img);
      posts.forEach((p, k) => {
        if (k === at) start = entries.length + Math.max(0, slideIndex);
        entries = entries.concat(entriesFromPost(p));
      });
    } else {
      // Masaüstü düzeninde kalan mesajlar: yalnızca o mesajın fotoğrafları
      const body = img.closest('.Post-body');
      const imgs = [...body.querySelectorAll('img')].filter((i) => !i.classList.contains('emoji'));
      entries = entriesFromHtml(body.innerHTML, '');
      start = Math.max(0, imgs.indexOf(img));
    }
    if (!entries.length) return;

    e.preventDefault();
    e.stopPropagation();
    open(entries, start);
  }, true);

  // Galeriler (kategori, Keşfet, ana sayfa, profil) için giriş noktası
  window.FramioMobileViewer = {
    isPhone,
    /** posts: sıradaki gönderiler (kaydırınca geçilir), start: açılacak gönderinin sırası */
    openPosts(posts, start = 0) {
      let entries = [];
      let at = 0;
      posts.forEach((p, k) => {
        if (k === start) at = entries.length;
        entries = entries.concat(entriesFromPost(p));
      });
      if (!entries.length) return false;
      open(entries, at);
      return true;
    },
    openPost(post) {
      return this.openPosts([post], 0);
    },
  };

  function open(entries, start) {
    const root = document.createElement('div');
    root.className = 'MobileViewer';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Fotoğraf görüntüleyici');
    root.innerHTML =
      '<div class="MobileViewer-top"><button type="button" class="MobileViewer-close" aria-label="Kapat">✕</button>' +
      '<span class="MobileViewer-count"></span>' +
      '<div class="MobileViewer-tools">' +
      '<button type="button" class="MobileViewer-tool MobileViewer-share" aria-label="Paylaş"><i class="fas fa-share-alt"></i></button>' +
      '<a class="MobileViewer-tool MobileViewer-orig" aria-label="Orijinal boyut" target="_blank" rel="noopener"><i class="fas fa-expand-arrows-alt"></i></a>' +
      '<a class="MobileViewer-tool MobileViewer-dl" aria-label="İndir" target="_blank" rel="noopener"><i class="fas fa-download"></i></a>' +
      '</div><div class="MobileViewer-menu" hidden></div></div>' +
      '<div class="MobileViewer-track"></div>' +
      '<div class="MobileViewer-dots"></div>' +
      '<div class="MobileViewer-sheet"><span class="MobileViewer-grip"></span><i class="fas fa-chevron-up MobileViewer-arrow"></i>' +
      '<div class="MV-kunye SpottersGallery-DescContent"></div>' +
      '<div class="MobileViewer-exif" hidden><div class="MV-exif"></div></div>' +
      '<a class="MobileViewer-go" href="#">Konuya git</a></div>';

    const track = root.querySelector('.MobileViewer-track');
    entries.forEach((en, k) => {
      const slide = document.createElement('div');
      slide.className = 'MobileViewer-slide';
      const big = document.createElement('img');
      big.alt = en.alt || '';
      big.decoding = 'async';
      // Yakındaki fotoğraflar hemen, uzaktakiler kaydırıldıkça yüklenir
      big.dataset.src = screenSrc(en.src);
      if (Math.abs(k - start) <= 1) big.src = big.dataset.src;
      slide.appendChild(big);
      track.appendChild(slide);
    });

    const dots = root.querySelector('.MobileViewer-dots');
    const count = root.querySelector('.MobileViewer-count');
    const dl = root.querySelector('.MobileViewer-dl');
    const kunyeBox = root.querySelector('.MV-kunye');
    const orig = root.querySelector('.MobileViewer-orig');
    const menu = root.querySelector('.MobileViewer-menu');
    const go = root.querySelector('.MobileViewer-go');
    const exifWrap = root.querySelector('.MobileViewer-exif');
    const exifHost = root.querySelector('.MV-exif');
    const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const exifCache = {};
    const renderExif = (d) => {
      let exif = {};
      try { exif = d && d.exif_data ? (typeof d.exif_data === 'string' ? JSON.parse(d.exif_data) : d.exif_data) : {}; } catch (e) { exif = {}; }
      const camera = ((exif.make || '') + ' ' + (exif.model || '')).trim();
      let lens = exif.lens || '';
      if (lens && camera.includes(lens)) lens = '';
      const rawDate = exif.datetime_original || exif.DateTimeOriginal || exif.datetime || exif.DateTime || exif.date || '';
      let when = '';
      const dm = String(rawDate).match(/(\d{4})[:\-](\d{2})[:\-](\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?/);
      if (dm) when = dm[3] + '.' + dm[2] + '.' + dm[1] + (dm[4] ? ' ' + dm[4] : '');
      const lat = parseFloat(exif.lat || exif.GPSLatitude);
      const lon = parseFloat(exif.lon || exif.GPSLongitude);
      const hasGps = isFinite(lat) && isFinite(lon) && (lat || lon);
      if (!camera && !exif.aperture && !exif.exposure && !exif.iso && !exif.focal && !when && !hasGps) return '';
      const stat = (l, v) => '<div class="stat-box"><span>' + l + '</span><b>' + esc(v || '-') + '</b></div>';
      const one = (l, v) => '<div class="MV-one"><small>' + l + '</small><b>' + esc(v) + '</b></div>';
      const two = (l, v) => '<div><small>' + l + '</small><b>' + esc(v || '-') + '</b></div>';
      return '<p class="MV-sec">FOTOĞRAF BİLGİLERİ</p>' + '<div class="MV-two MV-gear">' + two('MAKİNE', camera || 'Belirtilmemiş') + (lens ? two('LENS', lens) : '') + '</div>' +
        '<div class="MV-two">' + two('DİYAFRAM', exif.aperture) + two('ENSTANTANE', exif.exposure) + two('ISO', exif.iso) + two('ODAK', exif.focal) + '</div>' +
        (when || hasGps ? '<div class="MV-when">' + (when ? '<div><small>ÇEKİM TARİHİ</small><b>' + esc(when) + '</b></div>' : '<div></div>') +
          (hasGps ? '<a class="MV-map" target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + lat + ',' + lon + '"><i class="fas fa-map-marker-alt"></i> Haritada Gör</a>' : '') + '</div>' : '');
    };
    // Künyenin özgün <ul> yapısı korunur: SEO Pack bu yapıyı görünce adları /arac bağlantılarına çevirir
    const renderKunye = (html) => (html ? '<p class="MV-sec">ARAÇ</p>' + html : '');
    let exifToken = 0;
    const loadExif = (id) => {
      const token = ++exifToken;
      exifHost.innerHTML = '';
      exifWrap.hidden = true;
      if (!id) return;
      const show = (d) => {
        if (token !== exifToken) return;
        const html = renderExif(d);
        exifHost.innerHTML = html;
        exifWrap.hidden = !html;
      };
      if (id in exifCache) return show(exifCache[id]);
      app.request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio-media/image/' + id, errorHandler: () => {} })
        .then((r) => { exifCache[id] = r; show(r); })
        .catch(() => { exifCache[id] = null; });
    };

    // Aynı gönderinin fotoğrafları bir grup: sayaç ve noktalar grup içinde
    const groupOf = (n) => {
      const url = entries[n].url;
      let a = n;
      let b = n;
      while (url && a > 0 && entries[a - 1].url === url) a--;
      while (url && b < entries.length - 1 && entries[b + 1].url === url) b++;
      return [a, b];
    };

    let current = -1;
    let currentUrl = null;
    const setIndex = (n) => {
      if (n === current || !entries[n]) return;
      current = n;
      resetZoom();
      const en = entries[n];
      [n - 1, n, n + 1].forEach((k) => {
        const im = track.children[k] && track.children[k].firstChild;
        if (im && !im.getAttribute('src')) im.src = im.dataset.src;
      });

      const [a, b] = groupOf(n);
      const size = b - a + 1;
      count.textContent = size > 1 ? n - a + 1 + ' / ' + size : '';
      dots.innerHTML = size > 1 ? Array.from({ length: size }, (_, k) => '<i' + (k === n - a ? ' class="on"' : '') + '></i>').join('') : '';
      dl.href = originalSrc(en.src);
      orig.href = originalSrc(en.src);
      menu.hidden = true;

      // EXIF: kendi ızgaramız (sitenin kart teması "klasik" olmasa da çalışır)
      loadExif(en.id);

      // Künye ve "Konuya git": gönderi değişince güncellenir
      if (en.url !== currentUrl) {
        currentUrl = en.url;
        kunyeBox.innerHTML = renderKunye(en.kunyeHtml);
        // SEO Pack bu kutuyu görünce künye adlarını /arac sayfalarına bağlar
        if (en.pid) kunyeBox.setAttribute('data-post-id', en.pid); else kunyeBox.removeAttribute('data-post-id');
        go.hidden = !en.url;
        go.href = en.url || '#';
      }
    };
    track.addEventListener('scroll', () => setIndex(Math.round(track.scrollLeft / track.clientWidth)), { passive: true });


    // Yakınlaştırma: iki parmakla / çift dokunma; yakınken tek parmakla kaydırma
    let zs = 1, zx = 0, zy = 0, pinch = null, pan = null, lastTap = 0;
    const curImg = () => track.children[current] && track.children[current].firstChild;
    const applyZoom = () => {
      const im = curImg();
      if (!im) return;
      im.style.transform = zs > 1 ? 'translate(' + zx + 'px,' + zy + 'px) scale(' + zs + ')' : '';
      im.style.transition = 'none';
      root.classList.toggle('is-zoomed', zs > 1);
    };
    function resetZoom() {
      const im = curImg();
      zs = 1; zx = 0; zy = 0; pinch = null; pan = null;
      if (im) { im.style.transform = ''; im.style.transition = ''; }
      root.classList.remove('is-zoomed');
    }
    const clampPan = () => {
      const im = curImg();
      if (!im) return;
      const mx = (im.clientWidth * (zs - 1)) / 2;
      const my = (im.clientHeight * (zs - 1)) / 2;
      zx = Math.max(-mx, Math.min(mx, zx));
      zy = Math.max(-my, Math.min(my, zy));
    };
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    track.addEventListener('touchstart', (ev) => {
      if (ev.touches.length === 2) {
        pinch = { d: dist(ev.touches), s: zs };
        pan = null;
      } else if (ev.touches.length === 1) {
        const now = Date.now();
        if (now - lastTap < 280) {
          zs = zs > 1 ? 1 : 2.5; zx = 0; zy = 0;
          if (zs === 1) resetZoom(); else applyZoom();
          lastTap = 0;
          ev.preventDefault();
          return;
        }
        lastTap = now;
        if (zs > 1) pan = { x: ev.touches[0].clientX - zx, y: ev.touches[0].clientY - zy };
      }
    }, { passive: false });
    track.addEventListener('touchmove', (ev) => {
      if (pinch && ev.touches.length === 2) {
        zs = Math.max(1, Math.min(4, pinch.s * (dist(ev.touches) / pinch.d)));
        clampPan(); applyZoom();
        ev.preventDefault();
      } else if (pan && zs > 1 && ev.touches.length === 1) {
        zx = ev.touches[0].clientX - pan.x; zy = ev.touches[0].clientY - pan.y;
        clampPan(); applyZoom();
        ev.preventDefault();
      }
    }, { passive: false });
    track.addEventListener('touchend', (ev) => {
      if (ev.touches.length < 2) pinch = null;
      if (zs < 1.05) resetZoom();
      if (!ev.touches.length) pan = null;
    }, { passive: true });

    const shareUrl = () => { const u = entries[current] && entries[current].url; return u ? new URL(u, location.origin).href : location.href; };
    const copy = (text, msg) => {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      try { app.alerts.show({ type: 'success' }, msg); } catch (e) {}
    };
    root.querySelector('.MobileViewer-share').onclick = () => {
      if (navigator.share) { navigator.share({ url: shareUrl() }).catch(() => {}); return; }
      const u = encodeURIComponent(shareUrl());
      menu.innerHTML = '<a target="_blank" rel="noopener" href="https://api.whatsapp.com/send?text=' + u + '"><i class="fab fa-whatsapp"></i> WhatsApp</a>' +
        '<a target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?url=' + u + '"><i class="fab fa-twitter"></i> Twitter</a>' +
        '<a target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=' + u + '"><i class="fab fa-facebook"></i> Facebook</a>' +
        '<button type="button" data-k="link"><i class="fas fa-link"></i> Bağlantıyı kopyala</button>' +
        '<button type="button" data-k="bb"><i class="fas fa-code"></i> BBCode kopyala</button>';
      menu.hidden = !menu.hidden;
    };
    menu.onclick = (ev) => {
      const b = ev.target.closest('button[data-k]');
      if (!b) return;
      if (b.dataset.k === 'link') copy(shareUrl(), 'Bağlantı kopyalandı!');
      else copy('[img]' + originalSrc(entries[current].src) + '[/img]', 'BBCode kopyalandı!');
      menu.hidden = true;
    };

    go.onclick = (ev) => {
      ev.preventDefault();
      const url = entries[current] && entries[current].url;
      close();
      if (url) m.route.set(url);
    };

    // Üç kademe: 0 kapalı (yalnızca tutamak), 1 künye, 2 künye + EXIF
    const sheet = root.querySelector('.MobileViewer-sheet');
    let stage = 1;
    const setStage = (n) => { stage = Math.max(0, Math.min(2, n)); sheet.setAttribute('data-stage', String(stage)); };
    setStage(1);
    root.querySelector('.MobileViewer-grip').onclick = () => setStage(stage === 2 ? 0 : stage + 1);
    root.querySelector('.MobileViewer-arrow').onclick = () => setStage(1);
    let sy = null;
    sheet.addEventListener('touchstart', (ev) => { sy = ev.touches[0].clientY; }, { passive: true });
    sheet.addEventListener('touchend', (ev) => {
      if (sy === null) return;
      const dy = ev.changedTouches[0].clientY - sy;
      sy = null;
      if (Math.abs(dy) < 24) return;
      if (dy < 0 && (stage === 0 || !(sheet.scrollTop > 0))) setStage(stage + 1);
      else if (dy > 0 && sheet.scrollTop <= 0) setStage(stage - 1);
    }, { passive: true });

    const close = () => {
      root.remove();
      document.documentElement.classList.remove('MobileViewer-open');
      window.removeEventListener('popstate', onPop);
    };
    const onPop = () => close();
    root.querySelector('.MobileViewer-close').onclick = () => history.back();
    // Fotoğrafı aşağı kaydırarak kapatma
    let y0 = null;
    track.addEventListener('touchstart', (ev) => { y0 = ev.touches[0].clientY; }, { passive: true });
    track.addEventListener('touchend', (ev) => {
      if (y0 !== null && zs <= 1 && ev.changedTouches[0].clientY - y0 > 120) history.back();
      y0 = null;
    }, { passive: true });

    document.body.appendChild(root);
    document.documentElement.classList.add('MobileViewer-open');
    // Telefonun geri tuşu görüntüleyiciyi kapatsın, sayfadan çıkmasın
    history.pushState({ mobileViewer: true }, '');
    window.addEventListener('popstate', onPop);

    track.scrollLeft = start * track.clientWidth;
    setIndex(start);
  }
}
