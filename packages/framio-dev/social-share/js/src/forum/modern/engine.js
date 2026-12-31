import app from 'flarum/forum/app';

/**
 * Hikâye çizim motoru. Bir sayfa düz veridir: { id, bg, els: [...] }; ekranda görünen de indirilen de aynı `draw` ile çizilir.
 * Ölçüler 1080×1920 hikâye pikselidir; `rot` derece, `x,y` döndürülmemiş kutunun sol üstüdür.
 *
 * Öge türleri: text · photo · logo · exif · shape
 * Fotoğraf hiçbir zaman kesilmez: kutusu hep fotoğrafın kendi oranındadır.
 */

export const W = 1080;
export const H = 1920;
/** Instagram'ın üstte profil, altta mesaj çubuğuyla kapattığı alanlar */
export const SAFE = { top: 250, bottom: 1660 };

let seq = 0;
export const uid = () => Date.now().toString(36) + (seq++).toString(36);
export const clone = (o) => JSON.parse(JSON.stringify(o));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ── Görseller ── */

const images = new Map(); // adres → { img, w, h } | { wait } | { failed }
const locals = new Map(); // 'local:…' → blob adresi
const listeners = new Set();
export const onAssets = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const announce = () => listeners.forEach((fn) => fn());

export const addLocal = (id, blob) => locals.set(id, URL.createObjectURL(blob));
export const displayUrl = (src) => (String(src).startsWith('local:') ? locals.get(src) || '' : src);

const absolute = (u) => (/^(https?:|data:|blob:)/.test(u) ? u : new URL(u, window.location.origin).href);
const proxied = (u) => `${app.forum.attribute('apiUrl')}/framio/social-share/proxy-image?url=${encodeURIComponent(u)}`;

const fetchImage = (src) => new Promise((ok, no) => {
  const i = new Image();
  if (!/^(data:|blob:)/.test(src)) i.crossOrigin = 'anonymous';
  i.onload = () => ok(i);
  i.onerror = no;
  i.src = src;
});

/** Büyük fotoğraf, ekranda akıcı kalsın diye en çok 2160 piksele küçültülür (hikâyenin iki katı) */
const shrink = (i) => {
  const k = Math.min(1, 2160 / Math.max(i.naturalWidth, i.naturalHeight));
  if (k === 1) return i;
  const c = document.createElement('canvas');
  c.width = Math.round(i.naturalWidth * k);
  c.height = Math.round(i.naturalHeight * k);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(i, 0, 0, c.width, c.height);
  return c;
};

/** Başka alan adındaki görsel vekil adresten alınır; doğrudan çizilirse tuval dışa aktarılamaz */
export function loadImage(src) {
  const known = images.get(src);
  if (known) return known.wait || Promise.resolve(known);
  const url = displayUrl(src);
  if (!url) { images.set(src, { failed: true }); return Promise.resolve(images.get(src)); }
  const abs = absolute(url);
  const own = /^(data:|blob:)/.test(abs) || abs.startsWith(window.location.origin + '/');
  const wait = fetchImage(own ? abs : proxied(abs)).catch(() => fetchImage(own ? proxied(abs) : abs))
    .then((i) => ({ img: shrink(i), w: i.naturalWidth, h: i.naturalHeight }), () => ({ failed: true }))
    .then((r) => { images.set(src, r); announce(); return r; });
  images.set(src, { wait });
  return wait;
}
const got = (src) => { const r = images.get(src); if (!r) loadImage(src); return r && r.img ? r : null; };
export const failed = (src) => !!(images.get(src) || {}).failed;
export const retryImage = (src) => { images.delete(src); return loadImage(src); };
export const ratioOf = (src) => { const r = images.get(src); return r && r.w ? r.w / r.h : 1.5; };

/* ── Yazı tipleri ── */

let fonts = [];
const asked = {};
export const setFonts = (list) => { fonts = list || []; };
export const fontList = () => fonts;
const fontInfo = (name) => fonts.find((f) => f.name === name) || {};

