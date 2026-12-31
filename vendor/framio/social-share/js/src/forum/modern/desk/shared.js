import app from 'flarum/forum/app';
import { errorText, say } from '../util';

/** Sosyal Yönetim ekranlarının ortak parçaları (yeni tasarım) */

const call = (method, path, extra) =>
  app.request({ method, url: app.forum.attribute('apiUrl') + '/framio/social-planner' + path, errorHandler: () => {}, ...extra }).then((r) => r && r.data);
export const get = (path, params) => call('GET', path, { params });
export const post = (path, body) => call('POST', path, { body: body || {} });
export const patch = (path, body) => call('PATCH', path, { body });

/** Bir işi yürütür; sürerken `o.busy[key]` doludur, hata kullanıcıya söylenir */
export async function work(o, key, fn, fallback) {
  o.busy = o.busy || {};
  if (o.busy[key]) return undefined;
  o.busy[key] = true;
  m.redraw();
  try { return await fn(); }
  catch (e) { say('error', errorText(e, fallback || 'İşlem tamamlanamadı. Yeniden deneyin.')); return undefined; }
  finally { delete o.busy[key]; m.redraw(); }
}

/** Ekranın verisini alır: o.state 'wait' | 'ok' | 'fail' */
export async function load(o, fn) {
  const turn = (o.turn = {});
  o.state = o.state === 'ok' ? 'ok' : 'wait';
  o.reloading = true;
  try { await fn(() => o.turn === turn); if (o.turn === turn) o.state = 'ok'; }
  catch (e) { if (o.turn === turn) { if (o.state === 'ok') say('error', errorText(e, 'Bilgiler yenilenemedi.')); else { o.state = 'fail'; o.error = errorText(e, ''); } } }
  if (o.turn === turn) o.reloading = false;
  m.redraw();
}

/** Yüklenirken ve hata olduğunda ekranın yerine çıkan satır */
export const waiting = (o, again) => (o.state === 'fail'
  ? <p className="Sy-note">Bilgiler alınamadı. <button type="button" className="Sy-link" onclick={again}>Yeniden dene</button></p>
  : <p className="Sy-note" role="status">Yükleniyor</p>);

