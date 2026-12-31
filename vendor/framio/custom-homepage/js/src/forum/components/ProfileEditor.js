import app from 'flarum/forum/app';
import Modal from 'flarum/common/components/Modal';
import Avatar from 'flarum/common/components/Avatar';
import AvatarEditor from 'flarum/forum/components/AvatarEditor';
import AboutEditor, { canEditAbout, readAbout, saveAbout } from './AboutEditor';
import { GearEditor, canEditGear, copyGear, gearCount, packGear } from './Gear';
import { isShowcase } from '../utils/newDesign';
import { linkInfo, roles, say } from '../utils/people';

const can = (user, method) => !!(user[method] && user[method]());
export const canEditProfile = (user) =>
  !!(user.attribute('canEditBio') || can(user, 'canSetProfileCover') || can(user, 'canEditSocialProfile') || can(user, 'canEditSignature') || (app.session.user && app.session.user.id() === user.id()));

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const fromReg = (name) => { try { const x = window.flarum.reg.get('framio-profiles', name); return x && (x.default || x); } catch (e) { return null; } };

/**
 * "Profilini düzenle": kapak, profil fotoğrafı, kısa yazı, bağlantılar, konum ve imza tek pencerede. attrs: user
 * Fotoğraflar seçilir seçilmez yüklenir; geri kalanı "Kaydet" ile bir kerede gider.
 */
export default class ProfileEditor extends Modal {
  static get isDismissibleViaEscKey() { return false; }
  static get isDismissibleViaBackdropClick() { return false; }

  oninit(vnode) {
    super.oninit(vnode);
    const u = (this.user = this.attrs.user);
    this.links = u.socialButtons ? (u.socialButtons() || []).map((l) => ({ ...l })) : [];
    this.bio = u.attribute('bio') || '';
    this.place = u.attribute('location') || '';
    this.gear = copyGear(u);
    this.sign = (u.signature && u.signature()) || '';
    this.readCover();
    const band = document.querySelector('.Welcome.is-profile');
    this.ratio = band ? band.clientWidth / band.clientHeight : window.innerWidth / 400;
    this.start = this.changes(true);
    this.section = this.attrs.section || '';
    if (this.section === 'about') this.openAbout();
  }

  className() { return 'ShareDesk is-profile-edit'; }

  readCover() {
    const n = (k, or) => Number(this.user.attribute(k) ?? or);
    this.x = n('cover_focal_x', 50);
    this.y = n('cover_focal_y', 50);
    this.zoom = Math.max(1, n('cover_zoom', 1));
    this.size = null;
    this.before = [this.x, this.y, this.zoom].join();
  }

  /** Kaydedilecekler; all: bütün alanların şu anki hâli */
  changes(all) {
    const u = this.user;
    const now = {
      bio: u.attribute('canEditBio') ? this.bio.trim() : undefined,
      location: u.attribute('location') !== undefined ? this.place.trim() : undefined,
      gear: canEditGear(u) ? JSON.stringify(packGear(this.gear)) : undefined,
      signature: can(u, 'canEditSignature') ? this.sign : undefined,
      socialButtons: can(u, 'canEditSocialProfile') ? JSON.stringify(this.links.filter((l) => l.url.trim()).map((l) => { const url = /^https?:\/\//i.test(l.url.trim()) ? l.url.trim() : 'https://' + l.url.trim(); const i = linkInfo(url); return { title: l.title || i.title, url, icon: l.icon || i.icon }; })) : undefined,
    };
    if (all) return now;
    const out = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== undefined && v !== this.start[k]));
    if (u.cover && u.cover() && [this.x, this.y, this.zoom].join() !== this.before) Object.assign(out, { cover_focal_x: Math.round(this.x), cover_focal_y: Math.round(this.y), cover_zoom: this.zoom });
    return out;
  }

  async save() {
    const bad = this.links.find((l) => l.url.trim() && !linkInfo(l.url.trim()).ok);
    if (bad) return say('error', `“${bad.url}” geçerli bir bağlantı değil.`);
    const data = this.changes();
    const about = this.aboutChanged();
    if (!Object.keys(data).length && !about) return app.modal.close();
    if (data.gear) data.gear = JSON.parse(data.gear);
    this.saving = true;
    try {
      if (Object.keys(data).length) {
        await this.user.save(data);
        this.start = this.changes(true);
        this.before = [this.x, this.y, this.zoom].join();
      }
      if (about) {
        const text = this.about.text;
        this.about.page = await saveAbout(this.user, this.about.page, text);
        this.about.before = text;
      }
      say('success', 'Profiliniz kaydedildi.');
      app.modal.close();
    } catch (e) {
      // Uyarıyı istek gösterir; pencere açık kalır, yazılanlar durur
    }
    this.saving = false;
    m.redraw();
  }

  close() {
    if ((Object.keys(this.changes()).length || this.aboutChanged()) && !window.confirm('Kaydetmediğiniz değişiklikler silinsin mi?')) return;
    app.modal.close();
  }

  /* ── Fotoğraflar ── */

  pick(done) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => input.files[0] && done(input.files[0]);
    input.click();
  }

