import app from 'flarum/forum/app';
import Page, { IPageAttrs } from 'flarum/common/components/Page';
import Button from 'flarum/common/components/Button';
import Link from 'flarum/common/components/Link';
import type Mithril from 'mithril';
import { ARTICLE_TYPE_LABELS, BlogApi, BlogCategory, BlogTemplate } from '../api';

export default class ArticleEditorPage extends Page<IPageAttrs> {
  articleId?: number;
  loading = true;
  saving = false;
  uploadingCover = false;
  uploadingInline = false;
  errorMsg = '';

  categories: BlogCategory[] = [];
  templates: BlogTemplate[] = [];

  // Form state
  title = '';
  subtitle = '';
  summary = '';
  contentMarkdown = '';
  slug = '';
  categoryId: number | '' = '';
  articleType: 'haber' | 'inceleme' | 'rehber' | 'analiz' | 'dosya' = 'haber';
  status: 'draft' | 'pending' | 'scheduled' | 'published' | 'archived' = 'draft';
  publishedAt = '';
  isFeatured = false;
  isBreaking = false;
  allowComments = true;
  featuredImage = '';
  featuredImageAlt = '';
  featuredImageCaption = '';
  tagsInput = '';

  // SEO
  metaTitle = '';
  metaDescription = '';
  focusKeyword = '';
  canonicalUrl = '';

  // Editor UI
  viewMode: 'write' | 'split' | 'preview' = 'write';
  previewHtml = '';
  readingTime = 1;
  textareaEl: HTMLTextAreaElement | null = null;

  oninit(vnode: Mithril.Vnode<IPageAttrs, this>) {
    super.oninit(vnode);
    this.bodyClass = 'FramioBlogEditorPage';

    if (!app.forum.attribute('canWriteBlog')) {
      m.route.set('/blog');
      return;
    }

    const editSlug = m.route.param('slug');
    app.setTitle(editSlug ? 'Makaleyi Düzenle' : 'Yeni Makale Yaz');

    Promise.all([
      BlogApi.listCategories(),
      BlogApi.listTemplates(),
      editSlug ? BlogApi.getArticle(editSlug, true) : Promise.resolve(null),
    ])
      .then(([catsRes, tplRes, artRes]) => {
        this.categories = catsRes.data || [];
        this.templates = tplRes.data || [];

        if (artRes?.data) {
          const a = artRes.data;
          this.articleId = a.id;
          this.title = a.title || '';
          this.subtitle = a.subtitle || '';
          this.summary = a.summary || '';
          this.contentMarkdown = a.contentMarkdown || '';
          this.slug = a.slug || '';
          this.categoryId = a.categoryId || '';
          this.articleType = a.articleType || 'haber';
          this.status = a.status || 'draft';
          this.publishedAt = a.publishedAt ? a.publishedAt.slice(0, 16) : '';
          this.isFeatured = a.isFeatured;
          this.isBreaking = a.isBreaking;
          this.allowComments = a.allowComments;
          this.featuredImage = a.featuredImage || '';
          this.featuredImageAlt = a.featuredImageAlt || '';
          this.featuredImageCaption = a.featuredImageCaption || '';
          this.tagsInput = (a.tags || []).map((t) => t.name).join(', ');
          this.metaTitle = a.metaTitle || '';
          this.metaDescription = a.metaDescription || '';
          this.focusKeyword = a.focusKeyword || '';
          this.canonicalUrl = a.canonicalUrl || '';
          this.previewHtml = a.contentHtml || '';
          this.readingTime = a.readingTimeMinutes || 1;
        }
      })
      .finally(() => {
        this.loading = false;
        m.redraw();
      });
  }

  refreshPreview() {
    BlogApi.previewMarkdown(this.contentMarkdown).then((res) => {
      this.previewHtml = res.html;
      this.readingTime = res.readingTimeMinutes;
      m.redraw();
    });
  }