export function loadFont(name) {
  if (asked[name]) return asked[name];
  const f = fontInfo(name);
  return (asked[name] = new Promise((done) => {
    const ready = () => Promise.all((f.hasBold === false ? [400] : [400, 800]).map((w) => document.fonts.load(`${w} 40px "${name}"`, 'Ağış 0')))
      .catch(() => {}).then(() => { announce(); done(); });
    if (!f.query) return ready();
    const id = 'framio-hikaye-font-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (document.getElementById(id)) return ready();
    const l = document.createElement('link');
    l.id = id;
    l.rel = 'stylesheet';
    l.href = `https://fonts.googleapis.com/css2?family=${f.query}&display=swap`;
    l.onload = ready;
    l.onerror = () => { delete asked[name]; done(); };
    document.head.appendChild(l);
  }));
}

/* ── Yazı ölçüsü ── */

const scratch = document.createElement('canvas').getContext('2d');
export const weightOf = (el) => (fontInfo(el.font).hasBold === false ? 400 : el.weight || 400);
const fontOf = (el) => `${el.italic ? 'italic ' : ''}${weightOf(el)} ${el.size}px "${el.font}", "Exo 2", sans-serif`;
const shownText = (el) => (el.upper ? String(el.text).toLocaleUpperCase('tr-TR') : String(el.text));
const padX = (el) => (el.bg || el.border ? Math.round(el.size * 0.5) : 0);
const padY = (el) => (el.bg || el.border ? Math.round(el.size * 0.28) : 0);

const useFont = (x, el) => {
  x.font = fontOf(el);
  if ('letterSpacing' in x) x.letterSpacing = `${(el.ls || 0) * el.size}px`;
};

export function lines(el) {
  useFont(scratch, el);
  const max = el.w - padX(el) * 2;
  const out = [];
  shownText(el).split('\n').forEach((para) => {
    let line = '';
    para.split(' ').forEach((word) => {
      const next = line ? line + ' ' + word : word;
      if (scratch.measureText(next).width <= max + 1) { line = next; return; }
      if (line) out.push(line);
      line = word;
      // Kutudan uzun tek kelime harf harf bölünür
      while (scratch.measureText(line).width > max + 1 && Array.from(line).length > 1) {
        const chars = Array.from(line);
        let n = chars.length - 1;
        while (n > 1 && scratch.measureText(chars.slice(0, n).join('')).width > max + 1) n--;
        out.push(chars.slice(0, n).join(''));
        line = chars.slice(n).join('');
      }
    });
    out.push(line);
  });
  return out;
}

export function textWidth(el) {
  useFont(scratch, el);
  return Math.ceil(Math.max(...shownText(el).split('\n').map((l) => scratch.measureText(l).width))) + padX(el) * 2 + 2;
}

/** İstenen genişliğe tek satırda sığan en büyük boy */
export function fitSize(el, width, max, min = 40) {
  const probe = { ...el, size: 100, bg: null, border: null };
  return clamp(Math.floor((width / Math.max(1, textWidth(probe) - 2)) * 100), min, max);
}

/** Kutunun ölçüsü içeriğinden gelen ögelerde yeniden hesaplanır */
export function settle(el) {
  if (el.type === 'text' && el.auto) {
    // Kutu yazıya göre daralıp genişler; hizasına göre sol kenarı, ortası ya da sağ kenarı yerinde kalır
    const w = Math.min(el.max || 960, textWidth(el));
    if (Math.abs(w - el.w) > 0.5) { el.x += el.align === 'center' ? (el.w - w) / 2 : el.align === 'right' ? el.w - w : 0; el.w = w; }
  }
  if (el.type === 'text') el.h = Math.round(lines(el).length * el.size * (el.lh || 1.15) + padY(el) * 2);
  else if (el.type === 'photo' || el.type === 'logo') { const r = images.get(el.src); if (r && r.w) el.h = Math.round((el.w * r.h) / r.w); }
  else if (el.type === 'exif') el.h = Math.round(el.w * (exifTop(el).length ? 0.305 : 0.16));
  return el;
}

/* ── Ögeler ── */

const shadows = { soft: [0.35, 24, 12], deep: [0.65, 48, 26] };
const box = (x, l, t, w, h, r) => { x.beginPath(); if (r && x.roundRect) x.roundRect(l, t, w, h, r); else x.rect(l, t, w, h); };

/** Gölge ayarları tuval ölçeğinden etkilenmez; küçük önizlemede de aynı görünsün diye ölçekle çarpılır */
let unit = 1;
const scaled = (x, blur, y) => { x.shadowBlur = blur * unit; x.shadowOffsetY = y * unit; };

