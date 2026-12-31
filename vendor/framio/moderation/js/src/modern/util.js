import app from 'flarum/forum/app';

/** "Yeni tasarım" açık mı (768px ve üstü)? Kapalıyken ve telefonda özgün ekranlar çalışır. */
export const isModern = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());
/** Ortak parçalar custom-homepage'dedir: Band, Thumb, people */
export const kit = () => window.FramioShowcase;
export const icon = (name) => <i className={'fas fa-' + name} aria-hidden="true"></i>;
export const say = (type, text) => app.alerts.show({ type }, text);

const REASONS = { off_topic: 'Konu dışı', inappropriate: 'Uygunsuz', spam: 'İstenmeyen içerik', other: 'Diğer' };
/** Bildirimin nedeni: { title, detail, by, approval } */
export function flagInfo(flag) {
  if (flag.type() === 'approval') return { title: 'Onay bekliyor', approval: true };
  const reason = flag.reason();
  return { title: REASONS[reason] || reason || (flag.reasonDetail() ? 'Diğer' : 'Bildirildi'), detail: flag.reasonDetail(), by: flag.user() || null };
}

/** Mesajın yazısı ve fotoğrafları ayrı ayrı (fotoğraflar kendi düzeninde gösterilir) */
const parsed = new WeakMap();
export function splitPost(post) {
  const html = post.contentHtml() || '';
  const known = parsed.get(post);
  if (known && known.html === html) return known;
  const dom = new DOMParser().parseFromString(html, 'text/html');
  const photos = [...dom.querySelectorAll('.framio-image-container img')].map((i) => ({ src: (i.getAttribute('data-src') || i.getAttribute('src') || '').trim(), alt: i.getAttribute('alt') || '' })).filter((p) => p.src);
  dom.querySelectorAll('.framio-image-container, script').forEach((el) => el.remove());
  const text = dom.body.textContent.replace(/\s+/g, ' ').trim();
  const out = { html, photos, text, rest: text || dom.body.querySelector('img, iframe, video') ? dom.body.innerHTML : '' };
  parsed.set(post, out);
  return out;
}

/** Bildirimleri kaldırır; başlıktaki sayaçlar ve İnceleme listesi yenilensin */
export function dismissFlags(post) {
  return app.request({ method: 'DELETE', url: `${app.forum.attribute('apiUrl')}/posts/${post.id()}/flags` }).then(() => {
    if (post.data.relationships) delete post.data.relationships.flags;
    if (app.flags) app.flags.pages = [];
    const n = app.forum.attribute('flagCount');
    if (typeof n === 'number') app.forum.pushAttributes({ flagCount: Math.max(0, n - 1) });
  });
}

/** Koyu pencerenin kabuğu (less/share.less Sh-). attrs: className, left, head, foot; çocukları sağ panelin içi */
export const Desk = {
  view: ({ attrs: { className, left, head, foot, onclose }, children }) => (
    <div className={'Modal modal-dialog fade ShareDesk is-mod ' + (className || '')}>
      <div className="Sh-window Sh-focus" tabindex="-1" oncreate={(v) => setTimeout(() => v.dom.isConnected && !v.dom.contains(document.activeElement) && v.dom.focus({ preventScroll: true }), 60)}>
        <div className="Md-left">{left}</div>
        <div className="Sh-panel">
          <div className="Sh-head">{head}<button type="button" className="Sh-x" aria-label="Kapat" onclick={onclose}>{icon('xmark')}</button></div>
          <div className="Sh-body Md-fields">{children}</div>
          {foot}
        </div>
      </div>
    </div>
  ),
};

/** Tek seçim. attrs: name, value, options [[anahtar, ad, açıklama]], onchange */
export const Choice = {
  view: ({ attrs: { name, value, options, onchange } }) => (
    <div role="radiogroup" aria-label={name}>
      {options.map(([key, label, note]) => (
        <button type="button" role="radio" aria-checked={String(key === value)} className={'Md-choice' + (key === value ? ' is-on' : '')} onclick={() => key !== value && onchange(key)}><i aria-hidden="true"></i><span>{label}{note ? <small>{note}</small> : null}</span></button>
      ))}
    </div>
  ),
};

/** Konu arama: ad ya da numarayla. attrs: skip(discussion), onselect */
export class TopicPicker {
  oninit() { this.q = ''; this.list = null; }
  onremove() { clearTimeout(this.timer); }
  find(q) {
    this.q = q;
    clearTimeout(this.timer);
    const text = q.trim();
    if (!text) return void (this.list = null);
    this.timer = setTimeout(() => {
      const id = /^#?(\d+)$/.exec(text);
      const quiet = { errorHandler: () => {} };
      const load = id ? app.store.find('discussions', id[1], {}, quiet).then((d) => [d]) : text.length < 3 ? Promise.resolve(null) : app.store.find('discussions', { filter: { q: text }, page: { limit: 8 } }, undefined, quiet);
      load.catch(() => []).then((list) => { if (this.q === q) this.list = list; m.redraw(); });
    }, 300);
  }
  view({ attrs: { skip, onselect } }) {
    const { Thumb } = kit();
    const list = this.list && [...this.list].filter((d) => d && !skip(d));
    return (
      <div className="Md-picker">
        <label>{icon('search')}<input type="search" placeholder="Konunun adı ya da numarası" value={this.q} oninput={(e) => this.find(e.target.value)} oncreate={(v) => v.dom.focus({ preventScroll: true })} /></label>
        {list ? list.map((d) => <button type="button" key={d.id()} onclick={() => { this.q = ''; this.list = null; onselect(d); }}><span><Thumb kind="discussions" id={d.id()} empty={<i className="far fa-comment" aria-hidden="true"></i>} /></span><span><b>{d.title()}</b><small>{Math.max(0, d.commentCount() - 1)} yanıt</small></span></button>) : null}
        {list && !list.length ? [<p key="none">Bu adla konu bulunamadı.</p>] : null}
      </div>
    );
  }
}
