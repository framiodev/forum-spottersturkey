/**
 * Framio Asistan görev yardımcıları: EXIF çekim yılı, plaka, zaman çizelgesi, cevap yorumlama.
 */

/** Fotoğrafın çekim yılı (EXIF DateTimeOriginal), yoksa dosya tarihi */
export async function shotYear(file) {
  try {
    const buf = await file.slice(0, 128 * 1024).arrayBuffer();
    const text = new TextDecoder('latin1').decode(new Uint8Array(buf));
    const m = text.match(/(19|20)\d{2}:[01]\d:[0-3]\d [0-2]\d:[0-5]\d:[0-5]\d/);
    if (m) return Number(m[0].slice(0, 4));
  } catch (e) {}
  return file.lastModified ? new Date(file.lastModified).getFullYear() : null;
}

/** Dosya adındaki plaka ("02 ADH 788.webp" → "02ADH788"), çeşitlilik için */
export function plateKey(name) {
  const m = String(name || '')
    .toLocaleUpperCase('tr-TR')
    .match(/(0[1-9]|[1-7]\d|8[01])[\s_.-]*([A-ZÇĞİÖŞÜ]{1,3})[\s_.-]*(\d{2,5})/);
  return m ? m[1] + m[2] + m[3] : null;
}

/**
 * Paylaşım zamanları: "7 gün, günde 10, saat 12:00" → 70 zaman. Saat bugün geçtiyse yarından başlar.
 * Aynı gündeki paylaşımlar akışı doldurmasın diye 3 dakika arayla sıralanır.
 */
export function slots({ count, days, perDay, time }) {
  const [hh, mm] = String(time || '12:00').split(':').map(Number);
  perDay = perDay || (days ? Math.ceil(count / days) : count);
  days = days || Math.ceil(count / perDay);
  const start = new Date();
  start.setSeconds(0, 0);
  const first = new Date(start);
  first.setHours(hh, mm, 0, 0);
  if (first <= start) first.setDate(first.getDate() + 1);

  const out = [];
  for (let d = 0; d < days && out.length < count; d++) {
    for (let i = 0; i < perDay && out.length < count; i++) {
      const t = new Date(first);
      t.setDate(first.getDate() + d);
      t.setMinutes(t.getMinutes() + i * 3);
      out.push(t);
    }
  }
  return out;
}

/** Sunucuya yerel saatle gönderim: "2026-10-18 12:03" */
export function localStamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function humanDate(d) {
  return d.toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
}

/** "fark etmez", "otomatik", "sen seç" gibi serbest bırakma cevapları (cümlenin içinde de olabilir) */
export function isAny(text) {
  return /(fark etmez|farketmez|otomatik|sen seç|sen karar ver|kendin seç|uygun olan|uygununu|hepsi olur|her ?hangi|önemli değil|olmasın|^yok\b|^hayır\b)/i.test(String(text || '').trim().toLocaleLowerCase('tr-TR'));
}

export function isYes(text) {
  return /^(evet|tamam|olur|onay|başla|devam|uygun|peki|hadi|yap)/i.test(String(text || '').trim().toLocaleLowerCase('tr-TR'));
}

const KNOWN_BRANDS = [
  'mercedes-benz', 'mercedes', 'setra', 'neoplan', 'man', 'temsa', 'otokar', 'bmc', 'karsan',
  'isuzu', 'iveco', 'scania', 'volvo', 'ford', 'güleryüz', 'akia', 'tcv', 'hyundai', 'fiat',
  'renault', 'peugeot', 'volkswagen', 'daf', 'mitsubishi', 'yutong', 'bozankaya', 'solaris',
  'van hool', 'vdl', 'irizar', 'skoda', 'togg',
];

const SECTION_RE = /(şehirlerarası|şehiriçi|turizm|kamyon|çekici|midibüs|minibüs|tramvay|metro|tren|vapur|feribot|uçak|havacılık)/i;
const KASA_RE = /^(yeni kasa|eski kasa|makyajlı|facelift|euro\s*\d)$/i;
const DETAIL_RE = /(otogar içi|peron|çıkış|giriş|park|garaj|cadde|bulvar|kavşak|durak|terminal içi|ön|arka|yan)/i;