function drawText(x, el) {
  const px = padX(el);
  const py = padY(el);
  if (el.bg) { x.fillStyle = el.bg; x.fillRect(0, 0, el.w, el.h); }
  if (el.border) { x.strokeStyle = el.border; x.lineWidth = Math.max(3, el.size * 0.07); x.strokeRect(x.lineWidth / 2, x.lineWidth / 2, el.w - x.lineWidth, el.h - x.lineWidth); }
  useFont(x, el);
  x.textBaseline = 'alphabetic';
  x.textAlign = el.align || 'left';
  const step = el.size * (el.lh || 1.15);
  const mt = x.measureText('Ağ');
  const asc = mt.fontBoundingBoxAscent || el.size * 0.95;
  const desc = mt.fontBoundingBoxDescent || el.size * 0.25;
  const at = el.align === 'center' ? el.w / 2 : el.align === 'right' ? el.w - px : px;
  lines(el).forEach((line, i) => {
    const y = py + i * step + (step - asc - desc) / 2 + asc;
    x.save();
    if (el.fx === 'soft') { x.shadowColor = 'rgba(0,0,0,.55)'; scaled(x, el.size * 0.22, el.size * 0.05); }
    if (el.fx === 'strong') { x.shadowColor = 'rgba(0,0,0,.95)'; scaled(x, el.size * 0.14, el.size * 0.07); }
    if (el.fx === 'outline') { x.lineJoin = 'round'; x.lineWidth = el.size * 0.13; x.strokeStyle = isDark(el.color) ? '#ffffff' : '#0e1116'; x.strokeText(line, at, y); }
    if (el.fx === 'hollow') { x.lineJoin = 'round'; x.lineWidth = Math.max(2, el.size * 0.03); x.strokeStyle = el.color; x.strokeText(line, at, y); }
    else { x.fillStyle = el.color; x.fillText(line, at, y); }
    x.restore();
  });
}

function drawTape(x, cx, cy, w, h, deg) {
  x.save();
  x.translate(cx, cy);
  x.rotate((deg * Math.PI) / 180);
  x.shadowColor = 'rgba(0,0,0,.25)';
  scaled(x, 8, 4);
  x.fillStyle = 'rgba(253,246,212,.86)';
  x.fillRect(-w / 2, -h / 2, w, h);
  x.restore();
}

function drawPhoto(x, el) {
  const { w, h } = el;
  const r = got(el.src);
  const k = w / 880; // çerçeve payları fotoğrafla birlikte büyür
  const frame = el.frame || 'none';
  const round = frame === 'none' ? el.radius || 0 : 0;

  x.save();
  const s = shadows[el.shadow];
  if (s) { x.shadowColor = `rgba(0,0,0,${s[0]})`; scaled(x, s[1], s[2]); }
  if (frame === 'polaroid' || frame === 'polaroid_tape') { x.fillStyle = '#faf8f5'; x.fillRect(-26 * k, -26 * k, w + 52 * k, h + 176 * k); }
  else if (frame === 'tape_corners') { x.fillStyle = '#fff'; x.fillRect(-9 * k, -9 * k, w + 18 * k, h + 18 * k); }
  else if (frame === 'film') { x.fillStyle = '#17171a'; x.fillRect(-18 * k, -46 * k, w + 36 * k, h + 92 * k); }
  else if (el.shadow && el.shadow !== 'none') { x.fillStyle = '#000'; box(x, 1, 1, w - 2, h - 2, round); x.fill(); }
  x.restore();

  if (frame === 'film') {
    x.fillStyle = 'rgba(255,255,255,.82)';
    const n = Math.max(6, Math.round(w / (56 * k)));
    for (let i = 0; i < n; i++) {
      const l = ((i + 0.5) * w) / n - 13 * k;
      x.fillRect(l, -32 * k, 26 * k, 17 * k);
      x.fillRect(l, h + 15 * k, 26 * k, 17 * k);
    }
  }

  x.save();
  box(x, 0, 0, w, h, round);
  x.clip();
  if (r) {
    if (el.flipX || el.flipY) { x.translate(el.flipX ? w : 0, el.flipY ? h : 0); x.scale(el.flipX ? -1 : 1, el.flipY ? -1 : 1); }
    const light = [['brightness', el.bright], ['contrast', el.contrast], ['saturate', el.sat]].filter(([, v]) => v && v !== 100).map(([n, v]) => `${n}(${v}%)`).join(' ');
    if (light && 'filter' in x) x.filter = light;
    x.imageSmoothingQuality = 'high';
    x.drawImage(r.img, 0, 0, w, h);
  } else {
    x.fillStyle = 'rgba(127,133,145,.35)';
    x.fillRect(0, 0, w, h);
    if (failed(el.src)) { x.fillStyle = '#fff'; x.font = '600 34px "Exo 2",sans-serif'; x.textAlign = 'center'; x.fillText('Fotoğraf yüklenemedi', w / 2, h / 2); }
  }
  x.restore();

  if (el.border) { x.strokeStyle = el.borderColor || '#ffffff'; x.lineWidth = el.border; box(x, el.border / 2, el.border / 2, w - el.border, h - el.border, round); x.stroke(); }
  if (frame === 'polaroid_tape') drawTape(x, w / 2, -26 * k, 190 * k, 54 * k, -2.5);
  if (frame === 'tape_corners') [[0, 0, -40], [w, 0, 40], [0, h, 40], [w, h, -40]].forEach(([l, t, d]) => drawTape(x, l, t, 124 * k, 46 * k, d));
}