  insertSnippet(before: string, after = '', placeholder = '') {
    const el = this.textareaEl;
    if (!el) {
      this.contentMarkdown += `\n${before}${placeholder}${after}`;
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = this.contentMarkdown.slice(start, end) || placeholder;
    this.contentMarkdown =
      this.contentMarkdown.slice(0, start) + before + selected + after + this.contentMarkdown.slice(end);
    m.redraw();
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    }, 0);
  }

  applyTemplate(tplId: string) {
    const tpl = this.templates.find((t) => String(t.id) === tplId);
    if (!tpl) return;
    if (this.contentMarkdown.trim() && !confirm('Mevcut içeriğin üzerine şablon eklensin mi?')) {
      return;
    }
    this.articleType = tpl.articleType;
    this.contentMarkdown = tpl.defaultContentMarkdown;
    if (this.viewMode !== 'write') this.refreshPreview();
  }

  handleCoverUpload(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.uploadingCover = true;
    BlogApi.uploadImage(file)
      .then((res) => {
        this.featuredImage = res.url;
      })
      .catch(() => {
        this.errorMsg = 'Kapak görseli yüklenemedi.';
      })
      .finally(() => {
        this.uploadingCover = false;
        m.redraw();
      });
  }

  handleInlineUpload(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.uploadingInline = true;
    BlogApi.uploadImage(file)
      .then((res) => {
        this.insertSnippet(`\n![Görsel açıklaması](${res.url} "Kaynak / Fotoğrafçı")\n`);
      })
      .catch(() => {
        this.errorMsg = 'Görsel yüklenemedi.';
      })
      .finally(() => {
        this.uploadingInline = false;
        m.redraw();
      });
  }

  save(overrideStatus?: 'draft' | 'pending' | 'scheduled' | 'published') {
    this.errorMsg = '';
    if (!this.title.trim() || !this.contentMarkdown.trim()) {
      this.errorMsg = 'Başlık ve içerik alanları zorunludur.';
      return;
    }

    const finalStatus = overrideStatus || this.status;
    this.saving = true;

    const tags = this.tagsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    BlogApi.saveArticle(
      {
        title: this.title,
        subtitle: this.subtitle || null,
        summary: this.summary || null,
        contentMarkdown: this.contentMarkdown,
        slug: this.slug || null,
        categoryId: this.categoryId || null,
        articleType: this.articleType,
        status: finalStatus,
        publishedAt: this.publishedAt || null,
        isFeatured: this.isFeatured,
        isBreaking: this.isBreaking,
        allowComments: this.allowComments,
        featuredImage: this.featuredImage || null,
        featuredImageAlt: this.featuredImageAlt || null,
        featuredImageCaption: this.featuredImageCaption || null,
        tags,
        metaTitle: this.metaTitle || null,
        metaDescription: this.metaDescription || null,
        focusKeyword: this.focusKeyword || null,
        canonicalUrl: this.canonicalUrl || null,
      },
      this.articleId
    )
      .then((res) => {
        if (res.data?.slug) {
          m.route.set(`/blog/${res.data.slug}`);
        }
      })
      .catch((err) => {
        this.errorMsg = err?.response?.error || 'Kayıt sırasında bir hata oluştu.';
      })
      .finally(() => {
        this.saving = false;
        m.redraw();
      });
  }

  view() {
    if (this.loading) {
      return (
        <div className="container FramioBlog-container">
          <div className="FramioBlog-loading">Editör hazırlanıyor...</div>
        </div>
      );
    }

    const canPublish = !!app.forum.attribute('canPublishBlog');
    const canApprove = !!app.forum.attribute('canApproveBlog');
    const serpTitle = (this.metaTitle || this.title || 'Makale Başlığı').slice(0, 65);
    const serpDesc = (this.metaDescription || this.summary || 'Makale açıklaması burada görünecek...').slice(0, 160);

    return (
      <div className="FramioBlog-editorPage">
        {/* Top Action Bar */}
        <div className="FramioBlog-editorTopBar">
          <div className="FramioBlog-editorTopLeft">
            <Link href="/blog" className="Button">
              <i className="fas fa-arrow-left" /> Bloga Dön
            </Link>
            <span className="FramioBlog-editorReadingTime">
              <i className="far fa-clock" /> ~{this.readingTime} dk okuma
            </span>
          </div>
          <div className="FramioBlog-editorTopRight">
            <Button className="Button" loading={this.saving} onclick={() => this.save('draft')}>
              Taslak Kaydet
            </Button>
            {canPublish ? (
              <Button className="Button Button--primary" loading={this.saving} onclick={() => this.save(this.status === 'scheduled' ? 'scheduled' : 'published')}>
                <i className="fas fa-paper-plane" /> {this.status === 'scheduled' ? 'Zamanla' : 'Yayınla'}
              </Button>
            ) : (
              <Button className="Button Button--primary" loading={this.saving} onclick={() => this.save('pending')}>
                <i className="fas fa-check" /> Onaya Gönder
              </Button>
            )}
          </div>
        </div>

        {this.errorMsg && <div className="FramioBlog-alertError">{this.errorMsg}</div>}

        <div className="FramioBlog-editorGrid">
          {/* Main Writing Column */}
          <div className="FramioBlog-editorMain">
            {this.templates.length > 0 && (
              <div className="FramioBlog-templateBar">
                <label>Hazır Şablon:</label>
                <select
                  className="FormControl"
                  onchange={(e: Event) => this.applyTemplate((e.target as HTMLSelectElement).value)}
                >
                  <option value="">— Şablon seçin —</option>
                  {this.templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({ARTICLE_TYPE_LABELS[t.articleType] || t.articleType})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <input
              type="text"
              className="FramioBlog-titleInput"
              placeholder="Haber veya makale başlığını girin..."
              value={this.title}
              oninput={(e: InputEvent) => {
                this.title = (e.target as HTMLInputElement).value;
              }}
            />

            <input
              type="text"
              className="FramioBlog-subtitleInput"
              placeholder="Spot / Alt başlık (opsiyonel)..."
              value={this.subtitle}
              oninput={(e: InputEvent) => {
                this.subtitle = (e.target as HTMLInputElement).value;
              }}
            />

            {/* Formatting Toolbar */}
            <div className="FramioBlog-formatBar">
              <div className="FramioBlog-formatButtons">
                <button type="button" title="H2 Başlık" onclick={() => this.insertSnippet('\n## ', '\n', 'Alt Başlık')}>
                  H2
                </button>
                <button type="button" title="H3 Başlık" onclick={() => this.insertSnippet('\n### ', '\n', 'Alt Başlık')}>
                  H3
                </button>
                <button type="button" title="Kalın" onclick={() => this.insertSnippet('**', '**', 'kalın metin')}>
                  <i className="fas fa-bold" />
                </button>
                <button type="button" title="İtalik" onclick={() => this.insertSnippet('*', '*', 'italik metin')}>
                  <i className="fas fa-italic" />
                </button>
                <button type="button" title="Alıntı" onclick={() => this.insertSnippet('\n> ', '\n', 'Alıntı metni...')}>
                  <i className="fas fa-quote-right" />
                </button>
                <button type="button" title="Bilgi Kutusu" onclick={() => this.insertSnippet('\n:::info Önemli Bilgi\n', '\n:::\n', 'Detayları buraya yazın...')}>
                  <i className="fas fa-info-circle" />
                </button>
                <button type="button" title="Uyarı Kutusu" onclick={() => this.insertSnippet('\n:::warning Dikkat\n', '\n:::\n', 'Uyarı metni...')}>
                  <i className="fas fa-exclamation-triangle" />
                </button>
                <button type="button" title="Tablo" onclick={() => this.insertSnippet('\n| Özellik | Değer |\n| --- | --- |\n| Örnek | 100 |\n')}>
                  <i className="fas fa-table" />
                </button>
                <button
                  type="button"
                  title="YouTube Embed"
                  onclick={() => {
                    const url = prompt('YouTube video URL veya ID girin:');
                    if (url) this.insertSnippet(`\n@[youtube](${url.trim()})\n`);
                  }}
                >
                  <i className="fab fa-youtube" />
                </button>
                <label className="FramioBlog-uploadBtn" title="Yazı İçi Görsel Yükle">
                  <i className={this.uploadingInline ? 'fas fa-spinner fa-spin' : 'fas fa-image'} />
                  <input type="file" accept="image/*" style={{ display: 'none' }} onchange={(e: Event) => this.handleInlineUpload(e)} />
                </label>
              </div>

              <div className="FramioBlog-modeSwitch">
                {(['write', 'split', 'preview'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={this.viewMode === mode ? 'is-active' : ''}
                    onclick={() => {
                      this.viewMode = mode;
                      if (mode !== 'write') this.refreshPreview();
                    }}
                  >
                    {mode === 'write' ? 'Yaz' : mode === 'split' ? 'Bölünmüş' : 'Önizle'}
                  </button>
                ))}
              </div>
            </div>

            <div className={`FramioBlog-editorBody FramioBlog-editorBody--${this.viewMode}`}>
              {this.viewMode !== 'preview' && (
                <textarea
                  className="FramioBlog-markdownArea"
                  placeholder="Haber veya makale içeriğinizi buraya yazın..."
                  value={this.contentMarkdown}
                  oncreate={(vnode: Mithril.VnodeDOM) => {
                    this.textareaEl = vnode.dom as HTMLTextAreaElement;
                  }}
                  oninput={(e: InputEvent) => {
                    this.contentMarkdown = (e.target as HTMLTextAreaElement).value;
                  }}
                />
              )}
              {this.viewMode !== 'write' && (
                <div className="FramioBlog-previewPane FramioBlog-prose">{m.trust(this.previewHtml || '<p>Önizlenecek içerik yok.</p>')}</div>
              )}
            </div>
          </div>

          {/* Right Settings Sidebar */}
          <aside className="FramioBlog-editorSidebar">
            {/* Publishing Box */}
            <div className="FramioBlog-sideCard">
              <h4>Yayın Ayarları</h4>
              <div className="Form-group">
                <label>Durum</label>
                <select
                  className="FormControl"
                  value={this.status}
                  onchange={(e: Event) => {
                    this.status = (e.target as HTMLSelectElement).value as any;
                  }}
                >
                  <option value="draft">Taslak</option>
                  <option value="pending">Onay Bekliyor</option>
                  {canPublish && <option value="scheduled">Zamanlanmış</option>}
                  {canPublish && <option value="published">Yayında</option>}
                  {canApprove && <option value="archived">Arşiv</option>}
                </select>
              </div>

              {this.status === 'scheduled' && (
                <div className="Form-group">
                  <label>Yayın Tarihi & Saati</label>
                  <input
                    type="datetime-local"
                    className="FormControl"
                    value={this.publishedAt}
                    oninput={(e: InputEvent) => {
                      this.publishedAt = (e.target as HTMLInputElement).value;
                    }}
                  />
                </div>
              )}

              <div className="Form-group">
                <label>Kategori</label>
                <select
                  className="FormControl"
                  value={this.categoryId}
                  onchange={(e: Event) => {
                    const v = (e.target as HTMLSelectElement).value;
                    this.categoryId = v ? Number(v) : '';
                  }}
                >
                  <option value="">Kategori seçin...</option>
                  {this.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="Form-group">
                <label>İçerik Türü</label>
                <select
                  className="FormControl"
                  value={this.articleType}
                  onchange={(e: Event) => {
                    this.articleType = (e.target as HTMLSelectElement).value as any;
                  }}
                >
                  {Object.entries(ARTICLE_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              <div className="Form-group">
                <label>Etiketler (virgülle ayırın)</label>
                <input
                  type="text"
                  className="FormControl"
                  placeholder="ör. THY, Boeing 737, İstanbul"
                  value={this.tagsInput}
                  oninput={(e: InputEvent) => {
                    this.tagsInput = (e.target as HTMLInputElement).value;
                  }}
                />
              </div>

              <div className="Form-group">
                <label>Kısa Özet</label>
                <textarea
                  className="FormControl"
                  rows={3}
                  placeholder="Kartlarda ve listelerde görünecek kısa özet..."
                  value={this.summary}
                  oninput={(e: InputEvent) => {
                    this.summary = (e.target as HTMLTextAreaElement).value;
                  }}
                />
              </div>

              <label className="FramioBlog-checkRow">
                <input
                  type="checkbox"
                  checked={this.allowComments}
                  onchange={(e: Event) => (this.allowComments = (e.target as HTMLInputElement).checked)}
                />
                Yorumlara izin ver
              </label>

              {canApprove && (
                <>
                  <label className="FramioBlog-checkRow">
                    <input
                      type="checkbox"
                      checked={this.isFeatured}
                      onchange={(e: Event) => (this.isFeatured = (e.target as HTMLInputElement).checked)}
                    />
                    Manşete taşı (Öne çıkar)
                  </label>
                  <label className="FramioBlog-checkRow">
                    <input
                      type="checkbox"
                      checked={this.isBreaking}
                      onchange={(e: Event) => (this.isBreaking = (e.target as HTMLInputElement).checked)}
                    />
                    Son Dakika şeridinde göster
                  </label>
                </>
              )}
            </div>

            {/* Cover Image Box */}
            <div className="FramioBlog-sideCard">
              <h4>Kapak Görseli</h4>
              {this.featuredImage && (
                <img src={this.featuredImage} alt="Kapak önizleme" className="FramioBlog-coverPreview" />
              )}
              <div className="Form-group">
                <label className="Button Button--block">
                  <i className={this.uploadingCover ? 'fas fa-spinner fa-spin' : 'fas fa-upload'} /> Görsel Yükle
                  <input type="file" accept="image/*" style={{ display: 'none' }} onchange={(e: Event) => this.handleCoverUpload(e)} />
                </label>
              </div>
              <div className="Form-group">
                <input
                  type="text"
                  className="FormControl"
                  placeholder="veya görsel URL yapıştırın"
                  value={this.featuredImage}
                  oninput={(e: InputEvent) => (this.featuredImage = (e.target as HTMLInputElement).value)}
                />
              </div>
              <div className="Form-group">
                <input
                  type="text"
                  className="FormControl"
                  placeholder="Görsel Alt Metni (SEO)"
                  value={this.featuredImageAlt}
                  oninput={(e: InputEvent) => (this.featuredImageAlt = (e.target as HTMLInputElement).value)}
                />
              </div>
              <div className="Form-group">
                <input
                  type="text"
                  className="FormControl"
                  placeholder="Fotoğraf kaynağı / alt yazı"
                  value={this.featuredImageCaption}
                  oninput={(e: InputEvent) => (this.featuredImageCaption = (e.target as HTMLInputElement).value)}
                />
              </div>
            </div>

            {/* SEO Box */}
            <div className="FramioBlog-sideCard">
              <h4>
                <i className="fas fa-search" /> SEO & Google Önizleme
              </h4>
              <div className="FramioBlog-serpPreview">
                <div className="FramioBlog-serpTitle">{serpTitle}</div>
                <div className="FramioBlog-serpUrl">/blog/{this.slug || 'otomatik-slug'}</div>
                <div className="FramioBlog-serpDesc">{serpDesc}</div>
              </div>
              <div className="Form-group">
                <label>SEO Başlık ({this.metaTitle.length}/60)</label>
                <input
                  type="text"
                  className="FormControl"
                  value={this.metaTitle}
                  oninput={(e: InputEvent) => (this.metaTitle = (e.target as HTMLInputElement).value)}
                />
              </div>
              <div className="Form-group">
                <label>Meta Açıklama ({this.metaDescription.length}/160)</label>
                <textarea
                  className="FormControl"
                  rows={2}
                  value={this.metaDescription}
                  oninput={(e: InputEvent) => (this.metaDescription = (e.target as HTMLTextAreaElement).value)}
                />
              </div>
              <div className="Form-group">
                <label>Odak Anahtar Kelime</label>
                <input
                  type="text"
                  className="FormControl"
                  value={this.focusKeyword}
                  oninput={(e: InputEvent) => (this.focusKeyword = (e.target as HTMLInputElement).value)}
                />
              </div>
              <div className="Form-group">
                <label>Özel URL (Slug)</label>
                <input
                  type="text"
                  className="FormControl"
                  placeholder="otomatik oluşturulur"
                  value={this.slug}
                  oninput={(e: InputEvent) => (this.slug = (e.target as HTMLInputElement).value)}
                />
              </div>
            </div>
          </aside>
        </div>
      </div>
    );
  }
}
