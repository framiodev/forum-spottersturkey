import { SAFE, W, bounds, fitSize, isDark, loadFont, loadImage, ratioOf, settle, uid } from './engine';

/** Hikâye şablonları, foto yerleşimleri ve panelden eklenen hazır parçalar */

const INK = '#0e1116';
const QUIET = '#aab1bd';
const RED = '#a50020';

const add = (o) => settle({ id: uid(), rot: 0, op: 1, ...o });
const text = (name, value, x, y, w, o) => add({ type: 'text', name, text: value, x, y, w, font: 'Exo 2', size: 46, weight: 400, color: '#ffffff', align: 'left', lh: 1.18, auto: true, max: Math.max(960, w), ...o });
export const photo = (src, x, y, w, o) => add({ type: 'photo', name: 'Fotoğraf', src, x, y, w, h: Math.round(w / ratioOf(src)), frame: 'none', radius: 0, border: 0, shadow: 'none', ...o });
const logo = (lib, x, y, w, dark) => {
  const src = lib.logo;
  return src ? add({ type: 'logo', name: 'Logo', src, tint: dark ? INK : '#ffffff', x, y, w, h: Math.round(w / ratioOf(src)) }) : null;
};

/* ── Fotoğrafın bilgileri ── */

const BRANDS = /^(Mercedes[- ]Benz|MAN|Scania|Volvo|Ford|Neoplan|Setra|TEMSA|DAF|Otokar|Isuzu|Iveco|Bova|VDL|Van Hool|BMC|Karsan|Güleryüz|Renault|Irizar|Solaris|Tatra|Ikarus|Magirus|Boeing|Airbus|Embraer|Bombardier|ATR|McDonnell Douglas|Siemens|Alstom|CRRC|Hyundai|Rotem|TÜVASAŞ|TÜLOMSAŞ|TCDD)\s+(.+)$/i;