const tinted = new Map();
function drawLogo(x, el) {
  const r = got(el.src);
  if (!r) return;
  let img = r.img;
  if (el.tint) {
    const key = el.src + el.tint;
    if (!tinted.has(key)) {
      const c = document.createElement('canvas');
      c.width = r.img.width; c.height = r.img.height;
      const t = c.getContext('2d');
      t.drawImage(r.img, 0, 0);
      t.globalCompositeOperation = 'source-in';
      t.fillStyle = el.tint;
      t.fillRect(0, 0, c.width, c.height);
      tinted.set(key, c);
    }
    img = tinted.get(key);
  }
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, el.w, el.h);
}

const exifTop = (el) => [['Kamera', el.data.camera], ['Lens', el.data.lens]].filter(([, v]) => v);
const exifRow = (el) => [['Enstantane', el.data.shutter], ['Diyafram', el.data.aperture], ['ISO', el.data.iso], ['Odak', el.data.focal]].filter(([, v]) => v);

function drawExif(x, el) {
  const { w, h } = el;
  const k = w / 880;
  const c = el.color || '#ffffff';
  if (el.look === 'solid') { x.fillStyle = isDark(c) ? '#ffffff' : '#0e1116'; x.fillRect(0, 0, w, h); }
  else if (el.look === 'glass') { x.fillStyle = isDark(c) ? 'rgba(255,255,255,.82)' : 'rgba(8,10,14,.55)'; x.fillRect(0, 0, w, h); }
  else if (el.look === 'line') { x.strokeStyle = c; x.globalAlpha *= 0.55; x.lineWidth = 2.5 * k; x.strokeRect(0, 0, w, h); x.globalAlpha /= 0.55; }
  const row = (cells, top) => cells.forEach(([label, value], i) => {
    const cw = (w - 64 * k) / cells.length;
    const l = 32 * k + i * cw;
    const base = x.globalAlpha;
    x.textAlign = 'left';
    x.fillStyle = c;
    x.globalAlpha = base * 0.72;
    x.font = `400 ${24 * k}px "${el.font || 'Exo 2'}","Exo 2",sans-serif`;
    x.fillText(label, l, top + 24 * k);
    x.globalAlpha = base;
    let size = 38 * k;
    const set = () => { x.font = `700 ${size}px "${el.font || 'Exo 2'}","Exo 2",sans-serif`; };
    set();
    while (x.measureText(String(value)).width > cw - 14 * k && size > 16 * k) { size -= k; set(); }
    x.fillText(String(value), l, top + 68 * k);
  });
  const top = exifTop(el);
  if (top.length) row(top, 36 * k);
  if (exifRow(el).length) row(exifRow(el), top.length ? 156 * k : 32 * k);
}

function drawShape(x, el) {
  const { w, h } = el;
  x.fillStyle = x.strokeStyle = el.color;
  if (el.kind === 'circle') { x.beginPath(); x.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); x.fill(); }
  else if (el.kind === 'frame') { x.lineWidth = el.stroke || 8; x.strokeRect(x.lineWidth / 2, x.lineWidth / 2, w - x.lineWidth, h - x.lineWidth); }
  else if (el.kind === 'arrow') {
    const t = Math.max(4, h * 0.14);
    x.lineWidth = t; x.lineJoin = 'miter';
    x.beginPath(); x.moveTo(0, h / 2); x.lineTo(w - t, h / 2); x.moveTo(w - h / 2 - t * 0.7, t); x.lineTo(w - t, h / 2); x.lineTo(w - h / 2 - t * 0.7, h - t); x.stroke();
  } else x.fillRect(0, 0, w, h);
}

