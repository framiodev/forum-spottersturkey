import app from 'flarum/forum/app';

/**
 * Yayımlanmış mesajdaki fotoğraf kodları: pencerede çıkarma ve değiştirme (PhotoDeskModal, kunyeEdit).
 * Metnin geri kalanına dokunulmaz; kaydedilene kadar hiçbir şey sunucuya gitmez.
 */
const CODE = /\[(?:(?:spotter|ulasimarsiv|framio)-image|upl-image(?:-[a-z]+)*)\b[^\]]*\]/gi;
const KUNYE = /\[framio-kunye[^\]]*\][\s\S]*?\[\/framio-kunye\]/gi;
const KUNYE_NEXT = /^\s*\[framio-kunye[^\]]*\][\s\S]*?\[\/framio-kunye\]/i;
const LEGACY = /(?:^|\n)(?:[ \t]*[-*•][ \t]+\*\*[^\n]+\*\*[ \t]*(?:\n|$))+/g;

/** Koddaki kitaplık kimliği; eski eklentinin görsellerinde (upl-image) yoktur */
export const photoId = (raw) => (/^\[upl-/i.test(raw || '') ? null : (String(raw || '').match(/\bid="?(\d+)/) || [])[1] || null);

const count = (text, re) => (text.match(re) || []).length;

export function photoCodes(content) {
  return [...String(content || '').matchAll(CODE)].map((x) => ({ raw: x[0], start: x.index, end: x.index + x[0].length }));
}

/** Her fotoğrafın altında eski biçimde ayrı künye varsa hangisinin kime ait olduğu güvenle bilinemez: çıkarma kapalı kalır */
export function canRemovePhotos(content) {
  return count(content, KUNYE) > 0 || count(content, LEGACY) < 2;
}

/**
 * i. fotoğrafı metinden çıkarır. Künye yalnız o fotoğrafınsa birlikte çıkar; başka fotoğraflarla ortaksa kalır.
 *
 * @returns {{content: string, kunye: number}} kunye: çıkan künyenin sırası, çıkmadıysa -1
 */
export function removePhoto(content, i) {
  const codes = photoCodes(content);
  const at = codes[i];
  if (!at) return { content, kunye: -1 };
  const before = content.slice(0, at.start);
  const prev = codes[i - 1];
  const shared = prev && !count(content.slice(prev.end, at.start), KUNYE);
  const own = !shared && content.slice(at.end).match(KUNYE_NEXT);
  const rest = content.slice(at.end + (own ? own[0].length : 0));
  // Kodun satırı da kapanır; öncesi ve sonrası olduğu gibi kalır
  const left = before.trimEnd();
  const gap = before.slice(left.length);
  const next = rest.replace(/^[ \t]*\n+/, '');
  return { content: left ? left + (next ? gap || '\n' : '') + next : next, kunye: own ? count(before, KUNYE) : -1 };
}

/**
 * Ortak künyeli mesajda künyeler ayrıldıysa: ortak künye kalkar, her fotoğrafın altına kendi künyesi yazılır.
 * Fotoğraf ve künye sayısı uymuyorsa null.
 */
export function splitKunye(content, texts) {
  const codes = photoCodes(content);
  const blocks = count(content, KUNYE);
  if (texts.length < 2 || codes.length !== texts.length || blocks > 1 || (!blocks && count(content, LEGACY) > 1)) return null;
  const bare = blocks ? content.replace(KUNYE, '') : content.replace(LEGACY, '\n');
  const at = photoCodes(bare);
  let out = bare.slice(0, at[0].start);
  at.forEach((c, i) => {
    const last = i === at.length - 1;
    const between = bare.slice(c.end, last ? undefined : at[i + 1].start);
    const text = between.trim();
    out += c.raw + (texts[i] ? '\n' + texts[i] : '') + (text ? '\n\n' + text : '') + (last ? '\n' : '\n\n');
  });
  return out;
}

export function replacePhoto(content, i, code) {
  const at = photoCodes(content)[i];
  return at ? content.slice(0, at.start) + code + content.slice(at.end) : content;
}

const api = (path) => {
  const url = app.forum.attribute('apiUrl') + path;
  return window.location.protocol === 'https:' ? url.replace(/^http:/, 'https:') : url;
};

/** Yeni fotoğrafı imzasıyla yükler; yanıt gelmezse iki kez daha dener */
export async function uploadSwap(swap, attempt = 0) {
  const data = new FormData();
  data.append('spotter_image', swap.file);
  data.append('watermark_type', swap.selection || 'none');
  if (swap.name) data.append('custom_filename', swap.name);
  if (swap.owner) data.append('target_username', swap.owner);
  try {
    const res = await fetch(api('/framio-media/upload'), { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': app.session.csrfToken }, body: data });
    const json = await res.json();
    if (!res.ok || !json.bbcode || !json.id) throw new Error(json.error || 'HTTP ' + res.status);
    return json;
  } catch (e) {
    if (attempt >= 2) throw e;
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    return uploadSwap(swap, attempt + 1);
  }
}

/** Kaydedilemeyen değişikliğin yüklediği fotoğraf kitaplıkta kalmasın */
export const dropUpload = (id) => app.request({ method: 'DELETE', url: api('/framio-media/image/' + id), errorHandler: () => {} }).catch(() => {});

/** Gönderiden kalkan fotoğraf: başka yerde kullanılmıyorsa galeriden ve buluttan kalıcı silinir */
export const discardPhoto = (id) =>
  app.request({ method: 'DELETE', url: api('/framio-media/image/' + id), params: { if_unused: 1 }, errorHandler: () => {} }).then((r) => (r && r.kept ? 'kept' : 'gone')).catch(() => 'failed');

/** Yeni fotoğraf, yerine geldiği fotoğrafın müziğini ve künyedeki çekim yerini alır */
export async function inheritDetails(id, oldId, location) {
  let music = null;
  if (oldId) {
    const old = await app.request({ method: 'GET', url: api('/framio-media/image/' + oldId), errorHandler: () => {} }).catch(() => null);
    music = (old && old.music_data) || null;
  }
  if (!music && !location) return;
  await app.request({ method: 'PATCH', url: api('/framio-media/image/' + id + '/custom-data'), body: { custom_music: music, custom_gps: null, location_name: location || null }, errorHandler: () => {} }).catch(() => {});
}