/** Künye satırları → { company, plate, model, brand, short, city, route } (3 ve 4 satırlı düzen) */
export function parseInfo(lines, fallbackTitle) {
  const l = (lines || []).map((v) => String(v).trim().replace(/'(\d\d)\b/g, '’$1')).filter(Boolean);
  let company = ''; let plate = ''; let model = ''; let city = ''; let route = '';
  if (l.length >= 4) [model, plate, route, city] = l;
  else {
    [company = '', plate = ''] = (l[0] || '').split('|').map((v) => v.trim());
    model = l[1] || '';
    city = l[2] || '';
  }
  const m = model.match(BRANDS);
  const title = fallbackTitle || '';
  return { company, plate, model, city, route, brand: m ? m[1] : '', short: m ? m[2] : model, title: company || model || title };
}

/* ── Foto yerleşimleri: her satırda fotoğraflar aynı yükseklikte, hiçbiri kesilmez ── */

const GAP = 12;
export const LAYOUTS = [[1], [1, 1], [1, 1, 1], [1, 2], [2, 2]];
export const layoutCount = (rows) => rows.reduce((a, b) => a + b, 0);

export function arrange(srcs, rows, area) {
  let i = 0;
  const lines = rows.map((n) => srcs.slice(i, (i += n))).filter((r) => r.length).map((r) => {
    const ratios = r.map(ratioOf);
    return { r, ratios, h: (area.w - GAP * (r.length - 1)) / ratios.reduce((a, b) => a + b, 0) };
  });
  const gaps = GAP * (lines.length - 1);
  const k = Math.min(1, (area.h - gaps) / lines.reduce((a, l) => a + l.h, 0));
  const out = [];
  let y = area.y;
  lines.forEach((line) => {
    const h = line.h * k;
    let x = area.x + (area.w - line.ratios.reduce((a, v) => a + v * h, 0) - GAP * (line.r.length - 1)) / 2;
    line.r.forEach((src, j) => { const w = line.ratios[j] * h; out.push({ src, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }); x += w + GAP; });
    y += h + GAP;
  });
  out.bottom = y - GAP;
  return out;
}

/** Sayfadaki fotoğrafları seçilen yerleşime oturtur; altlarındaki yazılar birlikte kayar */
export function applyLayout(page, rows, pool) {
  const old = page.els.filter((e) => e.type === 'photo');
  const srcs = old.map((e) => e.src);
  pool.forEach((s) => { if (srcs.length < layoutCount(rows) && !srcs.includes(s)) srcs.push(s); });
  if (srcs.length < layoutCount(rows)) return false;
  const boxes = old.map(bounds);
  const top = Math.round(Math.max(0, boxes.length ? Math.min(...boxes.map((b) => b.t)) : 260));
  const bottom = boxes.length ? Math.max(...boxes.map((b) => b.b)) : top;
  const below = page.els.filter((e) => e.type !== 'photo' && bounds(e).t >= bottom - 20);
  const tail = below.length ? Math.max(...below.map((e) => bounds(e).b)) - bottom : 0;
  const put = arrange(srcs, rows, { x: 0, y: top, w: W, h: Math.max(420, 1800 - top - tail) });
  const at = old.length ? page.els.indexOf(old[0]) : 0;
  const rest = page.els.filter((e) => e.type !== 'photo');
  const same = old[0] || {};
  const fresh = put.map((b) => {
    const prev = old.find((e) => e.src === b.src);
    return { ...photo(b.src, b.x, b.y, b.w), ...(prev || { frame: same.frame || 'none', shadow: same.shadow || 'none', radius: same.radius || 0, border: same.border || 0 }), x: b.x, y: b.y, w: b.w, h: b.h, rot: 0 };
  });
  rest.splice(Math.min(at, rest.length), 0, ...fresh);
  below.forEach((e) => { e.y = Math.round(e.y + put.bottom - bottom); });
  page.els = rest;
  return true;
}

/* ── Şablonlar ── */

/** Tek fotoğrafı verilen alana sığdırır, ortalar; alt kenarı `bottom` olur */
const single = (src, maxW, maxH, bottom, o) => {
  const r = ratioOf(src);
  const w = Math.min(maxW, maxH * r);
  return photo(src, Math.round((W - w) / 2), Math.round(bottom - w / r), Math.round(w), o);
};

const stack = (rows, x, y, w, gap = 8) => rows.filter((r) => r && r[1]).map(([name, value, o, extra = 0]) => {
  const el = text(name, value, x, y + extra, w, o);
  y = el.y + el.h + gap;
  return el;
});

const page = (bg, els) => ({ id: uid(), bg, els: els.flat().filter((e) => e && (e.type !== 'text' || e.text.trim())) });

const centered = (lib, i, o = {}) => {
  const src = lib.photos[0];
  const p = single(src, o.w || 880, o.maxH || 900, o.bottom || 1180, { shadow: 'deep', ...o.photo });
  const title = [i.company || (i.model ? '' : i.title), i.model].filter(Boolean).join('\n');
  const t = o.noTitle ? null : text('Başlık', title, 60, 0, 960, { size: Math.min(76, fitSize({ text: title, font: 'Exo 2', weight: 800 }, 940, 76)), weight: 800, align: 'center', fx: 'soft', lh: 1.14 });
  if (t) t.y = p.y - t.h - (o.gapTop || 54);
  const y = p.y + p.h + (o.gap || 54);
  const small = { size: 38, align: 'center', fx: 'soft', lh: 1.3 };
  return { p, t, y, info: () => stack([['Firma ve plaka', [i.company, i.plate].filter(Boolean).join(' | '), { ...small, weight: 700 }], ['Model', i.company || !t ? i.model : '', small], ['Yer', [i.route, i.city].filter(Boolean).join(', '), { ...small, color: '#d3d8e0' }], ['Fotoğrafçı', lib.author, { ...small, color: '#d3d8e0' }]], 60, y, 960, 0) };
};

export const TEMPLATES = [
  { name: 'Tam boy', make(lib, i) {
    const p = single(lib.photos[0], W, 800, 1370);
    const big = i.short || i.title;
    const size = fitSize({ text: big, font: 'Exo 2', weight: 800 }, 940, 300, 70);
    const t = text('Başlık', big, 58, 0, 964, { size, weight: 800, lh: 1 });
    t.y = p.y - t.h - Math.round(size * 0.02) - 24;
    const b = i.brand ? text('Marka', i.brand, 66, 0, 940, { size: 66, color: '#c3c9d4' }) : null;
    if (b) b.y = t.y - b.h + Math.round(size * 0.1);
    return page({ type: 'color', color: INK }, [p, b, t,
      stack([['Firma', i.company, { size: 58, weight: 800 }], ['Plaka', i.plate, {}], ['Yer', i.city, { color: QUIET }], ['Fotoğrafçı', lib.author, { color: QUIET }]], 66, p.y + p.h + 40, 700),
      logo(lib, 806, p.y + p.h + 190, 204)]);
  } },
  { name: 'Üç kare', min: 2, make(lib, i) {
    const srcs = lib.photos.slice(0, 3);
    const put = arrange(srcs, srcs.length > 2 ? [1, 2] : [1, 1], { x: 0, y: 260, w: W, h: 1100 });
    const size = fitSize({ text: i.model || i.title, font: 'Exo 2', weight: 800 }, 960, 92, 44);
    const rows = stack([['Başlık', i.model || i.title, { size, weight: 800 }], ['Firma', i.company, { size: 50 }], ['Yer', i.city, { size: 50, color: QUIET }]], 60, put.bottom + 34, 960, 6);
    return page({ type: 'color', color: INK }, [put.map((b) => photo(b.src, b.x, b.y, b.w)), rows, logo(lib, 816, put.bottom + 170, 204)]);
  } },
  { name: 'Büyük plaka', need: (i) => i.plate || i.company, make(lib, i) {
    const p = single(lib.photos[0], W, 760, 1340);
    const whole = i.plate || i.company;
    const m = whole.match(/^(\d{2})\s+(\S.*)$/);
    const rest = m ? m[2] : whole;
    const size = fitSize({ text: rest, font: 'Exo 2', weight: 900 }, 960, 232, 60);
    const a = m ? text('Plaka', m[1], 54, 0, 600, { size, weight: 900, lh: 1 }) : null;
    if (a) a.y = p.y - a.h - 6;
    const b = text('Plaka', rest, 54, p.y + p.h + 4, 1000, { size, weight: 900, lh: 1 });
    return page({ type: 'color', color: RED }, [p, a, b,
      stack([['Firma', i.plate ? i.company : '', { size: 50, weight: 700 }], ['Model', i.model, { size: 50 }], ['Yer', i.city, { size: 50 }]], 62, b.y + b.h + 6, 940, 0),
      logo(lib, 814, p.y - 190, 204)]);
  } },
  { name: 'Açık zemin', make(lib, i) {
    const p = single(lib.photos[0], 960, 780, 1020);
    const c = { color: INK };
    const size = fitSize({ text: i.title, font: 'Exo 2', weight: 800 }, 940, 104, 50);
    const rows = stack([['Başlık', i.title, { ...c, size, weight: 800 }], ['Plaka', i.plate, { ...c, size: 60 }], ['Model', i.company ? i.model : '', { ...c, size: 60 }], ['Yer', i.city, { size: 60, color: '#5b6370' }]], 60, p.y + p.h + 40, 960, 4);
    const end = rows[rows.length - 1];
    return page({ type: 'color', color: '#f3f4f6' }, [p, rows, logo(lib, 62, (end ? end.y + end.h : p.y + p.h) + 60, 230, true)]);
  } },
  { name: 'Klasik', make(lib, i) { const c = centered(lib, i); return page({ type: 'blur', src: lib.photos[0] }, [c.p, c.t, c.info()]); } },
  { name: 'Sinematik', make(lib, i) { const c = centered(lib, i, { w: W, bottom: 1260, photo: { shadow: 'none' }, maxH: 1000 }); return page({ type: 'blur', src: lib.photos[0] }, [c.p, c.t, c.info()]); } },
  { name: 'Polaroid', make(lib, i) {
    const c = centered(lib, i, { w: 800, bottom: 1130, photo: { frame: 'polaroid' }, gapTop: 80, maxH: 760 });
    const k = c.p.w / 880;
    const small = { align: 'center', color: '#1d222b', lh: 1.25 };
    const under = stack([['Firma ve plaka', [i.company, i.plate].filter(Boolean).join(' | ') || i.title, { ...small, size: Math.round(40 * k), weight: 700 }], ['Yer', [i.city, lib.author].filter(Boolean).join(', '), { ...small, size: Math.round(32 * k), color: '#5b6370' }]], c.p.x, c.p.y + c.p.h + Math.round(24 * k), c.p.w, 2);
    return page({ type: 'blur', src: lib.photos[0] }, [c.p, c.t, under]);
  } },
  { name: 'Film şeridi', make(lib, i) { const c = centered(lib, i, { w: 940, photo: { frame: 'film' }, gapTop: 104, gap: 100 }); return page({ type: 'blur', src: lib.photos[0] }, [c.p, c.t, c.info()]); } },
  { name: 'Bantlı', make(lib, i) { const c = centered(lib, i, { w: 840, photo: { frame: 'tape_corners' }, gapTop: 74, gap: 70 }); return page({ type: 'gradient', color: '#3a4352', color2: INK }, [c.p, c.t, c.info()]); } },
  { name: 'Çekim bilgisi', need: (i, lib) => lib.hasExif, make(lib, i) {
    const c = centered(lib, i, { bottom: 1040, maxH: 720 });
    const rows = c.info();
    const end = rows[rows.length - 1];
    return page({ type: 'blur', src: lib.photos[0] }, [c.p, c.t, rows, exifCard(lib, (end ? end.y + end.h : c.y) + 34)]);
  } },
];

export const usable = (t, lib) => lib.photos.length >= (t.min || 1) && (!t.need || t.need(lib.info, lib));
export const make = (t, lib) => t.make(lib, lib.info);
export const blank = () => page({ type: 'color', color: INK }, []);

/** Şablonlar fotoğrafların oranına göre kurulur; önce oranlar bilinmeli */
export const ready = (lib) => Promise.all([loadFont('Exo 2'), ...[...lib.photos.slice(0, 5), lib.logo].filter(Boolean).map(loadImage)]);

/* ── Parçalar ── */

const exifCard = (lib, y, o) => add({ type: 'exif', name: 'Çekim bilgisi', data: { ...lib.exif }, look: 'glass', color: '#ffffff', font: 'Exo 2', x: 100, y, w: 880, ...o });
const onLight = (pg) => pg.bg.type === 'color' && !isDark(pg.bg.color);
const fg = (pg) => (onLight(pg) ? INK : '#ffffff');

/** Sayfada boş görünen bir yere, ortalı ekler */
const place = (pg, el, at) => {
  if (at) { el.x = Math.round(at.x - el.w / 2); el.y = Math.round(at.y - el.h / 2); return el; }
  el.x = Math.round((W - el.w) / 2);
  const busy = pg.els.filter((e) => !e.hide).map(bounds).filter((b) => b.r > el.x && b.l < el.x + el.w);
  // Önce güvenli alanda, olmazsa sayfanın kalanında boşluk aranır; fotoğrafın üstüne en son çare konur
  for (const [from, to] of [[SAFE.top, SAFE.bottom], [90, 1850]]) {
    for (let y = from; y + el.h <= to; y += 10) if (busy.every((b) => b.t >= y + el.h + 12 || b.b <= y - 12)) { el.y = y; return el; }
  }
  el.y = Math.round(960 - el.h / 2);
  return el;
};
const snug = (el) => settle(el);

export const makeText = (pg, value, o, at) => place(pg, snug(text(o.name || 'Yazı', value, 0, 0, 960, { color: fg(pg), align: 'center', ...o })), at);
export const makeLabel = (pg, value, o, at) => place(pg, snug(text('Etiket', value, 0, 0, 960, { size: 46, weight: 800, align: 'center', lh: 1.1, ...o })), at);
export const makePhoto = (pg, src, at) => { const r = ratioOf(src); return place(pg, photo(src, 0, 0, Math.round(Math.min(840, 900 * r))), at); };
export const makeLogo = (pg, src, tint, at) => place(pg, add({ type: 'logo', name: 'Logo', src, tint, x: 0, y: 0, w: 300, h: Math.round(300 / ratioOf(src)) }), at);
export const makeExif = (pg, lib, at) => place(pg, exifCard(lib, 0, { color: fg(pg), look: onLight(pg) ? 'line' : 'glass' }), at);
export const makeShape = (pg, kind, at) => {
  const size = { line: [500, 6], rect: [320, 320], frame: [320, 320], circle: [280, 280], arrow: [320, 110] }[kind];
  return place(pg, add({ type: 'shape', kind, name: { line: 'Çizgi', rect: 'Kare', frame: 'Çerçeve', circle: 'Daire', arrow: 'Ok' }[kind], color: fg(pg), w: size[0], h: size[1], x: 0, y: 0 }), at);
};

export const LABELS = [
  ['Günün karesi', { bg: RED, color: '#ffffff' }],
  ['Yeni yükleme', { bg: '#ffffff', color: INK }],
  ['Nostalji', { bg: '#ffd84d', color: INK }],
  ['Devamı forumda', { border: '#ffffff', color: '#ffffff', weight: 600 }],
  ['Bugün yolda', { bg: '#1673b8', color: '#ffffff' }],
  ['Yeni teslimat', { bg: '#14603a', color: '#ffffff' }],
  ['Son sefer', { bg: INK, color: '#ffffff' }],
  ['Arşivden', { bg: '#e8dfcf', color: '#3a2f22' }],
];

/** Hazır yazılar: metin fotoğrafın bilgisinden gelir, yoksa örnek kalır */
export const STYLES = [
  ['Bebas Neue', 'title', 'Nostalji otobüsler', { size: 150, lh: 0.95 }],
  ['Playfair Display', 'city', 'Eskişehir', { size: 96, weight: 700 }],
  ['Caveat', '', 'Yolda bir gün', { size: 120, weight: 700 }],
  ['Orbitron', 'short', 'O303', { size: 92, weight: 700 }],
  ['Alfa Slab One', 'company', '1974', { size: 90 }],
  ['Oswald', '', 'SON SEFER', { size: 110, weight: 700 }],
  ['Pacifico', '', 'İyi yolculuklar', { size: 92 }],
  ['Russo One', 'plate', '06 ENB 303', { size: 96 }],
];
