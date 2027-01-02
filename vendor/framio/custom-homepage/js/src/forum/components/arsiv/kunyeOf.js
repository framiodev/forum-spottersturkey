import { splitPost } from '../../utils/kunye';

const cache = new Map();

/** Hat satırı: numara, ardından en az iki durak. "34BZ | Zincirlikuyu - Beylikdüzü" ya da arada çizgi olmadan */
export const ROUTE = /^\s*(\d{1,3}[A-ZÇĞİÖŞÜ]{0,3}|[A-Z]{1,3}\d{1,3}[A-Z]?)[\s|:]+(.+?\s[-–>]\s.+?)\s*$/;

/**
 * Fotoğraf grubunun künyesi: { company, plate, model, place, year, route: { no, stops } | null }.
 * Yıl yalnız künyede '26 biçiminde yazılır; burada ayrı döner.
 */
export default function kunyeOf(group) {
  const html = group.postContentHtml || '';
  const key = group.group_id + ':' + html.length;
  if (cache.has(key)) return cache.get(key);
  const out = { company: '', plate: '', model: '', place: '', year: '', route: null };
  splitPost(html, []).fields.forEach((f) => {
    if (f.key === 'place') {
      const m = /^(.*?)\s*[/|]\s*(['’‘`]\s?\d{2}|(?:19|20)\d{2})$/.exec(f.value);
      out.place = m ? m[1].trim() : f.value;
      out.year = m ? "'" + m[2].replace(/\D/g, '').slice(-2) : '';
    } else if (f.key === 'route') out.route = routeOf(f.value);
    else if (f.key === 'info' && !out.route && ROUTE.test(f.value)) out.route = routeOf(f.value);
    else if (f.key in out && !out[f.key]) out[f.key] = f.value;
  });
  // Künyesi okunamayan eski gönderi: konunun adı
  if (!out.company && !out.plate && !out.model) out.model = group.discussionTitle || '';
  cache.set(key, out);
  return out;
}

/** "34BZ Zincirlikuyu - Beylikdüzü" → { no, stops } */
function routeOf(value) {
  const m = ROUTE.exec(value);
  return m ? { no: m[1], stops: m[2].split(/\s+[-–>]\s+/).map((s) => s.trim()).filter(Boolean) } : null;
}

export const nameOf = (k) => k.company || k.plate || k.model;
