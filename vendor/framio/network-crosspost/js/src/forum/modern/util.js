import app from 'flarum/forum/app';

/** "Yeni tasarım" açık mı (768px ve üstü)? Kapalıyken ve telefonda özgün pencereler çalışır. */
export const isModern = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());

export const say = (type, text) => app.alerts.show({ type }, text);
export const api = (path) => app.forum.attribute('apiUrl') + path;
export const get = (path, params) => app.request({ method: 'GET', url: api(path), params, errorHandler: () => {} });
export const errorText = (e, fallback) => (e && e.response && (e.response.error || (e.response.errors && e.response.errors[0] && e.response.errors[0].detail))) || fallback;

const low = (v) => String(v || '').toLocaleLowerCase('tr-TR');
export const fold = (v) => low(v).replace(/[çğıöşü]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' })[c]);

/** "Ulaşım Arşiv" → "Ulaşım Arşiv’de" */
export function at(name) {
  const w = low(name).trim();
  const vowel = (w.match(/[aeıioöuü](?=[^aeıioöuü]*$)/) || ['e'])[0];
  return `${name}’${/[fstkçşhp]$/.test(w) ? 't' : 'd'}${'aıou'.includes(vowel) ? 'a' : 'e'}`;
}

/* ── Künye: satırlar ↔ alanlar ── */

const PLATE = /^\d{2}\s*[A-ZÇĞİÖŞÜ]{1,3}\s*\d{2,4}\b/i;
const YEAR = /^(?:(.*?)\s*\/\s*)?['’]?(\d{4}|\d{2})$/;
const BRANDS = ['Mercedes-Benz', 'MAN', 'Setra', 'Neoplan', 'TEMSA', 'Otokar', 'Scania', 'Volvo', 'Ford Trucks', 'Ford', 'DAF', 'Iveco', 'BMC', 'Isuzu', 'Renault Trucks', 'Renault', 'Mitsubishi', 'Irizar', 'Karsan', 'Güleryüz', 'Bozankaya', 'Solaris', 'Van Hool'];

export function parseKunye(lines) {
  const k = { order: [], company: '', plate: '', brand: '', model: '', location: '', year: '', raw: [] };
  const rest = [];
  (lines || []).forEach((line) => {
    const y = line.match(YEAR);
    if (y && !k.order.includes('place')) {
      k.location = y[1] || '';
      k.year = y[2].slice(-2);
      k.order.push('place');
    } else if (line.includes(' | ') && PLATE.test(line.split(' | ').pop().trim()) && !k.order.includes('who')) {
      const i = line.lastIndexOf(' | ');
      k.company = line.slice(0, i).trim();
      k.plate = line.slice(i + 3).trim();
      k.order.push('who');
    } else if (PLATE.test(line) && !k.order.includes('who')) {
      k.plate = line;
      k.order.push('who');
    } else {
      rest.push(line);
      k.order.push('?' + (rest.length - 1));
    }
  });
  // Tanınmayan satırlardan bilinen bir markayla başlayan (yoksa sıradaki uygun satır) araçtır
  let car = rest.findIndex((l) => splitCar(l).known);
  if (car < 0 && rest.length) car = rest.length > 1 && !k.order.includes('who') ? 1 : 0;
  rest.forEach((line, i) => {
    const pos = k.order.indexOf('?' + i);
    if (i === car) {
      Object.assign(k, { brand: splitCar(line).brand, model: splitCar(line).model });
      k.order[pos] = 'car';
    } else if (i < car && !k.order.includes('who')) {
      k.company = line;
      k.order[pos] = 'who';
    } else {
      k.raw.push(line);
      k.order[pos] = 'raw' + (k.raw.length - 1);
    }
  });
  if (!k.order.includes('who')) k.order.unshift('who');
  if (!k.order.includes('car')) k.order.splice(k.order.indexOf('who') + 1, 0, 'car');
  if (!k.order.includes('place')) k.order.push('place');
  return k;
}

function splitCar(line) {
  const f = fold(line);
  const brand = BRANDS.find((b) => f === fold(b) || f.startsWith(fold(b) + ' '));
  if (brand) return { known: true, brand: line.slice(0, brand.length), model: line.slice(brand.length).trim() };
  const [first, ...more] = line.split(/\s+/);
  return { known: false, brand: first || '', model: more.join(' ') };
}

export function kunyeLines(k) {
  const year = String(k.year || '').replace(/\D/g, '').slice(-2);
  const make = {
    who: [k.company, k.plate].map((v) => v.trim()).filter(Boolean).join(' | '),
    car: [k.brand, k.model].map((v) => v.trim()).filter(Boolean).join(' '),
    place: [k.location.trim(), year ? "'" + year : ''].filter(Boolean).join(' / '),
  };
  return k.order.map((o) => (o.startsWith('raw') ? k.raw[Number(o.slice(3))] : make[o])).filter((l) => l && l.trim());
}

/** Firma & Marka Model */
export const kunyeTitle = (k) => [k.company, [k.brand, k.model].filter(Boolean).join(' ')].filter(Boolean).join(' & ');

/** Info, forumdaki TRIVIA biçiminde (lightbox ve paylaşma ekranı bu başlıktan tanır) */
export const infoText = (text) => (text.trim() ? '> [b][i]T R I V I A[/i][/b]\n> \n' + text.trim().split('\n').map((l) => '> ' + l).join('\n') : '');

/* ── Zaman ── */

const pad = (n) => String(n).padStart(2, '0');
export const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const DELAYS = [[0, 'Hemen'], [6, '6 saat sonra'], [12, '12 saat sonra'], [24, '1 gün sonra'], [48, '2 gün sonra'], [72, '3 gün sonra'], [120, '5 gün sonra'], [168, '1 hafta sonra']];
export const delayLabel = (h) => (DELAYS.find((d) => d[0] === h) || [0, `${h} saat sonra`])[1];

export function whenLabel(w) {
  if (!w.at) return delayLabel(w.h);
  const d = new Date(w.at);
  const time = `${pad(d.getHours())}.${pad(d.getMinutes())}`;
  const day = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toDateString(); };
  if (d.toDateString() === day(0)) return 'Bugün ' + time;
  if (d.toDateString() === day(1)) return 'Yarın ' + time;
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) + ' ' + time;
}
