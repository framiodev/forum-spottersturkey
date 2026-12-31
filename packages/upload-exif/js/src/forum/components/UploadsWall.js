import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { sharedViewer } from '../utils/modernView';

const url = (img) => img.thumb_url || img.url || img.path;
const nameOf = (img) => img.title || String(img.filename || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_]+/g, ' ');
const escape = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Fotoğrafın başlığı ve açıklaması */
class PhotoNoteModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    this.name = this.attrs.image.title || '';
    this.text = this.attrs.image.description || '';
  }
  className() { return 'Modal--small PhotoNoteModal'; }
  title() { return 'Fotoğrafın açıklaması'; }
  content() {
    return (
      <div className="Modal-body">
        <div className="Form">
          <div className="Form-group"><label for="photo-note-title">Başlık</label><input id="photo-note-title" className="FormControl" value={this.name} placeholder={nameOf(this.attrs.image)} oninput={(e) => { this.name = e.target.value; }} /></div>
          <div className="Form-group"><label for="photo-note-text">Açıklama</label><textarea id="photo-note-text" className="FormControl" rows="5" value={this.text} oninput={(e) => { this.text = e.target.value; }}></textarea></div>
          <Button className="Button Button--primary" loading={this.loading} onclick={() => this.save()}>Kaydet</Button>
        </div>
      </div>
    );
  }
  save() {
    const image = this.attrs.image;
    this.loading = true;
    app.request({
      method: 'PATCH',
      url: app.forum.attribute('apiUrl') + '/framio-media/image/' + image.id,
      body: { title: this.name.trim(), description: this.text.trim() },
    }).then(() => {
      image.title = this.name.trim() || null;
      image.description = this.text.trim() || null;
      this.hide();
    }).catch(() => {}).finally(() => this.loaded());
  }
}

/**
 * Üyenin yüklediği bütün fotoğraflar (yeni tasarım): aylara göre, kırpılmadan, satır satır aynı yükseklikte.
 * Veriyi ve silme/kopyalama işlerini UserUploadsPage tutar (attrs.page).
 */
export default class UploadsWall extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.open = -1;
    this.onKey = (e) => {
      if (this.open < 0) return;
      if (e.key === 'Escape') this.open = -1;
      else if (e.key === 'ArrowLeft') this.step(-1);
      else if (e.key === 'ArrowRight') this.step(1);
      else return;
      m.redraw();
    };
    document.addEventListener('keydown', this.onKey);
  }

  onremove(vnode) {
    super.onremove(vnode);
    document.removeEventListener('keydown', this.onKey);
  }

  step(dir) {
    const page = this.attrs.page;
    const n = page.images.length;
    this.open = (this.open + dir + n) % n;
    // Sona yaklaşınca sıradaki fotoğraflar gelir
    if (page.hasMore && this.open > n - 4) page.loadMore();
  }

  groups() {
    const out = [];
    this.attrs.page.images.forEach((img, i) => {
      // Eski kayıtlarda tarih yok; yükleme yılı ve ayı dosyanın klasöründe yazar (…/2026/08/…)
      const dir = String(img.path || '').match(/\/(20\d{2})\/(\d{2})\//);
      const d = img.created_at ? new Date(String(img.created_at).replace(' ', 'T')) : dir ? new Date(Number(dir[1]), Number(dir[2]) - 1, 1) : new Date(NaN);
      const label = isNaN(d) ? 'Tarihi bilinmeyenler' : d.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] });
      out[out.length - 1].items.push([img, i]);
    });
    return out;
  }

  viewer() {
    const page = this.attrs.page;
    const Viewer = sharedViewer();
    const img = page.images[this.open];
    if (!img || !Viewer) return null;
    const user = page.user;
    const raw = img.exif && !Array.isArray(img.exif) ? img.exif : {};
    const e = page.getExifDisplay(raw);
    const known = (v) => (v && v !== '-' && v !== 'Bilinmiyor' ? v : null);
    const n = page.images.length;
    return m(Viewer, {
      title: nameOf(img),
      author: { name: user.displayName(), avatar: user.avatarUrl(), href: app.route.user(user) },
      topic: null,
      html: img.description ? '<p>' + escape(img.description) + '</p>' : '',
      exif: { camera: known(e.camera), lens: known(e.lens), exposure: known(e.exposure), aperture: known(e.aperture), iso: known(e.iso), focal: known(e.focal), date: raw.DateTimeOriginal || raw.date, lat: e.lat || img.latitude, lon: e.lon || img.longitude },
      photos: [{ id: img.id, src: url(img), thumb: url(img), large: img.url || img.path, original: img.original_url || img.url || img.path }],
      index: 0,
      onphoto: () => {},
      onstep: n > 1 ? (dir) => this.step(dir) : null,
      onclose: () => { this.open = -1; },
      shareUrl: window.location.href,
    });
  }

  view() {
    const page = this.attrs.page;
    if (page.initialLoading) return <LoadingIndicator />;
    if (!page.images.length) return <p className="UploadsWall-empty">Bu üye henüz fotoğraf yüklemedi.</p>;
    const me = app.session.user;
    const mine = me && (me.id() === page.user.id() || me.isAdmin());
    return (
      <div className="UploadsWall">
        {this.groups().map((g) => (
          <section key={g.label}>
            <h3>{g.label}</h3>
            <div className="UploadsWall-rows">
              {g.items.map(([img, i]) => (
                <div className="UploadsWall-item" key={img.id} style={{ '--r': img.width && img.height ? img.width / img.height : 1.5 }}>
                  <button type="button" className="UploadsWall-photo" aria-label={nameOf(img)} onclick={() => { this.open = i; }}>
                    <img src={url(img)} alt={nameOf(img)} loading="lazy" onload={(e) => {
                      e.redraw = false;
                      const el = e.target;
                      if (!img.width && el.naturalWidth) el.closest('.UploadsWall-item').style.setProperty('--r', el.naturalWidth / el.naturalHeight);
                    }} />
                  </button>
                  <span className="UploadsWall-tools">
                    <button type="button" title="Kodu kopyala" aria-label="Kodu kopyala" onclick={(e) => page.copyBBCode(img, e)}><i className="fas fa-copy"></i></button>
                    {mine ? <button type="button" title="Açıklamayı düzenle" aria-label="Açıklamayı düzenle" onclick={() => app.modal.show(PhotoNoteModal, { image: img })}><i className="fas fa-pen"></i></button> : null}
                    {mine ? <button type="button" title="Kalıcı olarak sil" aria-label="Kalıcı olarak sil" onclick={(e) => page.deleteImage(img, e)}><i className="fas fa-trash-alt"></i></button> : null}
                  </span>
                </div>
              ))}
            </div>
          </section>
        ))}
        {page.hasMore ? <button type="button" className="Home-more" disabled={page.moreLoading} onclick={() => page.loadMore()}>{page.moreLoading ? 'Yükleniyor' : 'Daha fazla fotoğraf'}</button> : null}
        {this.open >= 0 ? this.viewer() : null}
      </div>
    );
  }
}
