import app from 'flarum/forum/app';
import Modal from 'flarum/common/components/Modal';
import Avatar from 'flarum/common/components/Avatar';

import humanTime from 'flarum/common/utils/humanTime';
import { Choice, kit, say, splitPost } from './util';

/** flarum-suspend süresizi bu tarihle saklar (suspensionHelper) */
const FOREVER = '2038-01-01';
const until = (user) => { const d = user.suspendedUntil && user.suspendedUntil(); return d && d > new Date() ? d : null; };

export const canWarn = () => !!(app.session.user && app.session.user.canManageWarnings && app.session.user.canManageWarnings());
export const canSuspend = (user) => !!(user && user.canSuspend && user.canSuspend());
/** attrs: user, post, tab ('warn' | 'suspend'), callback(warning) */
export const openAct = (attrs, stacked) => app.modal.show(ActModal, attrs, !!stacked);

const field = (label, children, note) => <label className="Md-field"><span>{label}{note ? <small>{note}</small> : null}</span>{children}</label>;
const grow = (e) => { e.style.height = 'auto'; e.style.height = e.scrollHeight + 'px'; };

/** Uyar ve Uzaklaştır tek pencerede (yeni tasarım) */
export default class ActModal extends Modal {
  static get isDismissibleViaBackdropClick() { return false; }

  oninit(vnode) {
    super.oninit(vnode);
    const u = this.attrs.user;
    const end = until(u);
    this.tab = this.attrs.tab === 'suspend' || !canWarn() ? 'suspend' : 'warn';
    this.points = 1;
    this.text = '';
    this.note = '';
    this.state = !end ? '' : end.getFullYear() >= 2038 ? 'forever' : 'days';
    this.days = this.state === 'days' ? Math.max(1, Math.ceil((end - new Date()) / 86400000)) : 7;
    this.reason = u.attribute('suspendReason') || '';
    this.message = u.attribute('suspendMessage') || '';
    if (!end && this.tab === 'suspend') this.state = 'days';
  }

  onready() { const t = this.element.querySelector('textarea, input'); if (t) t.focus({ preventScroll: true }); }

  className() { return 'Md-act Modal--medium'; }
  title() { return ''; }

  /** Uyarı kaydı: moderator-warnings WarningModal ile aynı istek */
  warn() {
    if (!this.text.trim()) return say('error', 'Üyenin göreceği yazıyı doldurun.');
    const { user, post, callback } = this.attrs;
    const data = { userId: user.id(), strikes: this.points, publicComment: this.text, privateComment: this.note };
    if (post) data.relationships = { post };
    this.send(app.store.createRecord('warnings').save(data).then((warning) => {
      const n = user.visibleWarningCount && user.visibleWarningCount();
      if (typeof n === 'number') user.pushAttributes({ visibleWarningCount: n + 1 });
      if (post && Array.isArray(post.warnings && post.warnings())) post.pushData({ relationships: { warnings: [...post.warnings().filter(Boolean), warning] } });
      if (callback) callback(warning);
      return 'Uyarı gönderildi.';
    }));
  }

  suspend() {
    const u = this.attrs.user;
    const days = Math.round(Number(this.days));
    if (this.state === 'days' && !(days > 0)) return say('error', 'Gün sayısını yazın.');
    const end = this.state === 'forever' ? new Date(FOREVER) : this.state === 'days' ? new Date(Date.now() + days * 86400000) : null;
    this.send(u.save({ suspendedUntil: end, suspendReason: this.reason || null, suspendMessage: this.message || null }).then(() => (end ? `${u.displayName()} uzaklaştırıldı.` : `${u.displayName()} yeniden katılabilir.`)));
  }

  send(promise) {
    this.saving = true;
    promise.then((text) => { say('success', text); this.hide(); }).catch(() => {}).then(() => { this.saving = false; m.redraw(); });
  }

  content() {
    const { user, post } = this.attrs;
    const end = until(user);
    const n = user.visibleWarningCount && user.visibleWarningCount();
    const tabs = [canWarn() ? ['warn', 'Uyar'] : null, canSuspend(user) ? ['suspend', 'Uzaklaştır'] : null].filter(Boolean);
    const quote = post ? splitPost(post) : null;
    const area = (key, placeholder, required) => <textarea rows="1" placeholder={placeholder} required={required} value={this[key]} oncreate={(v) => grow(v.dom)} oninput={(e) => { this[key] = e.target.value; grow(e.target); }}></textarea>;
    return (
      <div className="Md-actBody">
        <header><nav>{tabs.map(([key, name]) => <button type="button" className={this.tab === key ? 'is-on' : ''} aria-pressed={String(this.tab === key)} onclick={() => { this.tab = key; if (key === 'suspend' && !this.state && !end) this.state = 'days'; }}>{name}</button>)}</nav></header>
        <div className="Md-who"><Avatar user={user} /><div><b>{user.displayName()}</b><small>{[typeof n === 'number' ? (n ? `Daha önce ${n} uyarı aldı` : 'Daha önce uyarı almadı') : null, end ? (end.getFullYear() >= 2038 ? 'süresiz uzaklaştırılmış' : `${kit().people.monthYear(end)} tarihine kadar uzaklaştırılmış`) : null].filter(Boolean).join(', ')}</small></div></div>
        {quote ? <div className="Md-field"><span>İlgili mesaj</span><p>{quote.text ? `“${quote.text.length > 160 ? quote.text.slice(0, 160).trim() + '…' : quote.text}”` : `${quote.photos.length} fotoğraf`}</p><small>{post.discussion() ? post.discussion().title() + ', ' : ''}{humanTime(post.createdAt())}</small></div> : null}
        {this.tab === 'warn' ? [
          <div className="Md-field"><span>Uyarı puanı</span><div className="Md-points" role="radiogroup" aria-label="Uyarı puanı">{[0, 1, 2, 3, 4, 5].map((x) => <button type="button" role="radio" aria-checked={String(this.points === x)} className={this.points === x ? 'is-on' : ''} onclick={() => (this.points = x)}>{x}</button>)}</div></div>,
          field('Üyenin ve yetkililerin göreceği yazı', area('text', 'Neyi, neden uyardığınızı yazın')),
          field('Yalnız yetkililerin göreceği not', area('note', 'İsteğe bağlı')),
          <button type="button" className="Md-go" disabled={this.saving} onclick={() => this.warn()}>{this.saving ? 'Gönderiliyor' : 'Uyarıyı gönder'}</button>,
        ] : [
          <div className="Md-field"><span>Süre</span><Choice name="Süre" value={this.state} onchange={(k) => (this.state = k)} options={[end ? ['', 'Uzaklaştırmayı kaldır'] : null, ['days', <>Belirli süre {this.state === 'days' ? <span className="Md-days" onclick={(e) => e.stopPropagation()}><input type="number" min="1" max="3650" aria-label="Gün" value={this.days} onkeydown={(e) => e.stopPropagation()} oninput={(e) => (this.days = e.target.value)} /> gün</span> : null}</>], ['forever', 'Süresiz']].filter(Boolean)} /></div>,
          this.state ? field('Üyenin göreceği yazı', area('message', 'İsteğe bağlı')) : null,
          this.state ? field('Yalnız yetkililerin göreceği neden', area('reason', 'İsteğe bağlı')) : null,
          <button type="button" className="Md-go" disabled={this.saving} onclick={() => this.suspend()}>{this.saving ? 'Kaydediliyor' : !this.state ? 'Uzaklaştırmayı kaldır' : end ? 'Değişikliği kaydet' : 'Üyeyi uzaklaştır'}</button>,
        ]}
      </div>
    );
  }
}