  coverRequest(options, message) {
    this.busy = true;
    m.redraw();
    app
      .request({ url: `${app.forum.attribute('apiUrl')}/users/${this.user.id()}/cover`, ...options })
      .then((res) => { app.store.pushPayload(res); this.readCover(); say('success', message); })
      .catch(() => {})
      .then(() => { this.busy = false; m.redraw(); });
  }

  uploadCover(file) {
    const body = new FormData();
    body.append('cover', file);
    this.coverRequest({ method: 'POST', body, serialize: (raw) => raw }, 'Kapağınız değişti.');
  }

  /** Kırpma penceresi (profile-image-crop) bu pencerenin üstünde açılır; yoksa çekirdeğin yüklemesi */
  uploadAvatar(file) {
    const Editor = fromReg('profile-image-crop/forum/components/ProfileImageCropAvatarEditor') || AvatarEditor;
    const editor = Object.assign(new Editor(), { attrs: { user: this.user }, loading: false });
    const show = app.modal.show;
    app.modal.show = function (component, attrs) { return show.call(app.modal, component, attrs, true); };
    try { editor.upload(file); } finally { app.modal.show = show; }
  }

  removeAvatar() {
    app
      .request({ method: 'DELETE', url: `${app.forum.attribute('apiUrl')}/users/${this.user.id()}/avatar` })
      .then((res) => { app.store.pushPayload(res); delete this.user.avatarColor; m.redraw(); })
      .catch(() => {});
  }

  /* ── Hakkında yazısı: ayrı kayıttır, bölüm ilk açılınca okunur ── */

  openAbout() {
    this.section = 'about';
    if (this.about && !this.about.failed) return;
    const about = (this.about = {});
    readAbout(this.user)
      .then(({ page, text }) => Object.assign(about, { page, text, before: page ? text : '' }))
      .catch(() => { about.failed = true; })
      .then(() => m.redraw());
  }

  aboutChanged() {
    return !!this.about && this.about.text !== undefined && this.about.text.trim() !== this.about.before.trim();
  }

  /* ── Kapağın görünen kısmı ── */

  /** Görünen kısmın kapağa oranı (0-1). Profildeki "cover + zoom" ile aynı hesap. */
  window() {
    const r = this.size;
    const w = (r >= this.ratio ? this.ratio / r : 1) / this.zoom;
    const h = (r >= this.ratio ? 1 : r / this.ratio) / this.zoom;
    return { w, h };
  }

