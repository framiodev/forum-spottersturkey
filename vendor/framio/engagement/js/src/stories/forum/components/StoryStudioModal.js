import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import app from 'flarum/forum/app';

const CANVAS_W = 1080;
const CANVAS_H = 1920;

export default class StoryStudioModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    const initial = this.attrs.initialPost || null;

    this.sourceMode = initial ? 'posts' : 'upload';
    this.myPosts = [];
    this.loadingPosts = false;
    this.selectedPost = initial;
    this.imageSrc = initial ? this.proxyUrl(initial.imageUrl) : null;
    this.loadedImg = null;

    this.overlayText = '';
    this.frameStyle = 'modern'; // 'modern' | 'polaroid' | 'full'
    this.textColor = '#ffffff';
    this.publishing = false;
    this.errorMsg = '';

    if (this.imageSrc) {
      this.loadImage(this.imageSrc);
    }
    this.fetchMyPosts();
  }

  className() {
    return 'FramioStoryStudioModal Modal--large';
  }

  title() {
    return app.translator.trans('framio-stories.forum.studio_title');
  }

  proxyUrl(url) {
    if (!url) return null;
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    return app.forum.attribute('apiUrl') + '/framio/stories/proxy-image?url=' + encodeURIComponent(url);
  }

  fetchMyPosts() {
    this.loadingPosts = true;
    app
      .request({
        method: 'GET',
        url: app.forum.attribute('apiUrl') + '/framio/stories/my-posts',
      })
      .then((res) => {
        this.myPosts = res.posts || [];
        this.loadingPosts = false;
        m.redraw();
      })
      .catch(() => {
        this.loadingPosts = false;
        m.redraw();
      });
  }

  handleFileChange(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    this.selectedPost = null;
    const reader = new FileReader();
    reader.onload = (ev) => {
      this.imageSrc = ev.target.result;
      this.loadImage(this.imageSrc);
    };
    reader.readAsDataURL(file);
  }

  selectPastPost(post, imgUrl) {
    this.selectedPost = {
      postId: post.postId,
      discussionId: post.discussionId,
      discussionTitle: post.discussionTitle,
      imageUrl: imgUrl,
    };
    this.imageSrc = this.proxyUrl(imgUrl);
    this.loadImage(this.imageSrc);
  }

  loadImage(src) {
    this.errorMsg = '';
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.loadedImg = img;
      this.renderCanvas();
      m.redraw();
    };
    img.onerror = () => {
      this.errorMsg = 'Görsel yüklenemedi. Lütfen başka bir görsel seçin.';
      m.redraw();
    };
    img.src = src;
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.renderCanvas();
  }

  renderCanvas() {
    const canvas = this.element && this.element.querySelector('#framio-story-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // 1. Arka Plan
    const grad = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    if (this.loadedImg) {
      const img = this.loadedImg;

      if (this.frameStyle === 'full') {
        // Tam ekran cover
        const scale = Math.max(CANVAS_W / img.width, CANVAS_H / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (CANVAS_W - w) / 2, (CANVAS_H - h) / 2, w, h);
      } else {
        // Bulanık ambient arka plan
        ctx.save();
        ctx.filter = 'blur(42px) brightness(0.55)';
        const bgScale = Math.max(CANVAS_W / img.width, CANVAS_H / img.height) * 1.15;
        const bw = img.width * bgScale;
        const bh = img.height * bgScale;
        ctx.drawImage(img, (CANVAS_W - bw) / 2, (CANVAS_H - bh) / 2, bw, bh);
        ctx.restore();

        // Ön plandaki kart
        const maxW = CANVAS_W * 0.86;
        const maxH = CANVAS_H * 0.58;
        const ratio = Math.min(maxW / img.width, maxH / img.height);
        const dw = img.width * ratio;
        const dh = img.height * ratio;
        const dx = (CANVAS_W - dw) / 2;
        const dy = (CANVAS_H - dh) / 2 - 40;

        if (this.frameStyle === 'polaroid') {
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.45)';
          ctx.shadowBlur = 45;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(dx - 28, dy - 28, dw + 56, dh + 130);
          ctx.restore();
          ctx.drawImage(img, dx, dy, dw, dh);

          if (this.selectedPost && this.selectedPost.discussionTitle) {
            ctx.fillStyle = '#1e293b';
            ctx.font = '600 30px sans-serif';
            ctx.textAlign = 'center';
            const title = this.selectedPost.discussionTitle.slice(0, 42);
            ctx.fillText(title, CANVAS_W / 2, dy + dh + 66);
          }
        } else {
          // Modern yuvarlatılmış kart
          ctx.save();
          ctx.shadowColor = 'rgba(0,0,0,0.5)';
          ctx.shadowBlur = 50;
          this.roundRect(ctx, dx, dy, dw, dh, 36);
          ctx.clip();
          ctx.drawImage(img, dx, dy, dw, dh);
          ctx.restore();
        }
      }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '600 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Bir fotoğraf yükleyin veya', CANVAS_W / 2, CANVAS_H / 2 - 25);
      ctx.fillText('geçmiş gönderinizi seçin', CANVAS_W / 2, CANVAS_H / 2 + 35);
    }

    // 2. Üst Marka / Kullanıcı imzası
    const user = app.session.user;
    if (user) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = '600 32px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('@' + user.username(), CANVAS_W / 2, 130);
    }

    // 3. Kullanıcının eklediği metin
    const text = (this.overlayText || '').trim();
    if (text) {
      ctx.save();
      ctx.font = '700 44px sans-serif';
      ctx.textAlign = 'center';
      const maxWidth = CANVAS_W * 0.82;
      const lines = this.wrapText(ctx, text, maxWidth);
      const lineHeight = 58;
      const boxH = lines.length * lineHeight + 40;
      const boxY = CANVAS_H - 340 - boxH / 2;

      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      this.roundRect(ctx, CANVAS_W * 0.08, boxY, CANVAS_W * 0.84, boxH, 24);
      ctx.fill();

      ctx.fillStyle = this.textColor;
      lines.forEach((line, idx) => {
        ctx.fillText(line, CANVAS_W / 2, boxY + 56 + idx * lineHeight);
      });
      ctx.restore();
    }
  }

  roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  wrapText(ctx, text, maxWidth) {
    const words = text.split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
      const test = current ? current + ' ' + word : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    return lines.slice(0, 4);
  }

  publish() {
    if (!this.loadedImg || this.publishing) return;
    const canvas = this.element && this.element.querySelector('#framio-story-canvas');
    if (!canvas) return;

    this.publishing = true;
    this.errorMsg = '';
    m.redraw();

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          this.publishing = false;
          this.errorMsg = 'Görsel dışa aktarılamadı.';
          m.redraw();
          return;
        }

        const formData = new FormData();
        formData.append('image', blob, 'story.webp');
        if (this.overlayText.trim()) {
          formData.append('caption', this.overlayText.trim());
        }
        if (this.selectedPost && this.selectedPost.postId) {
          formData.append('post_id', String(this.selectedPost.postId));
        }

        app
          .request({
            method: 'POST',
            url: app.forum.attribute('apiUrl') + '/framio/stories',
            body: formData,
            serialize: (raw) => raw,
          })
          .then(() => {
            this.publishing = false;
            this.hide();
            if (this.attrs.onPublished) this.attrs.onPublished();
          })
          .catch((err) => {
            this.publishing = false;
            this.errorMsg = (err && err.response && err.response.error) || 'Hikaye paylaşılırken bir hata oluştu.';
            m.redraw();
          });
      },
      'image/webp',
      0.88
    );
  }

  content() {
    return (
      <div className="Modal-body FramioStoryStudio">
        <div className="FramioStoryStudio-grid">
          {/* Sol Panel: Kontroller */}
          <div className="FramioStoryStudio-controls">
            <div className="FramioStoryStudio-tabs">
              <button
                type="button"
                className={'Button ' + (this.sourceMode === 'upload' ? 'Button--primary' : '')}
                onclick={() => {
                  this.sourceMode = 'upload';
                }}
              >
                <i className="fas fa-upload" /> {app.translator.trans('framio-stories.forum.source_upload')}
              </button>
              <button
                type="button"
                className={'Button ' + (this.sourceMode === 'posts' ? 'Button--primary' : '')}
                onclick={() => {
                  this.sourceMode = 'posts';
                }}
              >
                <i className="fas fa-images" /> {app.translator.trans('framio-stories.forum.source_posts')}
              </button>
            </div>

            {this.sourceMode === 'upload' ? (
              <div className="Form-group">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="FormControl"
                  onchange={(e) => this.handleFileChange(e)}
                />
              </div>
            ) : (
              <div className="FramioStoryStudio-postsList">
                {this.loadingPosts && <p className="helpText">Gönderilerin yükleniyor...</p>}
                {!this.loadingPosts && this.myPosts.length === 0 && (
                  <p className="helpText">{app.translator.trans('framio-stories.forum.no_posts_found')}</p>
                )}
                {this.myPosts.map((post) => (
                  <button
                    type="button"
                    key={post.postId}
                    className={
                      'FramioStoryStudio-postItem ' +
                      (this.selectedPost && this.selectedPost.postId === post.postId ? 'is-selected' : '')
                    }
                    onclick={() => this.selectPastPost(post, post.thumbnail)}
                  >
                    <img src={post.thumbnail} alt="" className="FramioStoryStudio-postThumb" />
                    <span className="FramioStoryStudio-postTitle">{post.discussionTitle}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="Form-group">
              <label>{app.translator.trans('framio-stories.forum.overlay_text_label')}</label>
              <input
                type="text"
                className="FormControl"
                maxlength="160"
                placeholder={app.translator.trans('framio-stories.forum.overlay_text_placeholder')}
                value={this.overlayText}
                oninput={(e) => {
                  this.overlayText = e.target.value;
                  this.renderCanvas();
                }}
              />
            </div>

            <div className="Form-group">
              <label>{app.translator.trans('framio-stories.forum.frame_style')}</label>
              <select
                className="FormControl"
                value={this.frameStyle}
                onchange={(e) => {
                  this.frameStyle = e.target.value;
                  this.renderCanvas();
                }}
              >
                <option value="modern">{app.translator.trans('framio-stories.forum.frame_modern')}</option>
                <option value="polaroid">{app.translator.trans('framio-stories.forum.frame_polaroid')}</option>
                <option value="full">{app.translator.trans('framio-stories.forum.frame_full')}</option>
              </select>
            </div>

            {this.errorMsg && <div className="Alert Alert--error">{this.errorMsg}</div>}

            <div className="Form-group">
              <Button
                className="Button Button--primary Button--block"
                loading={this.publishing}
                disabled={!this.loadedImg || this.publishing}
                onclick={() => this.publish()}
              >
                {this.publishing
                  ? app.translator.trans('framio-stories.forum.publishing')
                  : app.translator.trans('framio-stories.forum.publish_button')}
              </Button>
            </div>
          </div>

          {/* Sağ Panel: 9:16 Canlı Canvas Önizlemesi */}
          <div className="FramioStoryStudio-previewWrap">
            <canvas
              id="framio-story-canvas"
              width={CANVAS_W}
              height={CANVAS_H}
              className="FramioStoryStudio-canvas"
            />
          </div>
        </div>
      </div>
    );
  }
}
