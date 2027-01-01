import app from 'flarum/forum/app';
import Icon from 'flarum/common/components/Icon';
import { findArchiveExifInfo } from '../utils/exifYear';

let cachedClass = null;

/** custom-homepage'in yeni tasarımı açık ve ekran telefon değil */
const isNewDesign = () => Boolean(window.FramioShowcase && window.FramioShowcase.isShowcase());

export async function getQuickShareComposerClass() {
  if (cachedClass) return cachedClass;

  let ComposerBody =
    window.flarum &&
    window.flarum.reg &&
    typeof window.flarum.reg.get === 'function' &&
    window.flarum.reg.get('core', 'forum/components/ComposerBody');

  if (!ComposerBody && window.flarum && window.flarum.reg && typeof window.flarum.reg.asyncModuleImport === 'function') {
    // Aynı dosyada gelir. ComposerBody doğrudan istenirse Flarum ona "default" ekler, alt sınıfları da bunu devralır
    // ve sonra açılan yanıt penceresi ReplyComposer yerine boş ComposerBody olur
    await window.flarum.reg.asyncModuleImport('flarum/forum/components/ReplyComposer');
    ComposerBody = window.flarum.reg.get('core', 'forum/components/ComposerBody');
  }

  if (!ComposerBody) {
    throw new Error('ComposerBody yüklenemedi.');
  }

  class QuickShareComposer extends ComposerBody {
  static isQuickShareComposer = true;
  // Yazı kutusu: konu seçimi düğmesi açılışta seçili görünmesin (null: çekirdeğin kendi seçimi)
  static focusOnSelector = () => (isNewDesign() ? '.TextEditor-editor' : null);

  static initAttrs(attrs) {
    super.initAttrs(attrs);
    attrs.submitLabel = attrs.submitLabel || (isNewDesign() ? 'Paylaş' : 'Yanıtı Gönder');
    attrs.placeholder = attrs.placeholder || (isNewDesign() && 'Bir şeyler yazın') || 'Fotoğraf yükleyin (AI tartışmayı otomatik seçer) veya mesajınızı yazın...';
    attrs.confirmExit = attrs.confirmExit || 'Gönderilmemiş içeriğiniz var. Kapatmak istediğinize emin misiniz?';
  }

  oninit(vnode) {
    super.oninit(vnode);

    this.selectedDiscussion = this.attrs.discussion || null;
    this.selectedTags = [];
    this.aiStatus = 'idle'; // 'idle' | 'analyzing' | 'routing' | 'matched' | 'no_match' | 'error'
    this.aiMeta = null;
    this.suggestions = [];
    this.pickerOpen = false;
    this.searchQuery = '';
    this.searchResults = [];
    this.searchLoading = false;
    this._searchTimer = null;
    this._aiRunId = 0;

    if (this.composer) {
      this.composer.data = this.data.bind(this);
      if (this.attrs.draft) {
        this.composer.draft = this.attrs.draft;
      }
    }

    this._onDocClick = (e) => {
      if (this.pickerOpen && this.element && !e.target.closest('.QuickShare-pickerWrap')) {
        this.pickerOpen = false;
        m.redraw();
      }
    };
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    window.__framioActiveQuickShare = this;
    document.addEventListener('click', this._onDocClick);
  }

  onremove(vnode) {
    super.onremove(vnode);
    if (window.__framioActiveQuickShare === this) {
      window.__framioActiveQuickShare = null;
    }
    document.removeEventListener('click', this._onDocClick);
    if (this._searchTimer) clearTimeout(this._searchTimer);
  }

  /**
   * UploadButton fotoğraf seçildiği an çağırır.
   * AI fotoğrafı okur ve /framio-assistant/route üzerinden en güçlü tartışmayı otomatik seçer.
   */
  async onPhotoSelected(file, aiPromise) {
    if (!file) return;
    const runId = ++this._aiRunId;
    this.aiStatus = 'analyzing';
    m.redraw();

    try {
      const [aiRes, exifInfo] = await Promise.all([
        aiPromise ? aiPromise.catch(() => null) : Promise.resolve(null),
        findArchiveExifInfo([file]).catch(() => null),
      ]);

      if (runId !== this._aiRunId) return;

      const d = (aiRes && (aiRes.data || aiRes)) || {};
      const brand = String(d.brand || d.marka || '').trim();
      const model = String(d.model || d.model_guess || '').trim();
      const company = String(d.company || d.firma || '').trim();
      const plate = String(d.plate || d.plaka || '').trim();
      const year = (exifInfo && exifInfo.oldestYear) || (d.year ? Number(d.year) : null);

      this.aiMeta = { brand, model, company, plate, year };

      if (!brand && !model && !company && !plate) {
        this.aiStatus = 'no_match';
        m.redraw();
        return;
      }

      await this.routeByMeta(this.aiMeta, runId);
    } catch (err) {
      if (runId !== this._aiRunId) return;
      this.aiStatus = 'error';
      m.redraw();
    }
  }

  /**
   * Kullanıcı AttributeModal'da marka/modeli onayladığında veya düzelttiğinde çağrılır.
   * Düzeltilen marka/modele göre tartışmayı anında günceller.
   */
  async onKunyeConfirmed(meta) {
    if (!meta || (!meta.brand && !meta.model && !meta.company && !meta.plate)) return;
    const prev = this.aiMeta || {};
    const changed =
      String(meta.brand || '').toLocaleLowerCase('tr') !== String(prev.brand || '').toLocaleLowerCase('tr') ||
      String(meta.model || '').toLocaleLowerCase('tr') !== String(prev.model || '').toLocaleLowerCase('tr');

    this.aiMeta = {
      brand: meta.brand || prev.brand || '',
      model: meta.model || prev.model || '',
      company: meta.company || prev.company || '',
      plate: meta.plate || prev.plate || '',
      year: meta.year || prev.year || null,
    };

    if (changed || !this.selectedDiscussion) {
      const runId = ++this._aiRunId;
      await this.routeByMeta(this.aiMeta, runId);
    }
  }

  async routeByMeta(meta, runId) {
    this.aiStatus = 'routing';
    m.redraw();

    let apiUrl = app.forum.attribute('apiUrl');
    if (window.location.protocol === 'https:' && apiUrl.startsWith('http:')) {
      apiUrl = apiUrl.replace(/^http:/, 'https:');
    }

    const routeRes = await app.request({
      method: 'POST',
      url: apiUrl + '/framio-assistant/route',
      body: meta,
    }).catch(() => null);

    if (runId !== this._aiRunId) return;

    const list = Array.isArray(routeRes && routeRes.suggestions) ? routeRes.suggestions : [];
    this.suggestions = list;

    if (list.length > 0) {
      this.aiStatus = 'matched';
      await this.selectDiscussionById(list[0].discussion_id, list[0]);
    } else {
      this.aiStatus = 'no_match';
    }
    m.redraw();
  }

  extractModelTags(discussion) {
    if (!discussion || typeof discussion.tags !== 'function') return [];
    const list = discussion.tags();
    if (!Array.isArray(list)) return [];
    const sorted = [...list].sort((a, b) => {
      const aChild = a && typeof a.isChild === 'function' && a.isChild() ? 1 : 0;
      const bChild = b && typeof b.isChild === 'function' && b.isChild() ? 1 : 0;
      return aChild - bChild;
    });
    return sorted
      .filter((t) => t && typeof t.name === 'function')
      .map((t) => ({ name: t.name(), is_child: typeof t.isChild === 'function' ? t.isChild() : false }));
  }

  formatTagPath(tags, discussionTitle = '') {
    if (!Array.isArray(tags) || tags.length === 0) return '';
    const titleLower = String(discussionTitle || '').trim().toLocaleLowerCase('tr');
    // Tartışma adıyla birebir aynı olan alt etiketi tekrarlamadan kategori yolunu göster
    const filtered = tags.filter((t) => {
      const n = String((t && t.name) || '').trim();
      return n && n.toLocaleLowerCase('tr') !== titleLower;
    });
    const use = filtered.length > 0 ? filtered : tags;
    return use.map((t) => t.name).join(' › ');
  }

  async selectDiscussionById(discussionId, fallbackInfo = null) {
    if (!discussionId) return;
    try {
      const discussion = await app.store.find('discussions', String(discussionId));
      this.selectedDiscussion = discussion;
      this.attrs.discussion = discussion;
      this.selectedTags =
        (fallbackInfo && Array.isArray(fallbackInfo.tags) && fallbackInfo.tags.length > 0)
          ? fallbackInfo.tags
          : this.extractModelTags(discussion);
      this.pickerOpen = false;
      m.redraw();
    } catch (e) {
      if (fallbackInfo) {
        app.alerts.show({ type: 'error' }, 'Tartışma yüklenemedi: ' + (fallbackInfo.title || discussionId));
      }
    }
  }

  selectDiscussionModel(discussion) {
    this.selectedDiscussion = discussion;
    this.attrs.discussion = discussion;
    this.selectedTags = this.extractModelTags(discussion);
    this.pickerOpen = false;
    m.redraw();
  }

  onSearchInput(val) {
    this.searchQuery = val;
    if (this._searchTimer) clearTimeout(this._searchTimer);

    const q = val.trim();
    if (q.length < 2) {
      this.searchResults = [];
      this.searchLoading = false;
      m.redraw();
      return;
    }

    this.searchLoading = true;
    m.redraw();

    this._searchTimer = setTimeout(() => {
      app.store
        .find('discussions', {
          filter: { q },
          page: { limit: 8 },
        })
        .then((results) => {
          this.searchResults = Array.isArray(results) ? results : [];
          this.searchLoading = false;
          m.redraw();
        })
        .catch(() => {
          this.searchResults = [];
          this.searchLoading = false;
          m.redraw();
        });
    }, 250);
  }

  /** Yeni tasarım: "Yeni konu" penceresiyle aynı düzen. Üstte kategori yolu, altında seçilen konu (görünüm: custom-homepage compose.less) */
  modernHeader() {
    const chosen = this.selectedDiscussion;
    const path = chosen ? this.formatTagPath(this.selectedTags, chosen.title()) : '';
    const busy = this.aiStatus === 'analyzing' || this.aiStatus === 'routing';
    const status = busy
      ? this.aiStatus === 'analyzing' ? 'Fotoğraf okunuyor' : 'Uygun konu aranıyor'
      : chosen
      ? path
      : this.aiStatus === 'no_match' || this.aiStatus === 'error'
      ? 'Fotoğrafa uygun konu bulunamadı, kendiniz seçin'
      : 'Fotoğraf ekleyince uygun konu kendiliğinden seçilir';
    const others = this.suggestions.filter((s) => !chosen || String(s.discussion_id) !== String(chosen.id())).slice(0, 3);
    const typed = this.searchQuery.trim().length >= 2;
    const rows = typed
      ? this.searchResults.map((d) => ({ id: d.id(), title: d.title(), path: this.formatTagPath(this.extractModelTags(d), d.title()), count: d.commentCount(), pick: () => this.selectDiscussionModel(d) }))
      : this.suggestions.map((s) => ({ id: s.discussion_id, title: s.title, path: this.formatTagPath(s.tags, s.title), pick: () => this.selectDiscussionById(s.discussion_id, s) }));
    const toggle = (e) => {
      e.stopPropagation();
      this.pickerOpen = !this.pickerOpen;
    };

    return (
      <div className="Compose-quick QuickShare-pickerWrap">
        <div className="Compose-quickPath">
          <i className={busy ? 'fas fa-spinner fa-spin' : chosen ? 'fas fa-comments' : 'fas fa-magic'} aria-hidden="true"></i>
          <span>{status}</span>
          {this.attrs.framioPostAs && this.attrs.framioPostAs.username ? (
            <small>@{this.attrs.framioPostAs.username} adına</small>
          ) : chosen && !busy && this.aiStatus === 'matched' ? (
            <small>Fotoğraftan seçildi</small>
          ) : null}
        </div>
        <button type="button" className={'Compose-quickTitle' + (chosen ? '' : ' is-empty')} aria-expanded={String(this.pickerOpen)} onclick={toggle}>
          <span>{chosen ? chosen.title() : 'Konu seç'}</span>
        </button>
        {others.length && chosen ? (
          <div className="Compose-quickOthers">
            <span>Bunlar da olabilir</span>
            {others.map((s) => (
              <button type="button" title={this.formatTagPath(s.tags, s.title)} onclick={() => this.selectDiscussionById(s.discussion_id, s)}>
                {s.title}
              </button>
            ))}
          </div>
        ) : null}
        {this.pickerOpen ? (
          <div className="Compose-quickPicker">
            <label>
              <i className={this.searchLoading ? 'fas fa-spinner fa-spin' : 'fas fa-search'} aria-hidden="true"></i>
              <input
                type="text"
                aria-label="Konu ara"
                placeholder="Konu ara"
                value={this.searchQuery}
                oninput={(e) => this.onSearchInput(e.target.value)}
                onkeydown={(e) => {
                  if (e.key === 'Enter' && rows.length && !this.searchLoading) rows[0].pick();
                  else if (e.key === 'Escape') this.pickerOpen = false;
                  else {
                    e.redraw = false;
                    return;
                  }
                  e.preventDefault();
                  e.stopPropagation();
                }}
                oncreate={(vnode) => vnode.dom.focus()}
              />
            </label>
            <div className="Compose-quickRows">
              {rows.length ? (
                rows.map((r) => (
                  <button type="button" onclick={r.pick}>
                    <span>
                      <strong>{r.title}</strong>
                      <small>{r.path}</small>
                    </span>
                    {r.count ? <small>{r.count.toLocaleString('tr-TR')} mesaj</small> : null}
                  </button>
                ))
              ) : (
                <p>{typed ? (this.searchLoading ? 'Aranıyor' : 'Bu adda konu yok. Marka ya da modelle arayın.') : 'Marka, model ya da konu adı yazın.'}</p>
              )}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  headerItems() {
    const items = super.headerItems();
    if (isNewDesign()) {
      items.add('quick', this.modernHeader(), 100);
      return items;
    }
    const isBusy = this.aiStatus === 'analyzing' || this.aiStatus === 'routing';
    const currentId = this.selectedDiscussion ? String(this.selectedDiscussion.id()) : null;

    items.add(
      'title',
      <div className="QuickShare-header">
        <div className="QuickShare-pickerWrap">
          <div className="QuickShare-mainRow">
            <span className="QuickShare-badgeIcon">
              {isBusy ? <Icon name="fas fa-spinner fa-spin" /> : <Icon name="fas fa-share-nodes" />}
            </span>

            {this.selectedDiscussion ? (
              <div className="QuickShare-selected">
                <span className="QuickShare-selectedTitle" title={this.selectedDiscussion.title()}>
                  {this.aiStatus === 'matched' && (
                    <span className="QuickShare-aiTag" title="Yapay zeka tarafından seçildi">
                      <Icon name="fas fa-wand-magic-sparkles" /> AI
                    </span>
                  )}
                  <span className="QuickShare-selectedName">{this.selectedDiscussion.title()}</span>
                  {this.formatTagPath(this.selectedTags, this.selectedDiscussion.title()) && (
                    <span className="QuickShare-selectedPath">
                      {this.formatTagPath(this.selectedTags, this.selectedDiscussion.title())}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className="Button Button--link QuickShare-changeBtn"
                  onclick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.pickerOpen = !this.pickerOpen;
                    m.redraw();
                  }}
                >
                  Değiştir
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="Button Button--link QuickShare-selectBtn"
                onclick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  this.pickerOpen = !this.pickerOpen;
                  m.redraw();
                }}
              >
                {this.aiStatus === 'analyzing'
                  ? 'Yapay zeka fotoğrafı okuyor...'
                  : this.aiStatus === 'routing'
                  ? 'Uygun tartışma bulunuyor...'
                  : this.aiStatus === 'no_match'
                  ? 'Eşleşme bulunamadı — Tartışma Seç'
                  : 'Tartışma Seç (veya fotoğraf yükleyin)'}
              </button>
            )}
          </div>

          {this.suggestions.length > 1 && (
            <div className="QuickShare-suggestions">
              <span className="QuickShare-sugLabel">Öneriler:</span>
              {this.suggestions.slice(0, 4).map((sug) => {
                const isActive = currentId && String(sug.discussion_id) === currentId;
                const path = this.formatTagPath(sug.tags, sug.title);
                return (
                  <button
                    type="button"
                    key={sug.discussion_id}
                    className={`QuickShare-sugChip ${isActive ? 'is-active' : ''}`}
                    title={path ? `${sug.title} (${path})` : sug.title}
                    onclick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      this.selectDiscussionById(sug.discussion_id, sug);
                    }}
                  >
                    <span className="QuickShare-sugTitle">{sug.title}</span>
                    {path && <span className="QuickShare-sugPath">{path}</span>}
                  </button>
                );
              })}
            </div>
          )}

          {this.pickerOpen && (
            <div
              className="QuickShare-dropdown"
              onclick={(e) => e.stopPropagation()}
            >
              <div className="QuickShare-searchBox">
                <Icon name="fas fa-search" />
                <input
                  type="text"
                  className="FormControl"
                  placeholder="Tartışma ara..."
                  value={this.searchQuery}
                  oninput={(e) => this.onSearchInput(e.target.value)}
                  oncreate={(vnode) => vnode.dom.focus()}
                />
              </div>

              <div className="QuickShare-dropdownList">
                {this.searchLoading && (
                  <div className="QuickShare-dropdownEmpty">
                    <Icon name="fas fa-spinner fa-spin" /> Aranıyor...
                  </div>
                )}

                {!this.searchLoading && this.searchQuery.trim().length >= 2 && (
                  this.searchResults.length > 0 ? (
                    this.searchResults.map((disc) => {
                      const path = this.formatTagPath(this.extractModelTags(disc), disc.title());
                      return (
                        <button
                          type="button"
                          key={disc.id()}
                          className={`QuickShare-dropdownItem ${currentId === String(disc.id()) ? 'is-active' : ''}`}
                          onclick={() => this.selectDiscussionModel(disc)}
                        >
                          <span className="QuickShare-itemTitle">{disc.title()}</span>
                          {path && <span className="QuickShare-itemPath">{path}</span>}
                        </button>
                      );
                    })
                  ) : (
                    <div className="QuickShare-dropdownEmpty">Sonuç bulunamadı.</div>
                  )
                )}

                {!this.searchLoading && this.searchQuery.trim().length < 2 && this.suggestions.length > 0 && (
                  <div>
                    <div className="QuickShare-dropdownGroupTitle">AI Önerileri</div>
                    {this.suggestions.map((sug) => {
                      const path = this.formatTagPath(sug.tags, sug.title);
                      return (
                        <button
                          type="button"
                          key={sug.discussion_id}
                          className={`QuickShare-dropdownItem ${currentId === String(sug.discussion_id) ? 'is-active' : ''}`}
                          onclick={() => this.selectDiscussionById(sug.discussion_id, sug)}
                        >
                          <span className="QuickShare-itemTitle">{sug.title}</span>
                          {path && <span className="QuickShare-itemPath">{path}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}

                {!this.searchLoading && this.searchQuery.trim().length < 2 && this.suggestions.length === 0 && (
                  <div className="QuickShare-dropdownEmpty">
                    Tartışma aramak için en az 2 harf yazın veya fotoğraf yükleyin.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>,
      100
    );

    return items;
  }

  data() {
    const data = {
      content: this.composer.fields.content(),
      relationships: {
        discussion: this.selectedDiscussion,
      },
    };
    if (this.attrs.framioPostAs) {
      // Pencere üyenin kendisini verir, sunucu kimliğini bekler
      data.framioPostAs = Number(this.attrs.framioPostAs.id || this.attrs.framioPostAs);
    }
    return data;
  }

  onsubmit() {
    if (!this.selectedDiscussion) {
      app.alerts.show({ type: 'error' }, 'Lütfen önce bir tartışma seçin veya fotoğraf yükleyin.');
      this.pickerOpen = true;
      m.redraw();
      return;
    }

    // Zaman seçildiyse şimdi paylaşılmaz (content eklentisi, drafts)
    if (this.composer.framioPlan) return this.composer.submitPlan();

    const discussion = this.selectedDiscussion;
    this.loading = true;
    m.redraw();

    const data = this.data();

    app.store
      .createRecord('posts')
      .save(data)
      .then((post) => {
        // AI analizinden gelen araç bilgisini seçilen tartışmayla eşleştirerek öğret
        if (this.aiMeta && (this.aiMeta.brand || this.aiMeta.model || this.aiMeta.company)) {
          let apiUrl = app.forum.attribute('apiUrl');
          if (window.location.protocol === 'https:' && apiUrl.startsWith('http:')) {
            apiUrl = apiUrl.replace(/^http:/, 'https:');
          }
          app.request({
            method: 'POST',
            url: apiUrl + '/framio-assistant/learn',
            body: {
              ...this.aiMeta,
              discussion_id: Number(discussion.id()),
            },
          }).catch(() => {});
        }

        // loading açıkken kapanır: content eklentisi paylaşılan içeriğin taslağını buna bakarak siler
        this.composer.hide();
        app.alerts.show({ type: 'success' }, 'Yanıtınız paylaşıldı: ' + discussion.title());
        m.route.set(app.route.post(post));
      })
      .catch(() => {
        this.loading = false;
        m.redraw();
      });
  }
  }

  cachedClass = QuickShareComposer;
  return cachedClass;
}