/**
 * Yapılandırılmış Drive / klasör yolundan künye çıkarır:
 * ".../2026/Şehirler/Ankara/Şehirlerarası Otobüsler/AŞTİ Otogar/Otogar İçi/Peron Çıkışı/Mercedes-Benz/Travego/Yeni Kasa/16 SHD/Pamukkale/06 FTA 598/..."
 */
export function parseArchivePath(path, fileName = '') {
  const segs = String(path || '')
    .split(/[\\/]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!segs.length) return null;

  // Son segment dosya adıysa ayır
  if (fileName && segs[segs.length - 1] === fileName) segs.pop();
  else if (/\.[a-z0-9]{2,5}$/i.test(segs[segs.length - 1])) segs.pop();

  const out = { company: '', plate: '', brand: '', model: '', location: '', year: '', section: '', note: '', fromPath: false };
  let city = '';
  let locMain = '';
  let sectionIdx = -1;
  let brandIdx = -1;
  let plateIdx = -1;

  const formatPlate = (s) => {
    const m = String(s || '')
      .toLocaleUpperCase('tr-TR')
      .match(/\b(0[1-9]|[1-7]\d|8[01])[\s_.-]*([A-ZÇĞİÖŞÜ]{1,3})[\s_.-]*(\d{2,5})\b/);
    return m ? `${m[1]} ${m[2]} ${m[3]}` : '';
  };

  segs.forEach((seg, i) => {
    const low = seg.toLocaleLowerCase('tr-TR');
    if (!out.year && /^(19\d{2}|20\d{2})$/.test(seg)) out.year = seg;
    if (low === 'şehirler' && segs[i + 1]) city = segs[i + 1];
    if (sectionIdx === -1 && SECTION_RE.test(seg)) {
      sectionIdx = i;
      out.section = seg;
    }
    if (brandIdx === -1 && KNOWN_BRANDS.some((b) => low === b || low.startsWith(b + ' '))) {
      brandIdx = i;
      out.brand = seg;
    }
    const pl = formatPlate(seg);
    if (pl) {
      plateIdx = i;
      out.plate = pl;
    }
  });

  if (!out.plate && fileName) out.plate = formatPlate(fileName);

  // Konum: bölüm sonrası ilk genel konum klasörü (detay klasörleri hariç)
  if (sectionIdx !== -1) {
    const end = brandIdx !== -1 ? brandIdx : segs.length;
    for (let i = sectionIdx + 1; i < end; i++) {
      if (!DETAIL_RE.test(segs[i]) && !/^(19\d{2}|20\d{2})$/.test(segs[i])) {
        locMain = segs[i];
        break;
      }
    }
  }
  if (locMain && city && !locMain.toLocaleLowerCase('tr-TR').includes(city.toLocaleLowerCase('tr-TR'))) {
    out.location = `${locMain}, ${city}`;
  } else {
    out.location = locMain || city || '';
  }

  // Model, kasa ve firma: marka ile plaka arasındaki klasörler
  if (brandIdx !== -1) {
    const end = plateIdx > brandIdx ? plateIdx : segs.length;
    const between = segs.slice(brandIdx + 1, end);
    if (between.length) {
      // Plaka varsa ondan hemen önceki klasör firmadır (ör. "Pamukkale")
      if (plateIdx > brandIdx && between.length >= 2) {
        out.company = between.pop();
      }
      const modelParts = [];
      between.forEach((p) => {
        if (KASA_RE.test(p)) out.note = out.note ? `${out.note}, ${p}` : p;
        else modelParts.push(p);
      });
      out.model = modelParts.join(' ');
    }
  }

  out.fromPath = !!(out.brand || out.plate || out.year || out.location);
  return out.fromPath ? out : null;
}
