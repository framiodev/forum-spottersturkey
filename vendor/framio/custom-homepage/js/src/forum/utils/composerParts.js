/**
 * Yazma penceresindeki metnin parçaları (yeni tasarım): yanıtlanan gönderi, fotoğraflar ve yazı.
 *
 * Kaydedilen metnin biçimi değişmez; yalnız ekranda ayrı durur. Fotoğraflar metnin başındaki kesintisiz bloktur:
 *   @"üye"#p12  [spotter-image …] [spotter-image …] - **Firma | Plaka** - **Model** …  yazı
 * Yazının ortasındaki fotoğraf kodları (eski mesajlar) yerinde kalır.
 */
const MENTION = /^@"[^"\n]+"#p\d+[ \n]*/;
const IMAGE = /^\[(?:(?:spotter|ulasimarsiv|framio)-image|upl-image(?:-[a-z]+)*)\b[^\]]*\]/i;
const KUNYE = /^\[framio-kunye[^\]]*\][\s\S]*?\[\/framio-kunye\]/i;
const KUNYE_LINES = /^(?:[ \t]*[-*•][ \t]+\*\*[^\n]+\*\*[ \t]*(?:\n|$))+/;
const QUOTE = /^(?:>[^\n]*(?:\n|$))+/;

/** Baştaki fotoğraf bloğunun bittiği yer (yoksa 0) ve içindekiler */
function scan(text) {
  const items = [];
  let i = 0;
  let end = 0;
  let kept = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const space = rest.match(/^\s+/);
    if (space) {
      i += space[0].length;
      continue;
    }
    const image = rest.match(IMAGE);
    const kunye = !image && items.length && (rest.match(KUNYE) || rest.match(KUNYE_LINES));
    // Fotoğrafa özel bilgi: ardından yeni fotoğraf geliyorsa blokta kalır, gelmiyorsa yazının parçasıdır
    const quote = !image && !kunye && items.length && rest.match(QUOTE);
    const hit = image || kunye || quote;
    if (!hit) break;
    items.push({ type: image ? 'image' : kunye ? 'kunye' : 'quote', raw: hit[0].trimEnd() });
    i += hit[0].length;
    if (!quote) {
      end = i;
      kept = items.length;
    }
  }
  return { end, items: items.slice(0, kept) };
}

export function split(content) {
  let text = content || '';
  const mention = (text.match(MENTION) || [''])[0];
  const after = text.slice(mention.length);
  const { end } = scan(after);
  if (!end) return { mention, photos: '', gap: '', rest: after };
  const photos = after.slice(0, end).trimEnd();
  const gap = after.slice(photos.length).match(/^\s*/)[0];
  return { mention, photos, gap, rest: after.slice(photos.length + gap.length) };
}

export function join({ mention, photos, gap, rest }) {
  if (!photos) return mention + rest;
  return (mention ? mention.trimEnd() + '\n\n' : '') + photos + (rest ? gap || '\n\n' : '\n') + rest;
}

/** Fotoğraf bloğu → gruplar: aynı künyeyi paylaşan fotoğraflar bir arada */
export function groupsOf(photos) {
  const groups = [];
  let open = null;
  scan(photos).items.forEach((item) => {
    if (item.type === 'image') {
      if (!open || open.closed) groups.push((open = { images: [], kunye: '', extra: [], closed: false }));
      const attr = (name) => (item.raw.match(new RegExp('\\b' + name + '="?([^"\\]]*)"?', 'i')) || [])[1] || '';
      open.images.push({ raw: item.raw, id: (item.raw.match(/\bid="?(\d+)/i) || [])[1] || '', url: attr('url') });
      return;
    }
    open.closed = true;
    if (item.type === 'kunye' && !open.kunye) open.kunye = item.raw;
    else open.extra.push(item.raw);
  });
  return groups;
}

export const fromGroups = (groups) =>
  groups
    .filter((g) => g.images.length)
    .map((g) => [g.images.map((i) => i.raw).join('\n'), g.kunye].filter(Boolean).join('\n\n') + (g.extra.length ? '\n\n' + g.extra.join('\n\n') : ''))
    .join('\n\n');

/** Künyenin satırları: ["Bektaşlar Turizm | 06 ENB 303", "Mercedes-Benz O303", "Eskişehir / '26"] */
export const kunyeLines = (kunye) =>
  kunye
    .replace(/\[\/?framio-kunye[^\]]*\]/gi, '')
    .split('\n')
    .map((l) =>
      l
        .replace(/^\s*[-*•]\s+/, '')
        .replace(/\*\*/g, '')
        .trim()
    )
    .filter(Boolean);