const DRAW = { text: drawText, photo: drawPhoto, logo: drawLogo, exif: drawExif, shape: drawShape };

/* ── Zemin ── */

const blurs = new Map();
/** Fotoğrafın bulanık, sayfayı kaplayan hâli (küçük tuvalde bir kez hazırlanır) */
function blurred(src, r) {
  if (blurs.has(src)) return blurs.get(src);
  const c = document.createElement('canvas');
  c.width = 270; c.height = 480;
  const x = c.getContext('2d');
  const k = Math.max(330 / r.w, 540 / r.h);
  if ('filter' in x) x.filter = 'blur(12px) brightness(.7)';
  x.drawImage(r.img, 135 - (r.w * k) / 2, 240 - (r.h * k) / 2, r.w * k, r.h * k);
  if (!('filter' in x)) { x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(0, 0, 270, 480); }
  blurs.set(src, c);
  return c;
}

const cover = (x, img, w, h) => { const k = Math.max(W / w, H / h); x.drawImage(img, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k); };

const videos = new Map();
export function video(src) {
  if (!videos.has(src)) {
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous'; v.muted = v.loop = v.playsInline = true; v.preload = 'auto';
    v.src = absolute(src);
    v.addEventListener('loadeddata', announce);
    v.play().catch(() => {});
    videos.set(src, v);
  }
  return videos.get(src);
}
export const stopVideos = () => { videos.forEach((v) => { v.pause(); v.removeAttribute('src'); v.load(); }); videos.clear(); };

function drawBg(x, bg) {
  x.fillStyle = bg.color || '#0e1116';
  x.fillRect(0, 0, W, H);
  if (bg.type === 'blur' && bg.src) {
    const r = got(bg.src);
    if (!r) return;
    x.imageSmoothingQuality = 'high';
    x.drawImage(blurred(bg.src, r), 0, 0, W, H);
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(0,0,0,.4)'); g.addColorStop(0.5, 'rgba(0,0,0,.12)'); g.addColorStop(1, 'rgba(0,0,0,.6)');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  } else if (bg.type === 'gradient') {
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, bg.color); g.addColorStop(1, bg.color2 || '#0e1116');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  } else if (bg.type === 'image') {
    const r = got(bg.src);
    if (r) cover(x, r.img, r.img.width, r.img.height);
  } else if (bg.type === 'video') {
    const v = video(bg.src);
    if (v.readyState >= 2) cover(x, v, v.videoWidth, v.videoHeight);
  }
}

/** Sayfayı tuvale çizer. skip: o anda yerinde düzenlenen yazının kimliği */
export function draw(canvas, page, { width = W, skip } = {}) {
  const k = width / W;
  const h = Math.round(H * k);
  if (canvas.width !== width || canvas.height !== h) { canvas.width = width; canvas.height = h; }
  const x = canvas.getContext('2d');
  unit = k;
  x.setTransform(k, 0, 0, k, 0, 0);
  drawBg(x, page.bg);
  page.els.forEach((el) => {
    if (el.hide || el.id === skip) return;
    settle(el);
    x.save();
    x.translate(el.x + el.w / 2, el.y + el.h / 2);
    if (el.rot) x.rotate((el.rot * Math.PI) / 180);
    x.translate(-el.w / 2, -el.h / 2);
    x.globalAlpha = el.op == null ? 1 : el.op;
    DRAW[el.type](x, el);
    x.restore();
  });
  return canvas;
}

const sources = (page) => [page.bg.type === 'blur' || page.bg.type === 'image' ? page.bg.src : null, ...page.els.filter((e) => !e.hide && (e.type === 'photo' || e.type === 'logo')).map((e) => e.src)].filter(Boolean);
export const ensure = (page) => Promise.all([
  ...sources(page).map(loadImage),
  ...page.els.filter((e) => e.type === 'text' || e.type === 'exif').map((e) => loadFont(e.font || 'Exo 2')),
]);