export const nf = (v) => Math.round(Number(v) || 0).toLocaleString('tr-TR');
export const DAYS = ['', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export const DAYS_SHORT = ['', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
export const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export const FORMAT = { IMAGE: 'Fotoğraf', CAROUSEL_ALBUM: 'Albüm', REELS: 'Reels', VIDEO: 'Video' };

const pad = (n) => String(n).padStart(2, '0');
export const parse = (s) => (s ? new Date(String(s).replace(' ', 'T')) : null);
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const hour = (d) => `${pad(d.getHours())}.${pad(d.getMinutes())}`;
export const isoDay = (d) => d.getDay() || 7;
export const plusDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const shortDate = (s) => { const d = parse(s); if (!d || isNaN(d)) return ''; const y = d.getFullYear(); return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}${y === new Date().getFullYear() ? '' : ' ' + y}`; };
export const toInput = (s) => (s ? String(s).replace(' ', 'T').slice(0, 16) : '');
/** Künye yılı her yerde ’26 biçiminde */
export const year = (s) => String(s || '').replace(/\/\s*'(\d\d)\b/g, '/ ’$1');

export const icon = (n) => <i className={n}></i>;

/* ── Fotoğraf ── */

const thumbOf = (u) => (/\/\d{9,}_[^/]+$/.test(u) ? u.replace(/\/(\d{9,}_[^/]+)$/, '/thumb_$1') : u);
const viaProxy = (u) => `${app.forum.attribute('apiUrl')}/framio/social-share/proxy-image?url=${encodeURIComponent(u)}`;
const ratios = {};
export const ratio = (u) => ratios[u] || 1.5;

/**
 * Adresleri sırayla dener; hiçbiri açılmazsa kısa bir açıklama gösterir.
 * attrs: src (adres ya da adres listesi), alt, full (büyük kopya), note, onratio
 */
export class Photo {
  oninit({ attrs }) { this.set(attrs); }
  onbeforeupdate({ attrs }) { if (this.key !== this.keyOf(attrs)) this.set(attrs); }
  keyOf(a) { return [].concat(a.src).join() + !!a.full; }
  set(a) {
    this.key = this.keyOf(a);
    this.i = 0;
    this.list = [].concat(a.src).filter(Boolean).flatMap((u) => {
      if (/cdninstagram|fbcdn/.test(u)) return /\.mp4/i.test(u) ? [] : [u, viaProxy(u)];
      const t = thumbOf(u);
      return a.full || t === u ? [u] : [t, u];
    });
  }
  view({ attrs }) {
    const u = this.list[this.i];
    if (!u) return <span className={'Sy-nophoto ' + (attrs.className || '')}>{icon('far fa-image')}{attrs.note ? <small>{attrs.note}</small> : null}</span>;
    const id = [].concat(attrs.src)[0];
    return <img key={u} className={attrs.className} src={u} alt={attrs.alt || ''} loading="lazy" referrerpolicy="no-referrer"
      onerror={() => { this.i++; if (!this.list[this.i] && attrs.onfail) attrs.onfail(); }}
      onload={(e) => { const r = e.target.naturalWidth / e.target.naturalHeight; if (ratios[id] === r) { e.redraw = false; return; } ratios[id] = r; }} />;
  }
}

/** Fotoğrafları satırlara yayar: aynı satırdakiler aynı yükseklikte, hiçbiri kesilmez */
export const wall = (items, src, cell, pattern = [2, 3, 3]) => {
  const rows = [];
  let i = 0;
  while (i < items.length) {
    const n = pattern[rows.length % pattern.length];
    rows.push(items.slice(i, i + n));
    i += n;
  }
  return rows.map((row, r) => {
    const n = pattern[r % pattern.length];
    return (
      <div className="Sy-wallRow">
        {row.map((it) => <div style={{ flex: `${ratio(src(it))} 1 0` }}>{cell(it)}</div>)}
        {row.length < n ? <div style={{ flex: `${(n - row.length) * 1.5} 1 0` }}></div> : null}
      </div>
    );
  });
};

/** Yazı düğmeli seçim: [[değer, ad]] */
export const choose = (list, cur, pick, label) => (
  <div className="Sy-choose" role="group" aria-label={label}>
    {list.map(([k, n]) => <button type="button" className={cur === k ? 'is-on' : ''} aria-pressed={String(cur === k)} onclick={() => pick(k)}>{n}</button>)}
  </div>
);

/** Açılan liste. attrs: label, items [[ad, fn, seçili]], right, className */
export class Menu {
  oncreate({ dom }) {
    this.off = (e) => { if (this.open && !dom.contains(e.target)) { this.open = false; m.redraw(); } };
    this.esc = (e) => { if (this.open && e.key === 'Escape') { this.open = false; e.stopPropagation(); m.redraw(); } };
    document.addEventListener('mousedown', this.off);
    dom.addEventListener('keydown', this.esc);
  }
  onremove() { document.removeEventListener('mousedown', this.off); }
  view({ attrs }) {
    return (
      <span className={'Sy-menu ' + (attrs.className || '')}>
        <button type="button" disabled={attrs.disabled} aria-expanded={String(!!this.open)} onclick={() => (this.open = !this.open)}>{attrs.label}{icon('fas fa-chevron-down')}</button>
        {this.open ? <div className={'Sy-pop' + (attrs.right ? ' is-right' : '')}>{attrs.items.map(([n, fn, on]) => <button type="button" className={on ? 'is-on' : ''} onclick={() => { this.open = false; fn(); }}>{n}</button>)}</div> : null}
      </span>
    );
  }
}

/** Seçeneklerden biri seçili duran açılan liste */
export const pickMenu = (list, cur, pick, o = {}) => <Menu {...o} label={(list.find(([k]) => k === cur) || list[0])[1]} items={list.map(([k, n]) => [n, () => pick(k), k === cur])} />;

const EMBED = /^https:\/\/(www\.)?instagram\.com\/(p|reel|tv)\/[^/?#]+/i;
/** Instagram'ın kendi gömülü görünümü (küçük görsel açılmadığında ve referanslarda) */
export const embed = (permalink) => { const u = String(permalink || '').match(EMBED); return u ? <iframe key={u[0]} className="Sy-embed" src={u[0] + '/embed/captioned/'} title="Instagram gönderisi" loading="lazy"></iframe> : null; };
export const canEmbed = (permalink) => EMBED.test(String(permalink || ''));
export const outside = (href, name, cls) => (/^https?:\/\//.test(href || '') ? <a className={cls || 'Sy-link'} href={href} target="_blank" rel="noopener noreferrer">{name}</a> : null);

/** Araç künyesi araştırmasının sonucu */
export const intelView = (x) => {
  if (!x) return null;
  if (x.wait) return <p className="Sy-note is-small" role="status">Araştırılıyor</p>;
  const d = x.data;
  const links = d.quick_links || {};
  return (
    <div className="Sy-intel">
      {d.web_summary ? <p>{d.web_summary}</p> : null}
      <h4>Referans hesaplarda</h4>
      {(d.social_matches || []).length ? d.social_matches.map((s) => outside(s.permalink, [<b>@{s.username}</b>, <span>{s.match_type}, {nf(s.likes)} beğeni</span>], 'Sy-intelRow')) : <p className="is-muted">Aynı araç paylaşılmamış.</p>}
      {(d.web_sources || []).length ? [<h4>Kaynaklar</h4>, d.web_sources.map((s) => outside(s.url, <b>{s.title}</b>, 'Sy-intelRow'))] : null}
      <div className="Sy-inline">{outside(links.google, 'Google')}{outside(links.instagram, 'Instagram')}{outside(links.youtube, 'YouTube')}</div>
    </div>
  );
};
export const askIntel = (o, id, body) => work(o, 'intel' + id, async () => {
  o.intel = o.intel || {};
  o.intel[id] = { wait: true };
  try { o.intel[id] = { data: await post('/desk/intel', body) }; } catch (e) { delete o.intel[id]; throw e; }
}, 'Künye araştırılamadı.');

/** Taslağı yazdırır; aynı plaka yakında paylaşıldıysa nedeni gösterip yine de isteyip istemediğini sorar */
export async function makeDraft(o, key, body) {
  return work(o, key, async () => {
    try { return await post('/drafts', body); }
    catch (e) {
      const why = errorText(e, '');
      if (e.status === 409 && /plaka/i.test(why) && !body.story_exception && confirm(why + '\n\nYeni bir hikâye açın varsa yine de taslak hazırlansın mı?')) return post('/drafts', { ...body, story_exception: true });
      throw e;
    }
  }, 'Taslak hazırlanamadı.');
}
