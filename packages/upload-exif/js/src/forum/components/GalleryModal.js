import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import app from 'flarum/forum/app';
import { isModernView } from '../utils/modernView';

export default class GalleryModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    this.loading = true;
    this.images = [];
    this.editor = this.attrs.editor;
    this.picked = [];
    this.query = '';
    this.more = false;
    if (isModernView()) this.loadPage(true);
    else this.loadImages();
  }

  className() { return 'GalleryModal Modal--large' + (isModernView() ? ' PhotoPick' : ''); }
  title() { return isModernView() ? 'Fotoğraflarım' : 'Medyalarım (Galeri)'; }

  loadImages() {
    this.loading = true;
    app.request({
      method: 'GET',
      url: app.forum.attribute('apiUrl') + '/framio-media/images'
    }).then(response => {
      this.images = (response || []).sort((a, b) => b.id - a.id);
      this.loading = false;
      m.redraw();
    }).catch(() => {
      this.loading = false;
      m.redraw();
    });
  }

  deleteImage(img, e) {
    e.preventDefault(); 
    e.stopPropagation(); 
    
    if (!confirm('Bu görseli kalıcı olarak silmek istiyor musunuz?')) return;
    
    app.request({
      method: 'DELETE',
      url: app.forum.attribute('apiUrl') + '/framio-media/image/' + img.id
    }).then(() => {
      this.images = this.images.filter(i => i.id !== img.id);
      this.picked = this.picked.filter(i => i.id !== img.id);
      m.redraw();
    });
  }

  copyLink(img, e) {
    e.preventDefault(); 
    e.stopPropagation();
    const bbcode = `[framio-image id=${img.id} url="${img.thumb_path || img.path}" alt="${img.filename}"]`;
    
    navigator.clipboard.writeText(bbcode).then(() => {
        app.alerts.show({ type: 'success' }, 'BBCode kopyalandı!');
    });
  }

  bbcode(img) {
    let altText = img.filename.split('.').slice(0, -1).join('.');
    altText = altText.replace(/[-_]/g, ' ');

    return `[framio-image id=${img.id} url="${img.thumb_path || img.path}" alt="${altText}"]`;
  }

  insertImage(img) {
    this.insertImages([img]);
  }

  insertImages(list) {
    // Düğmeye verilen nesne yazı alanının bileşeni olabilir; asıl editör yazma penceresindedir
    const editor = [this.editor, app.composer && app.composer.editor].find((x) => x && typeof x.insertAtCursor === 'function');
    if (editor && list.length) {
        editor.insertAtCursor(list.map((img) => this.bbcode(img)).join('\n') + '\n');
        app.modal.close();
    }
  }

  /* ── Yeni tasarım: tam ekran, birden çok fotoğraf sırasıyla seçilir ── */

  /** Sayfa sayfa gelir; arama sunucuda yapılır */
  loadPage(reset) {
    if (this.fetching && !reset) return;
    const turn = (this.turn = (this.turn || 0) + 1);
    this.fetching = true;
    if (reset) this.loading = true;
    app.request({
      method: 'GET',
      url: app.forum.attribute('apiUrl') + '/framio-media/images',
      params: { page: { limit: 60, offset: reset ? 0 : this.images.length }, ...(this.query.trim() ? { filter: { q: this.query.trim() } } : {}) },
    }).then((list) => {
      if (turn !== this.turn) return;
      list = list || [];
      this.images = reset ? list : this.images.concat(list.filter((x) => !this.images.some((y) => y.id === x.id)));
      this.more = list.length === 60;
    }).catch(() => {}).finally(() => {
      if (turn !== this.turn) return;
      this.fetching = false;
      this.loading = false;
      m.redraw();
    });
  }

  search(value) {
    this.query = value;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.loadPage(true), 300);
  }

  toggle(img) {
    const i = this.picked.findIndex((x) => x.id === img.id);
    if (i < 0) this.picked.push(img);
    else this.picked.splice(i, 1);
  }

  modernContent() {
    const list = this.images;
    const n = this.picked.length;
    return (
      <div className="Modal-body" onscroll={(e) => {
        const el = e.target;
        e.redraw = false;
        if (this.more && el.scrollTop + el.clientHeight > el.scrollHeight - 900) this.loadPage();
      }}>
        <label className="PhotoPick-search"><i className="fas fa-search"></i><input type="text" value={this.query} placeholder="Plakaya ya da dosya adına göre ara" oninput={(e) => this.search(e.target.value)} /></label>
        {this.loading ? <LoadingIndicator /> : list.length ? (
          <div className="PhotoPick-grid">
            {list.map((img) => {
              const at = this.picked.findIndex((x) => x.id === img.id);
              return (
                <div key={img.id} className={'PhotoPick-item' + (at >= 0 ? ' is-on' : '')}>
                  <button type="button" className="PhotoPick-photo" aria-pressed={String(at >= 0)} aria-label={img.filename} onclick={() => this.toggle(img)}>
                    <img src={img.thumb_path || img.path} alt="" loading="lazy" />
                    <b>{at >= 0 ? at + 1 : null}</b>
                  </button>
                  <span className="PhotoPick-tools">
                    <button type="button" title="Kodu kopyala" aria-label="Kodu kopyala" onclick={(e) => this.copyLink(img, e)}><i className="fas fa-copy"></i></button>
                    <button type="button" title="Kalıcı olarak sil" aria-label="Kalıcı olarak sil" onclick={(e) => this.deleteImage(img, e)}><i className="fas fa-trash-alt"></i></button>
                  </span>
                </div>
              );
            })}
          </div>
        ) : <p className="PhotoPick-empty">{this.query ? 'Bu aramaya uyan fotoğrafınız yok.' : 'Henüz fotoğraf yüklemediniz.'}</p>}
        {n ? (
          <div className="PhotoPick-bar">
            {this.picked.slice(-4).map((img) => <img src={img.thumb_path || img.path} alt="" />)}
            <span>{n} fotoğraf seçildi</span>
            <button type="button" onclick={() => { this.picked = []; }}>Temizle</button>
            <Button className="Button Button--primary" onclick={() => this.insertImages(this.picked)}>Mesaja ekle</Button>
          </div>
        ) : null}
      </div>
    );
  }

  content() {
    if (isModernView()) return this.modernContent();
    return (
      <div className="Modal-body">
        {this.loading ? (
          <LoadingIndicator />
        ) : (
          <div className="Gallery-Grid" style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
            gap: '12px',
            maxHeight: '60vh',
            overflowY: 'auto',
            padding: '5px'
          }}>
            {this.images.length === 0 ? (
              <p style={{ gridColumn: '1 / -1', textAlign: 'center', color: '#888', padding: '30px 0' }}>
                Henüz yüklenmiş bir görseliniz bulunmuyor.
              </p>
            ) : (
              this.images.map(img => (
                <div 
                  className="Gallery-Item" 
                  key={img.id}
                  style={{
                    position: 'relative',
                    aspectRatio: '16/10',
                    borderRadius: '6px',
                    overflow: 'hidden',
                    border: '1px solid #ddd',
                    cursor: 'pointer',
                    background: '#000'
                  }}
                  onclick={() => this.insertImage(img)}
                >
                  <img 
                    src={img.thumb_path || img.path} 
                    alt={img.filename} 
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    loading="lazy"
                  />
                  
                  <div className="Gallery-Item-Actions" style={{
                    position: 'absolute',
                    top: '5px',
                    right: '5px',
                    display: 'flex',
                    gap: '4px',
                    zIndex: 5
                  }}>
                    <button 
                      type="button" 
                      className="Button Button--icon" 
                      style={{ padding: '4px 6px', background: 'rgba(0,0,0,0.6)', color: '#fff', border: 'none', borderRadius: '4px' }}
                      onclick={(e) => this.copyLink(img, e)}
                      title="BBCode Kopyala"
                    >
                      <i className="fas fa-copy" style={{ fontSize: '11px' }}></i>
                    </button>
                    <button 
                      type="button" 
                      className="Button Button--icon" 
                      style={{ padding: '4px 6px', background: 'rgba(231, 76, 60, 0.8)', color: '#fff', border: 'none', borderRadius: '4px' }}
                      onclick={(e) => this.deleteImage(img, e)}
                      title="Görseli Sil"
                    >
                      <i className="fas fa-trash" style={{ fontSize: '11px' }}></i>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    );
  }
}
