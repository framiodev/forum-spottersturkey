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
      '<button type="button" class="MobileViewer-tool MobileViewer-dl" aria-label="İndir"><i class="fas fa-download"></i></button>' +
      '<button type="button" class="MobileViewer-tool MobileViewer-hq" aria-label="Yüksek kalite (tam boyut)">HQ</button>' +
      '<a class="MobileViewer-tool MobileViewer-orig" aria-label="Orijinal boyut" target="_blank" rel="noopener"><i class="fas fa-expand-arrows-alt"></i></a>' +
      '</div><div class="MobileViewer-menu" hidden></div></div>' +
      '<div class="MobileViewer-track"></div>' +
      '<div class="MobileViewer-dots"></div>' +
      '<div class="MobileViewer-sheet"><span class="MobileViewer-grip"></span><i class="fas fa-chevron-up MobileViewer-arrow"></i>' +
      '<div class="MV-kunye SpottersGallery-DescContent"></div>' +
      '<div class="MobileViewer-exif" hidden><div class="MV-exif"></div></div>' +
      '<a class="MobileViewer-go" href="#">Konuya git</a></div>';

    const track = root.querySelector('.MobileViewer-track');
    // Her gönderi tek sayfa: yatay kaydırma gönderiler arasında; çok fotoğraflı gönderide fotoğraflar
    // kendi içinde alttaki küçük şeritten (ya da noktalardan) seçilir
    const keyOf = (en) => en.url || '_';
    const groups = [];
    const groupIndexOf = [];
    entries.forEach((en, k) => {
      const last = groups[groups.length - 1];
      if (last && keyOf(entries[last.a]) === keyOf(en)) { last.b = k; } else { groups.push({ a: k, b: k, sel: 0 }); }
      groupIndexOf[k] = groups.length - 1;
    });
    const startGroup = groupIndexOf[start] || 0;
    groups[startGroup].sel = start - groups[startGroup].a;
    const entryOf = (g) => groups[g].a + groups[g].sel;
    const slideSrcOf = (en) => (en.hq ? originalSrc(en.src) : screenSrc(en.src));

    groups.forEach((g, gi) => {
      const slide = document.createElement('div');
      slide.className = 'MobileViewer-slide';
      const big = document.createElement('img');
      const en = entries[entryOf(gi)];
      big.alt = en.alt || '';
      big.decoding = 'async';
      // Yakındaki gönderiler hemen, uzaktakiler kaydırıldıkça yüklenir
      big.dataset.src = slideSrcOf(en);
      if (Math.abs(gi - startGroup) <= 1) big.src = big.dataset.src;
      slide.appendChild(big);
      if (g.b > g.a) {
        const strip = document.createElement('div');
        strip.className = 'MobileViewer-thumbs';
        for (let k = g.a; k <= g.b; k++) {
          const t = document.createElement('button');
          t.type = 'button';
          t.dataset.n = String(k);
          t.setAttribute('aria-label', 'Fotoğraf ' + (k - g.a + 1));
          const ti = document.createElement('img');
          ti.src = screenSrc(entries[k].src).replace(/w=1600/, 'w=160');
          ti.alt = '';
          t.appendChild(ti);
          strip.appendChild(t);
        }
        slide.appendChild(strip);
      }
      track.appendChild(slide);
    });

    const dots = root.querySelector('.MobileViewer-dots');
    const count = root.querySelector('.MobileViewer-count');
    const dl = root.querySelector('.MobileViewer-dl');
    const hqBtn = root.querySelector('.MobileViewer-hq');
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

    const groupOf = (n) => [groups[groupIndexOf[n]].a, groups[groupIndexOf[n]].b];

    let current = -1;
    let currentUrl = null;
    const setIndex = (n) => {
      if (n === current || !entries[n]) return;
      current = n;
      resetZoom();
      const en = entries[n];
      const gi0 = groupIndexOf[n];
      [gi0 - 1, gi0, gi0 + 1].forEach((k) => {
        const im = track.children[k] && track.children[k].firstChild;
        if (im && !im.getAttribute('src')) im.src = im.dataset.src;
      });
      // Küçük şeritte açık fotoğraf vurgulanır
      const strip = track.children[gi0] && track.children[gi0].querySelector('.MobileViewer-thumbs');
      if (strip) [...strip.children].forEach((t) => t.classList.toggle('on', Number(t.dataset.n) === n));

      const [a, b] = groupOf(n);
      const size = b - a + 1;
      count.textContent = size > 1 ? n - a + 1 + ' / ' + size : '';
      dots.innerHTML = size > 1 ? Array.from({ length: size }, (_, k) => '<i' + (k === n - a ? ' class="on"' : '') + '></i>').join('') : '';
      hqBtn.classList.toggle('is-active', !!en.hq);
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
    const selectEntry = (n) => {
      const g = groupIndexOf[n];
      groups[g].sel = n - groups[g].a;
      const im = track.children[g] && track.children[g].firstChild;
      if (im) { im.src = slideSrcOf(entries[n]); im.alt = entries[n].alt || ''; im.dataset.src = im.src; }
      current = -1;
      setIndex(n);
    };
    track.addEventListener('scroll', () => {
      const g = Math.max(0, Math.min(groups.length - 1, Math.round(track.scrollLeft / track.clientWidth)));
      setIndex(entryOf(g));
    }, { passive: true });
    track.addEventListener('click', (ev) => {
      const t = ev.target.closest && ev.target.closest('.MobileViewer-thumbs button');
      if (t) selectEntry(Number(t.dataset.n));
    });
    dots.addEventListener('click', (ev) => {
      const i = ev.target.closest && ev.target.closest('i');
      if (!i) return;
      const [a0] = groupOf(current);
      selectEntry(a0 + [...dots.children].indexOf(i));
    });


    // Yakınlaştırma: iki parmakla / çift dokunma; yakınken tek parmakla kaydırma
    let zs = 1, zx = 0, zy = 0, pinch = null, pan = null, lastTap = 0;
    const curImg = () => track.children[groupIndexOf[current]] && track.children[groupIndexOf[current]].firstChild;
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
    const pageTitle = () => (document.title || '').split(' - ')[0].split(' | ')[0];
    const closeMenuOnOutside = (ev) => { if (!menu.hidden && !menu.contains(ev.target) && !ev.target.closest('.MobileViewer-tools')) menu.hidden = true; };
    root.addEventListener('click', closeMenuOnOutside);

    // Paylaş: masaüstü lightbox'taki gibi sosyal ağ ızgarası + bağlantı kutusu
    root.querySelector('.MobileViewer-share').onclick = () => {
      if (!menu.hidden && menu.dataset.kind === 'share') { menu.hidden = true; return; }
      const link = shareUrl();
      const u = encodeURIComponent(link);
      const t = encodeURIComponent(pageTitle());
      menu.dataset.kind = 'share';
      menu.innerHTML = '<div class="MV-shareHead"><span>Paylaş</span></div>' +
        '<div class="MV-shareGrid">' +
        '<a target="_blank" rel="noopener" href="https://api.whatsapp.com/send?text=' + t + '%0A' + u + '"><i class="fab fa-whatsapp"></i><span>WhatsApp</span></a>' +
        '<a target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?text=' + t + '&url=' + u + '"><i class="fab fa-x-twitter"></i><span>X</span></a>' +
        '<a target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=' + u + '"><i class="fab fa-facebook-f"></i><span>Facebook</span></a>' +
        '<a target="_blank" rel="noopener" href="https://t.me/share/url?url=' + u + '&text=' + t + '"><i class="fab fa-telegram-plane"></i><span>Telegram</span></a>' +
        '<button type="button" data-k="insta"><i class="fab fa-instagram"></i><span>Instagram</span></button>' +
        '<button type="button" data-k="tiktok"><i class="fab fa-tiktok"></i><span>TikTok</span></button>' +
        '</div><div class="MV-shareCopy"><input type="text" readonly value="' + esc(link) + '"><button type="button" data-k="link" aria-label="Bağlantıyı kopyala"><i class="fas fa-copy"></i></button></div>';
      menu.hidden = false;
      const inp = menu.querySelector('input');
      if (inp) inp.onclick = () => inp.select();
    };

    // İndir: "Her seferinde sor" ise JPG / WebP seçimi; değilse doğrudan (sunucu EXIF ve künyeyi dosyaya yazar)
    const dlMode = () => { const m2 = app.forum.attribute('framio-upload-exif.download_format_mode'); return ['jpg', 'webp', 'ask'].includes(m2) ? m2 : 'ask'; };
    const saveBlob = (blob, name) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name || 'fotograf.jpg';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    };
    const nameFrom = (cd, fallback) => {
      const m1 = /filename\*=UTF-8''([^;]+)/i.exec(cd || '');
      if (m1) { try { return decodeURIComponent(m1[1]); } catch (e) {} }
      const m2 = /filename="?([^";]+)"?/i.exec(cd || '');
      return m2 ? m2[1] : fallback;
    };
    // Dosya sayfadan ayrılmadan indirilir (yeni sekme açılmaz); olmazsa tarayıcının kendi indirmesi denenir
    const startDownload = (format) => {
      const en = entries[current];
      if (!en) return;
      const notify = (type, msg) => { try { app.alerts.show({ type }, msg); } catch (e) {} };
      const fileUrl = en.id ? app.forum.attribute('apiUrl') + '/framio-media/download/' + en.id + (format ? '?format=' + format : '') : originalSrc(en.src);
      const fallbackName = (en.alt || 'fotograf').replace(/[\/:*?"<>|]+/g, ' ').trim() + '.' + (format === 'webp' ? 'webp' : 'jpg');
      notify('success', 'Fotoğraf hazırlanıyor, indirme birazdan başlayacak…');
      fetch(fileUrl, { credentials: en.id ? 'same-origin' : 'omit' })
        .then((r) => { if (!r.ok) throw new Error('http'); return r.blob().then((blob) => ({ blob, name: nameFrom(r.headers.get('Content-Disposition'), fallbackName) })); })
        .then(({ blob, name }) => saveBlob(blob, name))
        .catch(() => {
          const a = document.createElement('a');
          a.href = fileUrl; a.setAttribute('download', fallbackName);
          document.body.appendChild(a); a.click(); a.remove();
        });
    };
    dl.onclick = () => {
      const en = entries[current];
      const mode = dlMode();
      if (!en || !en.id || mode !== 'ask') { menu.hidden = true; startDownload(en && en.id && mode !== 'ask' ? mode : null); return; }
      if (!menu.hidden && menu.dataset.kind === 'dl') { menu.hidden = true; return; }
      menu.dataset.kind = 'dl';
      menu.innerHTML = '<div class="MV-shareHead"><span>İndirme biçimi</span></div>' +
        '<button type="button" data-k="jpg" class="MV-opt"><b>JPG</b><small>En uyumlu biçim · EXIF ve künye bilgileriyle</small></button>' +
        '<button type="button" data-k="webp" class="MV-opt"><b>WebP</b><small>Daha küçük dosya · EXIF bilgileriyle</small></button>';
      menu.hidden = false;
    };

    // Yüksek kalite: tam boyut dosyayı yükler / standart boyuta döner
    hqBtn.onclick = () => {
      const en = entries[current];
      const im = curImg();
      if (!en || !im) return;
      en.hq = !en.hq;
      im.src = en.hq ? originalSrc(en.src) : screenSrc(en.src);
      hqBtn.classList.toggle('is-active', !!en.hq);
    };

    menu.onclick = (ev) => {
      const b = ev.target.closest('button[data-k]');
      if (!b) return;
      const k = b.dataset.k;
      if (k === 'jpg' || k === 'webp') startDownload(k);
      else if (k === 'insta') copy(shareUrl(), 'Bağlantı kopyalandı! Instagram hikaye veya mesajınızda paylaşabilirsiniz.');
      else if (k === 'tiktok') copy(shareUrl(), "Bağlantı kopyalandı! TikTok'ta paylaşabilirsiniz.");
      else copy(shareUrl(), 'Bağlantı panoya kopyalandı!');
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

    track.scrollLeft = startGroup * track.clientWidth;
    setIndex(start);
  }
}