  drag(e) {
    if (e.button || !this.size) return;
    e.preventDefault();
    const el = e.currentTarget;
    const box = el.getBoundingClientRect();
    const { w, h } = this.window();
    const at = { x: e.clientX, y: e.clientY, left: this.x, top: this.y };
    el.setPointerCapture(e.pointerId);
    // Fotoğraf imleçle birlikte gelir: sağa çekince solu görünür
    const move = (ev) => {
      if (w < 0.999) this.x = clamp(at.left - ((ev.clientX - at.x) / (box.width * (1 / w - 1))) * 100, 0, 100);
      if (h < 0.999) this.y = clamp(at.top - ((ev.clientY - at.y) / (box.height * (1 / h - 1))) * 100, 0, 100);
      m.redraw();
    };
    const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  nudge(e) {
    const step = { ArrowLeft: [2, 0], ArrowRight: [-2, 0], ArrowUp: [0, 2], ArrowDown: [0, -2] }[e.key];
    if (!step) return;
    e.preventDefault();
    this.x = clamp(this.x + step[0], 0, 100);
    this.y = clamp(this.y + step[1], 0, 100);
  }

  stage() {
    const u = this.user;
    const url = u.cover && u.cover();
    if (this.busy) return <p className="Pf-stageNote">Kapak yükleniyor</p>;
    if (!url) return <div className="Pf-stageNote"><p>Kapağınız yok. Profiliniz kendi fotoğraflarınızla açılıyor.</p>{can(u, 'canSetProfileCover') ? <button type="button" className="Sh-link" onclick={() => this.pick((f) => this.uploadCover(f))}>Kapak seç</button> : null}</div>;
    const at = `${this.x}% ${this.y}%`;
    return (
      <div className="Pf-cover" style={{ '--r': this.ratio }} tabindex="0" role="slider" aria-label="Kapağın yeri; ok tuşlarıyla da kaydırılır" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(this.y)} onpointerdown={(e) => this.drag(e)} onkeydown={(e) => this.nudge(e)}>
        {[<img key={url} src={url} alt="" onload={(e) => { this.size = e.target.naturalWidth / e.target.naturalHeight; }} />]}
        <div style={{ backgroundImage: `url("${url}")`, backgroundPosition: at, transformOrigin: at, transform: `scale(${this.zoom})` }}></div>
        <span><Avatar user={u} /><span><b>{u.displayName()}</b>{roles(u, true)}{this.bio.trim() ? <span>{this.bio.trim()}</span> : null}</span></span>
      </div>
    );
  }

  tools() {
    const u = this.user;
    const cover = can(u, 'canSetProfileCover');
    const has = u.cover && u.cover();
    const tool = (icon, text, onclick) => <button type="button" disabled={this.busy} onclick={onclick}><i className={'fas fa-' + icon} aria-hidden="true"></i>{text}</button>;
    return (
      <div className="Sh-tools">
        {cover ? tool('image', has ? 'Kapağı değiştir' : 'Kapak seç', () => this.pick((f) => this.uploadCover(f))) : null}
        {cover && has ? tool('trash-can', 'Kapağı kaldır', () => { if (window.confirm('Kapağınız kaldırılsın mı?')) this.coverRequest({ method: 'DELETE' }, 'Kapağınız kaldırıldı.'); }) : null}
        {tool('user', 'Profil fotoğrafını değiştir', () => this.pick((f) => this.uploadAvatar(f)))}
        {u.avatarUrl() ? tool('user-slash', 'Fotoğrafı kaldır', () => { if (window.confirm('Profil fotoğrafınız kaldırılsın mı?')) this.removeAvatar(); }) : null}
        {has && cover ? (
          <label className="Pf-zoom Sh-right"><i className="fas fa-magnifying-glass" aria-hidden="true"></i><input type="range" min="1" max="3" step="0.05" aria-label="Kapağı yakınlaştır" value={this.zoom} oninput={(e) => (this.zoom = Number(e.target.value))} /></label>
        ) : null}
      </div>
    );
  }