/** Paylaşılacak ya da indirilecek tam boy görsel; eksik fotoğrafla dışarı çıkmaz */
export async function render(page) {
  await ensure(page);
  if (sources(page).some(failed)) throw new Error('Sayfadaki bir fotoğraf yüklenemedi. Fotoğrafı değiştirip yeniden deneyin.');
  return draw(document.createElement('canvas'), page);
}
export const toBlob = (canvas, type, q) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Görsel hazırlanamadı.'))), type, q));

/** Video zeminli sayfanın 5 saniyelik kaydı */
export async function record(page) {
  const c = await render(page);
  const v = video(page.bg.src);
  await v.play().catch(() => {});
  const type = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
  if (!type) throw new Error('Tarayıcınız video kaydını desteklemiyor.');
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: type, videoBitsPerSecond: 8000000 });
  const parts = [];
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  const end = new Promise((ok) => { rec.onstop = ok; });
  rec.start();
  const until = performance.now() + 5000;
  await new Promise((ok) => { const f = () => { draw(c, page); if (performance.now() < until) requestAnimationFrame(f); else ok(); }; f(); });
  rec.stop();
  await end;
  return { blob: new Blob(parts, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm' };
}

/* ── Seçim ── */

const local = (el, px, py) => {
  const a = (-(el.rot || 0) * Math.PI) / 180;
  const dx = px - (el.x + el.w / 2);
  const dy = py - (el.y + el.h / 2);
  return [dx * Math.cos(a) - dy * Math.sin(a) + el.w / 2, dx * Math.sin(a) + dy * Math.cos(a) + el.h / 2];
};
export function hit(page, px, py) {
  for (let i = page.els.length - 1; i >= 0; i--) {
    const el = page.els[i];
    if (el.hide) continue;
    const [lx, ly] = local(el, px, py);
    const slack = el.type === 'shape' ? Math.max(0, (36 - Math.min(el.w, el.h)) / 2) : 6;
    if (lx >= -slack && ly >= -slack && lx <= el.w + slack && ly <= el.h + slack) return el;
  }
  return null;
}

/** Döndürülmüş ögenin sayfadaki dış kutusu */
export function bounds(el) {
  const a = ((el.rot || 0) * Math.PI) / 180;
  const w = Math.abs(el.w * Math.cos(a)) + Math.abs(el.h * Math.sin(a));
  const h = Math.abs(el.w * Math.sin(a)) + Math.abs(el.h * Math.cos(a));
  const cx = el.x + el.w / 2;
  const cy = el.y + el.h / 2;
  return { l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2, cx, cy };
}

export function isDark(hex) {
  const v = parseInt(String(hex || '#fff').replace('#', '').replace(/^(.)(.)(.)$/, '$1$1$2$2$3$3'), 16);
  return 0.299 * ((v >> 16) & 255) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255) < 140;
}

/** Fotoğrafın öne çıkan, birbirine benzemeyen renkleri */
export function palette(src, n = 6) {
  const r = images.get(src);
  if (!r || !r.img) return [];
  if (r.colors) return r.colors;
  const c = document.createElement('canvas');
  c.width = 48; c.height = 32;
  const x = c.getContext('2d', { willReadFrequently: true });
  try {
    x.drawImage(r.img, 0, 0, 48, 32);
    const d = x.getImageData(0, 0, 48, 32).data;
    const bins = {};
    for (let i = 0; i < d.length; i += 4) {
      const k = [d[i], d[i + 1], d[i + 2]].map((v) => v >> 5).join();
      const b = (bins[k] = bins[k] || [0, 0, 0, 0]);
      b[0]++; b[1] += d[i]; b[2] += d[i + 1]; b[3] += d[i + 2];
    }
    // Canlı renkler griden önce gelir
    const list = Object.values(bins).map((b) => { const p = [b[1] / b[0], b[2] / b[0], b[3] / b[0]]; return { p, s: b[0] * (1 + (Math.max(...p) - Math.min(...p)) / 40) }; }).sort((a, b) => b.s - a.s);
    const out = [];
    [70, 45, 25].forEach((gap) => list.forEach(({ p }) => { if (out.length < n && out.every((o) => Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) > gap)) out.push(p); }));
    r.colors = out.map((p) => '#' + p.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''));
  } catch (e) { r.colors = []; }
  return r.colors;
}
