import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import app from 'flarum/forum/app';

export default class EditWatermarkModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    this.post = this.attrs.post;
    this.imageIds = this.attrs.imageIds || [];
    this.selectedImageId = this.imageIds[0] || null;
    this.images = {};
    this.templates = [];
    this.userWatermarks = [];
    this.loading = true;
    this.saving = false;

    this.mode = 'target_site'; // 'target_site' | 'none' | 'custom'
    this.selectedWmId = '';
    this.customWatermark = null;

    this.loadData();
  }

  className() {
    return 'EditWatermarkModal Modal--medium';
  }

  title() {
    return 'İmza Düzenle';
  }

  loadData() {
    const apiUrl = app.forum.attribute('apiUrl');
    const wmPromise = app.request({ method: 'GET', url: apiUrl + '/framio-media/watermarks' }).catch(() => ({}));
    const imgPromises = this.imageIds.map((id) =>
      app.request({ method: 'GET', url: apiUrl + '/framio-media/image/' + id }).catch(() => null)
    );

    Promise.all([wmPromise, ...imgPromises]).then(([wmRes, ...imgResults]) => {
      this.templates = (wmRes && wmRes.templates) || [];
      this.userWatermarks = (wmRes && wmRes.user_watermarks) || [];

      imgResults.forEach((res, idx) => {
        if (res) {
          this.images[String(this.imageIds[idx])] = res;
        }
      });

      if (this.templates.length > 0) {
        this.selectedWmId = this.templates[0].id || this.templates[0].file || '';
      } else if (this.userWatermarks.length > 0) {
        this.selectedWmId = this.userWatermarks[0].id || '';
      }

      this.loading = false;
      m.redraw();
    });
  }

  handleCustomFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      this.customWatermark = reader.result;
      this.mode = 'custom';
      m.redraw();
    };
    reader.readAsDataURL(file);
  }

  content() {
    if (this.loading) {
      return (
        <div className="Modal-body">
          <LoadingIndicator />
        </div>
      );
    }

    const currentImg = this.images[String(this.selectedImageId)] || null;
    const allWatermarks = [
      ...this.templates.map((t) => ({ id: t.id || t.file, name: t.name || t.file, url: t.url || t.preview_url })),
      ...this.userWatermarks.map((u) => ({ id: u.id, name: u.name || u.id, url: u.url })),
    ];

    return (
      <div className="Modal-body">
        <p className="helpText" style={{ marginBottom: '12px' }}>
          Görselin imzası orijinal (imzasız) kopya üzerinden sıfırdan uygulanır ve eski imzalı kopyalar buluttan otomatik silinir.
        </p>

        {this.imageIds.length > 1 && (
          <div className="Form-group">
            <label style={{ fontWeight: 600, display: 'block', marginBottom: '6px' }}>Düzenlenecek Fotoğrafı Seçin</label>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {this.imageIds.map((id, idx) => {
                const img = this.images[String(id)];
                const active = String(this.selectedImageId) === String(id);
                return (
                  <button
                    type="button"
                    key={id}
                    onclick={() => { this.selectedImageId = id; }}
                    style={{
                      border: active ? '2px solid var(--primary-color)' : '1px solid var(--control-bg)',
                      borderRadius: '8px',
                      padding: '4px',
                      background: 'transparent',
                      cursor: 'pointer',
                    }}
                  >
                    {img && (img.thumb_path || img.path) ? (
                      <img src={img.thumb_path || img.path} alt={`Fotoğraf ${idx + 1}`} style={{ width: '72px', height: '54px', objectFit: 'cover', borderRadius: '5px', display: 'block' }} />
                    ) : (
                      <span style={{ padding: '12px', display: 'inline-block' }}>#{id}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {currentImg && (currentImg.thumb_path || currentImg.path) && (
          <div style={{ marginBottom: '14px', textAlign: 'center', background: '#0f172a', borderRadius: '8px', padding: '8px' }}>
            <img
              src={currentImg.thumb_path || currentImg.path}
              alt="Önizleme"
              style={{ maxHeight: '200px', maxWidth: '100%', objectFit: 'contain', borderRadius: '4px' }}
            />
          </div>
        )}

        <div className="Form-group">
          <label style={{ fontWeight: 600, display: 'block', marginBottom: '6px' }}>İmza Seçeneği</label>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
            <Button
              type="button"
              className={this.mode === 'target_site' ? 'Button Button--primary' : 'Button'}
              onclick={() => { this.mode = 'target_site'; }}
            >
              Site / Kişisel İmza
            </Button>
            <Button
              type="button"
              className={this.mode === 'none' ? 'Button Button--primary' : 'Button'}
              onclick={() => { this.mode = 'none'; }}
            >
              İmzasız (Temiz)
            </Button>
            <Button
              type="button"
              className={this.mode === 'custom' ? 'Button Button--primary' : 'Button'}
              onclick={() => { this.mode = 'custom'; }}
            >
              Özel PNG Yükle
            </Button>
          </div>

          {this.mode === 'target_site' && (
            allWatermarks.length > 0 ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: '8px' }}>
                {allWatermarks.map((wm) => {
                  const selected = this.selectedWmId === wm.id;
                  return (
                    <div
                      key={wm.id}
                      onclick={() => { this.selectedWmId = wm.id; }}
                      style={{
                        border: selected ? '2px solid var(--primary-color)' : '1px solid var(--control-bg)',
                        borderRadius: '8px',
                        padding: '8px',
                        textAlign: 'center',
                        cursor: 'pointer',
                        background: '#1e293b',
                        color: '#fff',
                      }}
                    >
                      {wm.url && (
                        <img src={wm.url} alt={wm.name} style={{ maxHeight: '42px', maxWidth: '100%', objectFit: 'contain', marginBottom: '4px' }} />
                      )}
                      <div style={{ fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{wm.name}</div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="helpText">Kayıtlı imza bulunamadı.</p>
            )
          )}

          {this.mode === 'custom' && (
            <div>
              <input type="file" accept="image/png,image/webp" onchange={this.handleCustomFile.bind(this)} />
            </div>
          )}
        </div>

        <div className="Form-group" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
          <Button type="button" className="Button" onclick={() => this.hide()}>
            Vazgeç
          </Button>
          <Button
            type="submit"
            className="Button Button--primary"
            loading={this.saving}
            disabled={this.saving || !this.selectedImageId || (this.mode === 'target_site' && !this.selectedWmId) || (this.mode === 'custom' && !this.customWatermark)}
          >
            İmzayı Uygula
          </Button>
        </div>
      </div>
    );
  }

  onsubmit(e) {
    e.preventDefault();
    if (!this.selectedImageId || this.saving) return;

    this.saving = true;
    m.redraw();

    app
      .request({
        method: 'POST',
        url: app.forum.attribute('apiUrl') + '/framio-media/image/' + this.selectedImageId + '/rewatermark',
        body: {
          post_id: this.post ? this.post.id() : 0,
          watermark_mode: this.mode,
          watermark_id: this.selectedWmId,
          custom_watermark: this.customWatermark,
        },
      })
      .then((res) => {
        this.saving = false;
        if (res && res.success) {
          // Sayfadaki mevcut görselin src'sini anında yenile
          const newUrl = res.thumb_path || res.path;
          if (newUrl) {
            document
              .querySelectorAll(`[data-id="${this.selectedImageId}"] img`)
              .forEach((imgEl) => {
                imgEl.setAttribute('src', newUrl);
              });
            if (this.images[String(this.selectedImageId)]) {
              this.images[String(this.selectedImageId)].path = res.path;
              this.images[String(this.selectedImageId)].thumb_path = res.thumb_path;
            }
          }
          app.alerts.show({ type: 'success' }, res.message || 'İmza güncellendi ve eski kopyalar silindi.');
          this.hide();
        } else {
          app.alerts.show({ type: 'error' }, (res && res.error) || 'İmza güncellenemedi.');
        }
        m.redraw();
      })
      .catch((err) => {
        this.saving = false;
        app.alerts.show({ type: 'error' }, (err && err.message) || 'İmza güncellenirken bir hata oluştu.');
        m.redraw();
      });
  }
}
