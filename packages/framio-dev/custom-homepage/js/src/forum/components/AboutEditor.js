import app from 'flarum/forum/app';

/** "Hakkında" yazısı (custom-profile-page): okuma, kaydetme ve "Profilini düzenle" içindeki yazı alanı */
const url = (user) => `${app.forum.attribute('apiUrl')}/users/${user.id()}/custom-page`;
const P = 'huseyinfiliz-custom-profile-page.';

export const canEditAbout = (user) =>
  !!app.session.user && !!app.store.models['custom-profile-pages'] && !!(app.forum.attribute('canModerateCustomPage') || (app.session.user === user && app.forum.attribute('canEditOwnCustomPage')));

/** @returns {{ page, text }} yazı yoksa yönetimin hazır metniyle başlar */
export async function readAbout(user) {
  const res = await app.request({ method: 'GET', url: url(user) });
  const page = res && res.data && res.data.id ? app.store.pushPayload(res) : null;
  return { page, text: (page && page.attribute('content')) || (page ? '' : app.forum.attribute(P + 'default_template') || '') };
}

export async function saveAbout(user, page, content) {
  const res = await app.request({ method: page ? 'PATCH' : 'POST', url: url(user), body: { data: { type: 'custom-profile-pages', attributes: { content } } } });
  const saved = app.store.pushPayload(res);
  // Açık duran Hakkında sayfası yazıyı buradan alır
  window.dispatchEvent(new CustomEvent('framio:about', { detail: { user: user.id(), page: saved } }));
  return saved;
}

/** attrs: user, about ({ text, failed }), onretry */
export default class AboutEditor {
  /** Değişikliği geri alınabilir biçimde yazar */
  put(from, to, text, select) {
    const el = this.area;
    el.focus();
    el.setSelectionRange(from, to);
    if (!document.execCommand('insertText', false, text)) el.setRangeText(text, from, to, 'end');
    if (select) el.setSelectionRange(from + select[0], from + select[1]);
    this.about.text = el.value;
  }

  /** Seçili yazının iki yanına; ikinci basışta kaldırır */
  wrap(mark) {
    const { selectionStart: a, selectionEnd: b, value } = this.area;
    const n = mark.length;
    if (value.slice(a - n, a) === mark && value.slice(b, b + n) === mark && value[a - n - 1] !== '*') return this.put(a - n, b + n, value.slice(a, b), [0, b - a]);
    const text = value.slice(a, b) || 'yazı';
    this.put(a, b, mark + text + mark, [n, n + text.length]);
  }

  /** Seçili satırların başına; hepsinde varsa kaldırır */
  lines(mark) {
    const { selectionStart: a, selectionEnd: b, value } = this.area;
    const from = value.lastIndexOf('\n', a - 1) + 1;
    const end = value.indexOf('\n', b);
    const to = end < 0 ? value.length : end;
    const rows = value.slice(from, to).split('\n');
    const all = rows.every((r) => r.startsWith(mark));
    // Üstteki paragrafa yapışan başlık ve liste ayrı satır sayılmaz
    const gap = !all && from > 0 && value[from - 2] !== '\n' && !value.slice(value.lastIndexOf('\n', from - 2) + 1, from).startsWith(mark) ? '\n' : '';
    const text = gap + rows.map((r) => (all ? r.slice(mark.length) : mark + r)).join('\n');
    this.put(from, to, text, [text.length, text.length]);
  }

  link() {
    const { selectionStart: a, selectionEnd: b, value } = this.area;
    const text = value.slice(a, b) || 'yazı';
    this.put(a, b, `[${text}](https://)`, [text.length + 3, text.length + 11]);
  }

  photo({ src, alt }) {
    const { selectionEnd: at, value } = this.area;
    const text = `${at && value[at - 1] !== '\n' ? '\n\n' : ''}![${alt.replace(/[[\]]/g, '')}](${src})\n\n`;
    this.put(at, at, text);
    this.photos = null;
  }

  openPhotos(user) {
    if (this.photos) return void (this.photos = null);
    const mine = (this.photos = { list: [], busy: true });
    app
      .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/explore', params: { section: 'gallery', user: user.id() }, errorHandler: () => {} })
      .then((res) => {
        (res.data || []).forEach((p) => {
          new DOMParser().parseFromString(p.attributes.contentHtml || '', 'text/html').querySelectorAll('.framio-image-container img').forEach((img) => mine.list.push({ src: img.getAttribute('src').replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29')), alt: img.getAttribute('alt') || '' }));
        });
      })
      .catch(() => {})
      .then(() => { mine.busy = false; m.redraw(); });
  }

  view({ attrs: { user, about, onretry } }) {
    this.about = about;
    if (about.failed) return <div className="Sh-body"><p>Yazı alınamadı.</p><button type="button" className="Sh-link" onclick={onretry}>Yeniden dene</button></div>;
    if (about.text === undefined) return <div className="Sh-body"><p className="is-muted">Yazı geliyor</p></div>;
    const marks = (app.forum.attribute(P + 'content_format') || 'markdown') === 'markdown';
    const tool = (icon, name, onclick, on) => <button type="button" aria-label={name} title={name} aria-pressed={on === undefined ? undefined : String(on)} className={on ? 'is-on' : ''} onmousedown={(e) => e.preventDefault()} onclick={onclick}><i className={'fas fa-' + icon} aria-hidden="true"></i></button>;
    return (
      <div className="Sh-body Pf-aboutEdit">
        {marks ? (
          <div className="Pf-marks" role="toolbar" aria-label="Yazı biçimi">
            {tool('heading', 'Başlık', () => this.lines('## '))}
            {tool('bold', 'Kalın', () => this.wrap('**'))}
            {tool('italic', 'İtalik', () => this.wrap('*'))}
            {tool('list-ul', 'Liste', () => this.lines('- '))}
            {tool('link', 'Bağlantı', () => this.link())}
            {tool('image', 'Fotoğraflarınızdan ekle', () => this.openPhotos(user), !!this.photos)}
          </div>
        ) : null}
        {this.photos ? (
          <div className="Pf-pick">
            {this.photos.list.map((x) => <button type="button" title={x.alt} aria-label={`${x.alt || 'Fotoğraf'}: yazıya ekle`} onclick={() => this.photo(x)}><img src={x.src.replace(/w=\d+/, 'w=480')} alt="" loading="lazy" /></button>)}
            {!this.photos.list.length ? <p>{this.photos.busy ? 'Fotoğraflarınız geliyor' : 'Henüz fotoğraf paylaşılmamış.'}</p> : null}
          </div>
        ) : null}
        <textarea aria-label="Hakkında yazısı" placeholder="Kendinizi, fotoğrafçılığa nasıl başladığınızı, neler çektiğinizi anlatın" value={about.text}
          oncreate={(v) => { this.area = v.dom; v.dom.focus({ preventScroll: true }); v.dom.setSelectionRange(about.text.length, about.text.length); v.dom.scrollTop = 0; }}
          oninput={(e) => (about.text = e.target.value)}></textarea>
      </div>
    );
  }
}