  fields() {
    const u = this.user;
    const max = app.forum.attribute('fof-user-bio.maxLength') || 200;
    return (
      <div className="Sh-body Pf-fields">
        {u.attribute('canEditBio') ? (
          <label className="Pf-field"><span>Kısa yazı <small>{this.bio.length > max * 0.7 ? `${this.bio.length} / ${max}` : ''}</small></span>
            <textarea rows="2" maxlength={max} placeholder="Kendinizi bir iki cümleyle anlatın" value={this.bio} oncreate={(v) => (v.dom.style.height = v.dom.scrollHeight + 'px')}
              oninput={(e) => { this.bio = e.target.value; e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; }}></textarea>
          </label>
        ) : null}
        {can(u, 'canEditSocialProfile') ? (
          <div className="Pf-field"><span>Bağlantılar</span>
            {this.links.map((l, i) => (
              <div className="Pf-link">
                <i className={linkInfo(l.url).icon} aria-hidden="true"></i>
                <input type="url" placeholder="instagram.com/kullanici" aria-label={`${i + 1}. bağlantı`} value={l.url.replace(/^https?:\/\/(www\.)?/i, '')} oncreate={(v) => { if (this.fresh === l) { this.fresh = null; v.dom.focus(); } }}
                  oninput={(e) => { l.url = e.target.value; l.title = ''; l.icon = ''; }} />
                <button type="button" aria-label="Bağlantıyı sil" title="Sil" onclick={() => this.links.splice(i, 1)}><i className="fas fa-xmark" aria-hidden="true"></i></button>
              </div>
            ))}
            <button type="button" className="Sh-link" onclick={() => { this.links.push((this.fresh = { url: '', title: '', icon: '' })); }}>Bağlantı ekle</button>
          </div>
        ) : null}
        {u.attribute('location') !== undefined ? <label className="Sh-row"><span>Konumunuz</span><input type="text" placeholder="Şehir" value={this.place} oninput={(e) => (this.place = e.target.value)} /></label> : null}
        {canEditGear(u) ? <div className="Sh-row"><span>Ekipmanınız{gearCount(this.gear) ? ` (${gearCount(this.gear)})` : ''}</span><button type="button" className="Sh-link" onclick={() => (this.section = 'gear')}>{gearCount(this.gear) ? 'Düzenle' : 'Ekle'}</button></div> : null}
        {canEditAbout(u) ? <div className="Sh-row"><span>Hakkında yazısı</span><button type="button" className="Sh-link" onclick={() => this.openAbout()}>Düzenle</button></div> : null}
        {can(u, 'canEditSignature') ? (
          this.sign || this.signing ? (
            <label className="Pf-field"><span>Mesajlarınızın altındaki imza</span><textarea rows="2" value={this.sign} oncreate={(v) => { v.dom.style.height = v.dom.scrollHeight + 'px'; if (this.signing) v.dom.focus(); }} oninput={(e) => (this.sign = e.target.value)}></textarea></label>
          ) : <div className="Sh-row"><span>Mesajlarınızın altındaki imza</span><button type="button" className="Sh-link" onclick={() => (this.signing = true)}>Ekle</button></div>
        ) : null}
      </div>
    );
  }

  view() {
    const own = app.session.user === this.user;
    return (
      <div className={'Modal modal-dialog fade ' + this.className()}>
        <div className="Sh-window Sh-focus" tabindex="-1" oncreate={(v) => setTimeout(() => v.dom.isConnected && v.dom.focus({ preventScroll: true }), 60)}>
          <div className="Sh-left Pf-left">
            <div className="Sh-stage">{this.user.cover && this.user.cover() ? <p className="Sh-hint">Profiliniz böyle görünecek. Kapağı sürükleyip yerini ayarlayın.</p> : null}{this.stage()}</div>
            {this.tools()}
          </div>
          <div className="Sh-panel">
            <div className="Sh-head">{this.section ? <button type="button" className="Pf-back" aria-label="Profile dön" onclick={() => (this.section = '')}><i className="fas fa-chevron-left" aria-hidden="true"></i></button> : null}<h2 className="is-on">{this.section === 'gear' ? 'Ekipman' : this.section === 'about' ? 'Hakkında' : own ? 'Profili düzenle' : this.user.displayName()}</h2><button type="button" className="Sh-x" aria-label="Kapat" onclick={() => this.close()}><i className="fas fa-xmark" aria-hidden="true"></i></button></div>
            {this.section === 'gear' ? <GearEditor user={this.user} gear={this.gear} /> : this.section === 'about' ? <AboutEditor user={this.user} about={this.about} onretry={() => this.openAbout()} /> : this.fields()}
            <button type="button" className="Sh-go" disabled={this.saving} onclick={() => this.save()}>{this.saving ? 'Kaydediliyor' : 'Kaydet'}</button>
          </div>
        </div>
      </div>
    );
  }
}

/** section: 'gear' ya da 'about' doğrudan açılır */
export const editProfile = (user, section) => (isShowcase() ? (app.modal.show(ProfileEditor, { user, section }), true) : false);
