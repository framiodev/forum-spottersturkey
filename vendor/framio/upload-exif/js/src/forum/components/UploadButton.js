import Component from 'flarum/common/Component';
import Icon from 'flarum/common/components/Icon';
import app from 'flarum/forum/app';
import Tooltip from 'flarum/common/components/Tooltip';
import WatermarkModal from './WatermarkModal';
import AttributeModal, { prefetchAi } from './AttributeModal';
import InfoModal from './InfoModal';
import EraRedirectModal from './EraRedirectModal';
import ArchivePickerModal, { hasArchiveSources } from './ArchivePickerModal';
import { findArchiveExifInfo } from '../utils/exifYear';
import PhotoDeskModal from './PhotoDeskModal';
import { isModernView } from '../utils/modernView';
import { askSource, loadSources, pickFromArchive } from '../utils/photoSource';

export default class UploadButton extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.loading = false;
    this.progressPercent = 0;
    this.fileProgresses = [];
    this.isHoveringCancel = false;
    this.session = null;
    if (this.attrs.editor) this.attrs.editor._framioUploadBtn = this;
    loadSources();
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.consumePendingArchiveUpload();
  }

  onupdate(vnode) {
    super.onupdate(vnode);
    this.consumePendingArchiveUpload();
  }

  consumePendingArchiveUpload() {
    const pending = window.__framioPendingUpload;
    if (!pending || !Array.isArray(pending.fileList) || !pending.fileList.length) return;
    const activeId = this.getActiveReplyDiscussionId();
    if (pending.discussionId && activeId && String(activeId) !== String(pending.discussionId)) return;

    window.__framioPendingUpload = null;
    setTimeout(() => {
      this.continueClassicUpload(pending.fileList, pending.discussionId || activeId);
    }, 80);
  }

  /** Kaynak sorulur; anchor: menünün yanında açılacağı düğme (yazma penceresindeki "Fotoğraf ekle" de buradan açar) */
  choose(anchor) {
    if (this.loading) return;
    const input = this.element.querySelector('input');
    askSource(anchor || this.element, {
      device: () => {
        this.armPickerWait(input);
        input.click();
      },
      archive: () => pickFromArchive((files) => this.process({ target: { files, value: '' } })),
    });
  }

  renderSubmitProgress() {
    const gradient = `linear-gradient(to right, #d4edda ${this.progressPercent}%, #f0f0f0 ${this.progressPercent}%)`;

    return (
      <button
        className="Button spotter-upload-progress-btn hasIcon"
        type="button"
        style={{
          background: this.isHoveringCancel ? '#f8d7da' : gradient,
          color: this.isHoveringCancel ? '#721c24' : '#555',
          border: '1px solid #ddd',
          transition: 'none',
          width: '120px',
          minWidth: '120px',
          flexShrink: 0,
          justifyContent: 'center',
          whiteSpace: 'nowrap',
          fontVariantNumeric: 'tabular-nums',
        }}
        onmouseenter={() => {
          this.isHoveringCancel = true;
          m.redraw();
        }}
        onmouseleave={() => {
          this.isHoveringCancel = false;
          m.redraw();
        }}
        onclick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (this.session) this.cancelUploads(this.session, false);
        }}
      >
        {this.isHoveringCancel ? <Icon name="fas fa-times" /> : <Icon name="fas fa-spinner fa-spin" />}
        <span className="Button-label">
          {this.isHoveringCancel ? 'İptal Et' : (this.progressPercent === 100 ? 'İşleniyor' : `%${this.progressPercent}`)}
        </span>
      </button>
    );
  }

  view() {
    const buttonClasses = ['Button', 'spotter-upload-button', 'hasIcon', 'Button--link', 'Button--icon'].join(' ');
    return (
      <Tooltip text={this.loading ? 'Yükleniyor...' : 'Fotoğraf Yükle'}> 
        <button className={buttonClasses} type="button" disabled={this.loading} onclick={(e) => {
            // Gizli dosya seçicinin kendi tıklaması da düğmeye ulaşır
            if (e.target.tagName !== 'INPUT') this.choose(e.currentTarget);
        }}>
            <Icon name="fas fa-camera" />
            <span className="Button-label">{document.documentElement.classList.contains('St-New') ? 'Fotoğraf ekle' : 'Fotoğraf Yükle'}</span>
            <input type="file" multiple accept="image/*" style="display:none" onchange={this.process.bind(this)} />
        </button>
      </Tooltip>
    );
  }

  prefetchTaxonomy(overrideDiscussionId = null) {
    let discussionId = overrideDiscussionId || null;
    if (!discussionId && app.composer && app.composer.body && app.composer.body.attrs && app.composer.body.attrs.discussion) {
        discussionId = app.composer.body.attrs.discussion.id();
    }
    if (!discussionId && !window.__framioActiveQuickShare && app.current && typeof app.current.get === 'function') {
        const discussion = app.current.get('discussion');
        if (discussion) discussionId = discussion.id();
    }
    if (!discussionId && !window.__framioActiveQuickShare) {
        const match = window.location.pathname.match(/\/d\/(\d+)/);
        if (match) discussionId = match[1];
    }
    
    const key = discussionId ? String(discussionId) : 'global';
    window.__framioTaxonomyCache = window.__framioTaxonomyCache || {};
    
    if (!window.__framioTaxonomyCache[key]) {
        const params = discussionId ? { discussion_id: discussionId } : {};
        app.request({
            method: 'GET',
            url: app.forum.attribute('apiUrl') + '/framio-media/taxonomy',
            params
        }).then(res => {
            window.__framioTaxonomyCache[key] = res.data || [];
        }).catch(() => {});
    }
  }

  getActiveReplyDiscussionId() {
    const bodyAttrs = app.composer && app.composer.body && app.composer.body.attrs;
    // Mevcut bir gönderiyi düzenlerken (EditPostComposer) başlık yönlendirmesi yapılmaz
    if (bodyAttrs && bodyAttrs.post) return null;
    if (bodyAttrs && bodyAttrs.discussion && typeof bodyAttrs.discussion.id === 'function') {
        return String(bodyAttrs.discussion.id());
    }
    return null;
  }

  async process(e) {
    const fileList = Array.from(e.target.files);
    if (fileList.length === 0) return;
    fileList.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    e.target.value = '';

    this._redirectedToArchive = false;

    const discussionId = this.getActiveReplyDiscussionId();
    const eraGuardEnabled = app.forum && app.forum.attribute('framioEraGuardEnabled') !== false;

    if (eraGuardEnabled && discussionId) {
        try {
            const archiveInfo = await findArchiveExifInfo(fileList);
            if (archiveInfo && archiveInfo.oldestYear) {
                let apiUrl = app.forum.attribute('apiUrl');
                if (window.location.protocol === 'https:' && apiUrl.startsWith('http:')) {
                    apiUrl = apiUrl.replace(/^http:/, 'https:');
                }
                const check = await app.request({
                    method: 'GET',
                    url: apiUrl + '/framio-media/check-era',
                    params: {
                        discussion_id: discussionId,
                        year: archiveInfo.oldestYear,
                    },
                }).catch(() => null);

                if (check && check.mismatch) {
                    if (this._hideOverlay) this._hideOverlay();
                    app.modal.show(EraRedirectModal, {
                        data: check,
                        archiveInfo,
                        onSelectArchive: (target) => this.switchDiscussionAndContinue(target, fileList),
                        onContinueCurrent: () => this.continueClassicUpload(fileList, discussionId),
                    });
                    return;
                }
            }
        } catch (err) {
            // Hata durumunda kullanıcıyı engellemeden klasik akıştan devam et
        }
    }

    this.continueClassicUpload(fileList, discussionId);
  }

  async switchDiscussionAndContinue(target, fileList) {
    try {
        const draftText = (app.composer && app.composer.fields && typeof app.composer.fields.content === 'function')
            ? app.composer.fields.content()
            : '';
        // Flarum 2'de ReplyComposer lazy-load olduğu için mevcut açık composer'ın sınıfını doğrudan al
        const ReplyComposerClass =
            (app.composer && app.composer.body && app.composer.body.componentClass) ||
            (window.flarum && window.flarum.reg && window.flarum.reg.get('core', 'forum/components/ReplyComposer'));

        const targetDiscussion = await app.store.find('discussions', target.id);

        // Yüklemeyi yeni açılacak ReplyComposer içindeki aktif UploadButton devralsın
        window.__framioPendingUpload = {
            discussionId: String(targetDiscussion.id()),
            fileList,
        };

        // Yeni Arşiv başlığına geç, rota geçişinden sonra yanıt penceresini o başlık için aç
        m.route.set(app.route.discussion(targetDiscussion));
        await new Promise((resolve) => setTimeout(resolve, 80));

        // Taslak da yazıyla birlikte yeni konuya geçer; eskisi ortada kalmaz (süren kayıt önce biter)
        await Promise.resolve(app.composer.draftRequest).catch(() => null);
        const draft = app.composer.draft && app.composer.draft.exists ? app.composer.draft : undefined;

        app.composer.clear();
        // Yeni pencere sıfırdan kurulsun: yoksa eski bileşen ekranda kalır, taslak ona bağlanmaz
        m.redraw.sync();
        await app.composer.load(ReplyComposerClass, {
            user: app.session.user,
            discussion: targetDiscussion,
            draft,
        });
        app.composer.show();

        if (draftText && app.composer.fields && typeof app.composer.fields.content === 'function') {
            app.composer.fields.content(draftText);
        }
        m.redraw();

        app.alerts.show({ type: 'success' }, 'Arşiv başlığına geçildi: ' + targetDiscussion.title());
    } catch (err) {
        window.__framioPendingUpload = null;
        app.alerts.show({ type: 'error' }, 'Seçilen arşiv başlığı açılamadı, mevcut başlıkta devam ediliyor.');
        this.continueClassicUpload(fileList, this.getActiveReplyDiscussionId());
    }
  }

  continueClassicUpload(fileList, discussionId = null) {
    this.prefetchTaxonomy(discussionId);
    // Framio AI künyeyi kullanıcı imza seçerken okumaya başlar (ilk fotoğraf)
    // Fotoğraf seçildiği an başlar; küçültme artık hafif (768 px'te çözülür), böylece künye ekranına gelmeden sonuç hazır olur
    const aiPromise = prefetchAi(fileList[0]);
    if (window.__framioActiveQuickShare && typeof window.__framioActiveQuickShare.onPhotoSelected === 'function') {
        window.__framioActiveQuickShare.onPhotoSelected(fileList[0], aiPromise);
    } else if (aiPromise && app.composer && app.composer.body && !this.getActiveReplyDiscussionId()) {
        // "Yeni paylaşım" ekranında da mevcut uygun tartışma varsa kullanıcıya tek tıkla geçiş öner
        aiPromise.then(async (ai) => {
            const d = (ai && ai.data) || {};
            if (!d.brand && !d.model && !d.plate) return;
            try {
                const r = await app.request({
                    method: 'POST',
                    url: app.forum.attribute('apiUrl') + '/framio-assistant/route',
                    body: { plate: d.plate || '', brand: d.brand || '', model: d.model || '', company: d.company || '', year: d.year ? Number(d.year) : null },
                    errorHandler: () => {},
                });
                const top = r && r.suggestions && r.suggestions[0];
                if (top && top.discussion_id) {
                    const old = document.getElementById('framio-topic-hint-banner');
                    if (old) old.remove();
                    const bar = document.createElement('div');
                    bar.id = 'framio-topic-hint-banner';
                    bar.style.cssText = 'position:fixed;bottom:64px;left:12px;right:12px;z-index:99999;background:#8b0c1a;color:#fff;padding:10px 14px;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13px;font-weight:600;';
                    bar.innerHTML = `<span>Uygun tartışma: <u>${String(top.title).replace(/</g, '&lt;')}</u></span><div style="display:flex;gap:6px;flex-shrink:0;"><button type="button" data-go="1" style="background:#fff;border:0;color:#8b0c1a;border-radius:8px;padding:5px 10px;cursor:pointer;font-weight:700;">O tartışmaya geç</button><button type="button" data-close="1" style="background:rgba(255,255,255,.2);border:0;color:#fff;border-radius:8px;padding:5px 8px;cursor:pointer;">×</button></div>`;
                    bar.querySelector('[data-close]').onclick = () => bar.remove();
                    bar.querySelector('[data-go]').onclick = async () => {
                        const saved = app.composer && app.composer.fields && app.composer.fields.content ? app.composer.fields.content() : '';
                        bar.remove();
                        try {
                            const disc = await app.store.find('discussions', String(top.discussion_id));
                            await app.composer.load(() => import('flarum/forum/components/ReplyComposer'), { user: app.session.user, discussion: disc });
                            app.composer.show();
                            if (saved && app.composer.fields && app.composer.fields.content) {
                                app.composer.fields.content(saved);
                            }
                            m.redraw();
                        } catch (e) {}
                    };
                    document.body.appendChild(bar);
                    setTimeout(() => bar.remove(), 30000);
                }
            } catch (e) {}
        }).catch(() => {});
    }

    // Fotoğraflar çözülüp imza penceresi açılana kadar kullanıcıya geri bildirim ver
    this.showPrepareOverlay(fileList.length);

    if (isModernView()) return this.openPhotoDesk(fileList);

    app.modal.show(WatermarkModal, {
        files: fileList,
        onconfirm: (result) => this.maybePromptTargetWatermark(result.files || fileList, result)
    });
  }

  /**
   * Yeni tasarım: imza ve künye tek pencerede. Yükleme pencere onaylanınca başlar, metin yükleme bitince
   * editöre eklenir (eski akıştaki finishProcess).
   */
  openPhotoDesk(fileList) {
    const session = { fileList, completedUploads: [], isCancelled: false };
    const finish = (text, customData, infos) => {
        const result = session.result;
        this.attachCustomDataToSession(session, customData);
        this.maybePromptTargetWatermark(result.files, result, () => {
            const uploadPromise = this.beginUpload(result.files, result, session);
            this.finishProcess(uploadPromise, text, infos && infos.length ? infos : null);
        });
    };
    app.modal.show(PhotoDeskModal, {
        files: fileList,
        session,
        onsubmit: finish,
        onskip: (customData, infos) => finish(null, customData, infos),
    });
  }

  /**
   * Otonom Ortak Paylaşım açıksa ve hedef sitede >1 imza varsa (örn. Spotters Turkey),
   * kaynak sitenin imza modalından hemen sonra hedef sitenin kendi imza modalını birebir açar.
   */
  maybePromptTargetWatermark(files, sourceResult, next = () => this.startUpload(files, sourceResult)) {
    window.__framioAutoTargetWmSelections = null;
    const user = app.session && app.session.user;
    const prefs = (user && user.preferences && user.preferences()) || {};
    const adminPrompt = app.forum.attribute('framioCrosspostPromptTargetWmModal') !== false;
    const userPrompt = prefs.crosspostPromptTargetWm !== false;
    const autoNodes = Array.isArray(prefs.crosspostAutoNodes) ? prefs.crosspostAutoNodes.map(String).filter(Boolean) : [];

    if (!user || !window.flarum || !flarum.extensions || !flarum.extensions['framio-network-crosspost'] || !prefs.crosspostAutoEnabled || !adminPrompt || !userPrompt || !autoNodes.length) {
        next();
        return;
    }

    const apiUrl = app.forum.attribute('apiUrl');
    Promise.all(
        autoNodes.map((nid) =>
            app.request({
                method: 'GET',
                url: apiUrl + '/framio/crosspost/target-data?action=watermarks&node_id=' + encodeURIComponent(nid),
            }).then((res) => ({ nodeId: nid, res })).catch(() => null)
        )
    ).then((responses) => {
        const multi = (responses || []).find((item) => {
            const list = item && item.res && (item.res.watermarks || item.res.templates);
            return Array.isArray(list) && list.length > 1;
        });

        if (!multi) {
            next();
            return;
        }

        const rawList = multi.res.watermarks || multi.res.templates || [];
        const targetWatermarks = rawList.map((w) => ({
            ...w,
            id: w.id || w.filename || w.file || w.name,
            filename: w.filename || w.file || w.id,
            name: w.name || w.label || w.filename || w.id,
            url: w.url || w.preview_url || '',
            type: w.type || w.orientation || 'landscape',
        }));

        // Kaynak modal kapandıktan hemen sonra hedef site imza modalını aç
        setTimeout(() => {
            app.modal.show(isModernView() ? PhotoDeskModal : WatermarkModal, {
                only: 'signature',
                confirmLabel: 'Devam et',
                files,
                customTitle: isModernView() ? 'Diğer sitedeki imza' : 'Hedef Site İmza Seçimi',
                customWatermarks: targetWatermarks,
                onconfirm: (targetRes) => {
                    window.__framioAutoTargetWmSelections = (targetRes && targetRes.selections) || [];
                    next();
                },
            });
        }, 120);
    }).catch(() => {
        next();
    });
  }

  /** Seçimden imza penceresi görünene kadar dönen bir "hazırlanıyor" katmanı (en çok 20 sn). */
  showPrepareOverlay(count, text, maxMs) {
    const existing = document.querySelector('.UA-PrepareOverlay');
    if (existing) {
        // Dosya geldi: "alınıyor" yazısı "hazırlanıyor" olsun
        const s = existing.querySelector('span:last-child');
        if (s && !text) s.textContent = count > 1 ? count + ' fotoğraf hazırlanıyor…' : 'Fotoğraf hazırlanıyor…';
        return;
    }
    const el = document.createElement('div');
    el.className = 'UA-PrepareOverlay';
    el.setAttribute('role', 'status');
    const label = text || (count > 1 ? count + ' fotoğraf hazırlanıyor…' : 'Fotoğraf hazırlanıyor…');
    el.innerHTML = '<div class="UA-PrepareOverlay-box"><span class="UA-PrepareOverlay-spin"></span><span></span></div>';
    el.querySelector('span:last-child').textContent = label;
    document.body.appendChild(el);

    let done = false;
    const remove = () => {
        if (done) return;
        done = true;
        clearInterval(poll);
        clearTimeout(limit);
        el.remove();
        if (this._hideOverlay === remove) this._hideOverlay = null;
    };
    this._hideOverlay = remove;
    // Takılırsa dokununca kapanır
    el.addEventListener('click', remove);
    const poll = setInterval(() => {
        if (document.querySelector('.WatermarkModal, .PhotoDesk')) remove();
    }, 150);
    const limit = setTimeout(remove, maxMs || 20000);
  }

  /**
   * Telefonda galeriden fotoğraf seçilince tarayıcı dosyayı (özellikle bulut/büyük fotoğrafı) alırken
   * sayfaya hiçbir şey bildirmez; "change" olayı saniyelerce geç gelir. Seçici kapanıp sayfaya dönülünce
   * (odak geri gelince) "alınıyor" katmanını hemen göster; iptal edilirse / dosya gelirse kaldır.
   */
  armPickerWait(input) {
    if (this._pickerArmed) return;
    this._pickerArmed = true;
    let picked = false;
    let timer = null;
    const cleanup = () => {
        this._pickerArmed = false;
        clearTimeout(timer);
        window.removeEventListener('focus', onReturn);
        document.removeEventListener('visibilitychange', onReturn);
        input.removeEventListener('change', onChange);
        input.removeEventListener('cancel', onCancel);
    };
    const onChange = () => { picked = true; cleanup(); };
    const onCancel = () => { cleanup(); if (this._hideOverlay) this._hideOverlay(); };
    const onReturn = () => {
        if (document.visibilityState === 'hidden') return;
        clearTimeout(timer);
        // İptal olayı geliyorsa önce o işlensin; gelmezse katman gösterilir (en çok 12 sn, dokununca kapanır)
        timer = setTimeout(() => {
            if (!picked) this.showPrepareOverlay(1, 'Fotoğraf alınıyor…', 12000);
        }, 350);
    };
    input.addEventListener('change', onChange);
    input.addEventListener('cancel', onCancel);
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
  }

  startUpload(fileList, result) {
    const session = {};
    this.openAttributeModal(this.beginUpload(fileList, result, session), null, session);
  }

  /** Arka planda yüklemeyi başlatır; `session` verilen nesnenin içinde kurulur */
  beginUpload(fileList, result, session) {
    // "Üye adına paylaş": düzenleyici o üye adına gönderir (konu veya yanıt)
    if (result && result.postAs && app.composer && app.composer.body && app.composer.body.attrs) {
        app.composer.body.attrs.framioPostAs = result.postAs;
    }

    this.loading = true;
    this.progressPercent = 0;
    this.fileProgresses = new Array(fileList.length).fill(0);
    this.isHoveringCancel = false;
    m.redraw();
    
    Object.assign(session, {
        abortController: new AbortController(),
        completedUploads: [],
        fileList: fileList,
        result: result,
        isCancelled: false
    });
    
    this.session = session;

    return this.performBackgroundUpload(fileList, result, session);
  }

  // --- NAVİGASYON FONKSİYONLARI (Modallar arası geçiş) ---

  openAttributeModal(uploadPromise, initialData, session) {
      app.modal.show(AttributeModal, {
        initialValues: initialData,
        files: session.fileList,
        session: session,
        oncancel: () => {
            this.cancelUploads(session, false);
        },
        ongoback: () => {
            this.cancelUploads(session, true);
        },
        onsubmit: (attributeText, customData) => {
            if(!session.isCancelled) {
                this.attachCustomDataToSession(session, customData);
                this.finishProcess(uploadPromise, attributeText, null);
            }
        },
        onskip: (customData) => {
            if(!session.isCancelled) {
                this.attachCustomDataToSession(session, customData);
                this.finishProcess(uploadPromise, null, null);
            }
        },
        onInfo: (attributeText, rawData) => {
            if(!session.isCancelled) this.openInfoModal(uploadPromise, attributeText, rawData, session);
        }
    });
  }

  attachCustomDataToSession(session, customData) {
      if (!session || !customData) return;
      session.customMusic = customData.music || null;
      session.customGps = customData.gps || null;
      session.customPerPhoto = customData.perPhoto || null;
  }

  openInfoModal(uploadPromise, attributeText, rawData, session) {
      app.modal.show(InfoModal, {
          files: session.fileList,
          initial: session.infoEntries || null,
          onsubmit: (infoText) => {
              if(!session.isCancelled) {
                  this.attachCustomDataToSession(session, { music: rawData?.customMusic, gps: rawData?.customGps, perPhoto: rawData?.customPerPhoto });
                  this.finishProcess(uploadPromise, attributeText, infoText);
              }
          },
          onback: (entries) => {
              // Künye ekranına dönüp tekrar gelince yazılan Info'lar kaybolmasın
              session.infoEntries = entries || null;
              this.openAttributeModal(uploadPromise, rawData, session);
          }
      });
  }

  cancelUploads(session, goBack) {
      session.isCancelled = true;
      session.abortController.abort();
      this.loading = false;
      m.redraw();
      
      app.alerts.show({ type: 'info' }, 'Yükleme işlemi iptal ediliyor, lütfen bekleyin...');

      const deletePromises = session.completedUploads.map(bbcode => {
          const match = bbcode.match(/id=(\d+)/);
          if (match && match[1]) {
              return app.request({
                  method: 'DELETE',
                  url: app.forum.attribute('apiUrl') + '/framio-media/image/' + match[1]
              }).catch(e => console.warn('Silme hatası:', e));
          }
          return Promise.resolve();
      });

      Promise.all(deletePromises).then(() => {
          app.alerts.show({ type: 'success' }, 'İşlem iptal edildi.');
          if (goBack) {
              app.modal.show(WatermarkModal, {
                  files: session.fileList,
                  onconfirm: (res) => this.startUpload(res.files || session.fileList, res)
              });
          }
      });
  }

  // --- SONUÇLANDIRMA VE EDİTÖRE BASMA ---

  finishProcess(uploadPromise, attributeText, infoText) {
      // Künye metninden görsel alt metni: ilk iki satır ("Firma | Plaka - Marka Model")
      const altFromKunye = (text) => {
          const parts = [...String(text || '').matchAll(/\*\*(.*?)\*\*/g)].map(m => m[1].trim());
          return parts.slice(0, 2).join(' - ');
      };
      const withAlt = (code, text) => {
          const alt = altFromKunye(text);
          return alt ? code.replace(/alt="([^"]*)"/g, `alt="${alt.replace(/"/g, '&quot;')}"`) : code;
      };

      uploadPromise.then(validCodes => {
          // Künye ekranında fotoğraflar yeniden sıralandıysa: yüklemeler ilk sıraya göre tamamlandı,
          // gönderide kullanıcının belirlediği sıra uygulanır (künye / Info / müzik dizileri zaten yeni sırada)
          const s = this.session;
          if (s && Array.isArray(s.order) && Array.isArray(s.codesByIndex) && !s._orderApplied) {
              const original = s.codesByIndex;
              s.codesByIndex = s.order.map(o => original[o] || null);
              s._orderApplied = true;
              validCodes = s.codesByIndex.filter(Boolean);
          }

          if (validCodes.length > 0) {
              let textToInsert;

              // Info: dizi (yeni: gönderi geneli + fotoğrafa özel) ya da eski düz metin
              const infos = Array.isArray(infoText) ? infoText : (infoText && infoText.trim() ? [{ scope: 'all', photos: [], formatted: infoText }] : []);
              const photoInfos = infos.filter(x => x.scope === 'photos' && x.photos && x.photos.length);
              const lastPhotoOf = (x) => Math.max(...x.photos);
              infoText = infos.filter(x => x.scope !== 'photos').map(x => x.formatted).join('\n>\n');

              if (Array.isArray(attributeText)) {
                  // BİRDEN ÇOK AÇIKLAMA: her görselin hemen altında kendi künyesi;
                  // fotoğrafa özel Info, seçilen fotoğraflardan sonuncusunun ardından
                  const byIndex = (this.session && this.session.codesByIndex) || validCodes;
                  const blocks = [];
                  byIndex.forEach((code, i) => {
                      if (!code) return;
                      const kunye = attributeText[i];
                      let block = withAlt(code, kunye) + (kunye ? '\n' + kunye : '');
                      photoInfos.filter(x => lastPhotoOf(x) === i).forEach(x => { block += '\n\n' + x.formatted; });
                      blocks.push(block);
                  });
                  validCodes = byIndex.filter(Boolean);
                  textToInsert = blocks.join('\n\n');
              } else {
                  // TEK AÇIKLAMA: tüm görseller, ardından ortak künye
                  if (attributeText) validCodes = validCodes.map(code => withAlt(code, attributeText));
                  textToInsert = validCodes.join('\n');
                  if (attributeText) textToInsert += '\n' + attributeText;
                  // Fotoğrafa özel Info'lar künyenin ardından, fotoğraf numarasıyla
                  photoInfos.forEach(x => { textToInsert += '\n\n' + x.formatted; });
              }

              // 2. Gönderi geneli Info (eski biçim: Meraklısına Info + T R I V I A)
              if (infoText && infoText.trim() !== '') {
                  // Önce Başlık: > **Meraklısına Info**
                  // Sonra bir boş satır (yine > ile başlayan)
                  textToInsert += '\n\n> **Meraklısına Info**\n>\n';

                  // İçeriği satırlara böl
                  const lines = infoText.split('\n');
                  
                  // Her satırın başına > işareti ve bir boşluk ekle
                  const quotedLines = lines.map(line => `> ${line}`);
                  
                  // Satırları birleştir ve ana metne ekle
                  textToInsert += quotedLines.join('\n') + '\n';
              } else {
                  // Info yoksa sadece alt satıra geç
                  textToInsert += '\n';
              }

              // Editöre yapıştır (arşiv başlığına geçildiyse yeni açılan ReplyComposer editörünü kullan)
              if (this._redirectedToArchive && app.composer && app.composer.editor && typeof app.composer.editor.insertAtCursor === 'function') {
                  app.composer.editor.insertAtCursor(textToInsert);
              } else if (this.attrs.editor && typeof this.attrs.editor.insertAtCursor === 'function') {
                  this.attrs.editor.insertAtCursor(textToInsert);
              } else if (app.composer && app.composer.editor) {
                  app.composer.editor.insertAtCursor(textToInsert);
              }

              // Ağa aktarma: gönderi yayımlanınca crosspostOnPublish (index.js) uygular
              const cp = this.session && this.session.crosspost;
              if (cp && cp.mode === 'payload' && cp.payload) {
                  window.__framioCrosspostIntent = {
                      mode: 'payload',
                      payload: cp.payload,
                      imageIds: validCodes.map(c => (c.match(/id="?(\d+)/) || [])[1]).filter(Boolean),
                      // Yükleme sırasına göre görsel kimlikleri (seçilmeyen görsellerin eşlenmesi için)
                      imageIdsByIndex: ((this.session && this.session.codesByIndex) || validCodes).map(c => (c && (c.match(/id="?(\d+)/) || [])[1]) || null),
                      at: Date.now(),
                  };
              }

              // Eğer müzik, GPS veya Künye çekim yeri varsa, yüklenen görsellerin custom-data verisini güncelle
              // Fotoğrafa özel müzik/konum (Birden Çok) varsa her görsel kendi değerini alır
              const kunyeSourceText = String(attributeText || textToInsert || '');
              const locMatch = kunyeSourceText.match(/(?:Çekim\s*Yeri|Şehir|Konum)\s*[:\-]\s*([^\r\n|*]+)/i)
                  || kunyeSourceText.match(/(?:^|\n)\s*[•\-\*]?\s*([^\r\n\/|•]{2,60}?)\s*\/\s*(?:'?\d{2}|(?:19|20)\d{2})\b/i);
              // Önce session.locationName (detaylı: "AŞTİ - Ankara"), yoksa künyedeki şehir
              const fallbackLocationName = (this.session && this.session.locationName) || (locMatch && locMatch[1] ? locMatch[1].replace(/^\*+|\*+$/g, '').trim() : '') || '';
              // Künyeler ayrıysa her fotoğrafın yeri kendi künyesindekidir
              const ownPlaces = Array.isArray(attributeText) && this.session ? this.session.locationNames : null;
              const placeOf = (i) => (ownPlaces ? ownPlaces[i] || '' : fallbackLocationName);
              const perPhoto = this.session && this.session.customPerPhoto;
              const customTargets = perPhoto
                  ? (this.session.codesByIndex || validCodes).map((code, i) => ({ code, ...(perPhoto[i] || {}), locationName: placeOf(i) })).filter(t => t.code && (t.music || t.gps || t.locationName))
                  : (this.session && (this.session.customMusic || this.session.customGps || fallbackLocationName) ? ((this.session && this.session.codesByIndex) || validCodes).map((code, i) => ({ code, music: this.session.customMusic, gps: this.session.customGps, locationName: placeOf(i) })).filter(t => t.code) : []);
              if (customTargets.length) {
                  
                  customTargets.forEach(({ code, music: customMusic, gps: customGps, locationName }) => {
                      const idMatch = code.match(/id=(\d+)/);
                      if (idMatch && idMatch[1]) {
                          const imageId = idMatch[1];
                          let apiUrl = app.forum.attribute('apiUrl');
                          if (window.location.protocol === 'https:' && apiUrl.startsWith('http:')) apiUrl = apiUrl.replace(/^http:/, 'https:');

                          app.request({
                              method: 'PATCH',
                              url: apiUrl + '/framio-media/image/' + imageId + '/custom-data',
                              body: {
                                  custom_music: customMusic || null,
                                  custom_gps: customGps || null,
                                  location_name: locationName || null
                              }
                          }).catch(err => {
                              console.warn('Görsel #' + imageId + ' özelleştirme verisi kaydedilemedi:', err);
                          });
                      }
                  });
              }
          } else { 
              app.alerts.show({ type: 'error' }, 'Yükleme başarısız oldu.'); 
          }
      }).catch(err => { 
          console.error(err); 
          app.alerts.show({ type: 'error' }, 'Bir hata oluştu.'); 
      }).finally(() => { 
          this.loading = false; 
          m.redraw(); 
      });
  }

  // --- ARKA PLAN YÜKLEME İŞLEMLERİ ---

  performBackgroundUpload(fileList, result, session) {
    const selections = result.selections || [];
    const targetUsername = result.targetUsername || '';
    const targetWatermarkType = result.targetWatermarkType || '';
    const customFileNames = result.customFileNames || [];

    // Paylaşımlı sunucu aynı anda çok sayıda ağır yüklemeyi (filigran + bulut + AI + crosspost) 503 ile reddedebiliyor:
    // fotoğraflar sırayla (1'er) gider, başarısız olan 2 kez daha denenir.
    const CONCURRENCY = 1;
    const results = new Array(fileList.length).fill(null);
    const uploadOne = (index, attempt = 0) => {
        const file = fileList[index];
        let watermarkType = selections[index] || 'none';
        if (watermarkType === 'admin_override') watermarkType = 'none';
        const customName = customFileNames[index] || '';

        return this.uploadFile(file, watermarkType, targetUsername, targetWatermarkType, customName, session, index)
            .then(bbcode => {
                if (!bbcode && !session.isCancelled && attempt < 2) {
                    this.fileProgresses[index] = 0;
                    return new Promise(r => setTimeout(r, 1500 * (attempt + 1))).then(() => uploadOne(index, attempt + 1));
                }
                if (bbcode && !session.isCancelled) {
                    session.completedUploads.push(bbcode);
                }
                return bbcode;
            })
            .catch(err => {
                if (err.message === 'AbortError') console.log('Yükleme iptal edildi:', file.name);
                return null;
            });
    };

    let next = 0;
    const worker = () => {
        if (session.isCancelled || next >= fileList.length) return Promise.resolve();
        const index = next++;
        return uploadOne(index).then(code => {
            results[index] = code;
            return worker();
        });
    };
    const workers = Array.from({ length: Math.min(CONCURRENCY, fileList.length) }, worker);

    return Promise.all(workers).then(() => {
        // Fotoğraf sırasıyla (başarısızlar null): çoklu açıklamada künye ↔ görsel eşlemesi kaymasın
        session.codesByIndex = results;
        const failed = results.filter(code => code === null).length;
        if (failed && !session.isCancelled) {
            app.alerts.show({ type: 'error' }, `${failed} fotoğraf yüklenemedi (sunucu yanıt vermedi). Lütfen bu fotoğrafları tekrar yükleyin.`);
        }
        return results.filter(code => code !== null);
    });
  }

  uploadFile(file, watermarkType, targetUsername, targetWatermarkType, customName, session, index) {
    return new Promise((resolve, reject) => {
        const data = new FormData();
        data.append('spotter_image', file);
        data.append('watermark_type', watermarkType);
        
        if (customName) data.append('custom_filename', customName);
        if (targetUsername) {
            data.append('target_username', targetUsername);
            if (targetWatermarkType) data.append('target_watermark_type', targetWatermarkType);
        }

        let apiUrl = app.forum.attribute('apiUrl');
        if (window.location.protocol === 'https:' && apiUrl.startsWith('http:')) apiUrl = apiUrl.replace(/^http:/, 'https:');

        const xhr = new XMLHttpRequest();
        xhr.open('POST', apiUrl + '/framio-media/upload');
        xhr.setRequestHeader('X-CSRF-Token', app.session.csrfToken);

        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) {
                const percent = Math.round((e.loaded / e.total) * 100);
                this.fileProgresses[index] = percent;
                
                // Calculate total progress across all files
                const totalPercent = Math.round(this.fileProgresses.reduce((a,b)=>a+b, 0) / this.fileProgresses.length);
                this.progressPercent = totalPercent;
                m.redraw();
            }
        };

        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                try {
                    const response = JSON.parse(xhr.responseText);
                    resolve(response.bbcode);
                } catch(err) {
                    console.warn('Yanıt ayrıştırma hatası:', err);
                    resolve(null);
                }
            } else {
                console.warn('Sunucu hatası:', xhr.status);
                resolve(null);
            }
        };

        xhr.onerror = () => {
            console.warn('XHR Hatası');
            resolve(null);
        };
        
        // Handle abort
        const abortHandler = () => {
            xhr.abort();
            reject(new Error('AbortError'));
        };
        
        session.abortController.signal.addEventListener('abort', abortHandler);

        xhr.onloadend = () => {
            session.abortController.signal.removeEventListener('abort', abortHandler);
        };

        xhr.send(data);
    });
  }
}
