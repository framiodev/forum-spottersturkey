import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import app from 'flarum/forum/app';
import GroupedAccountCards from './GroupedAccountCards';
import ForumFeedPickerModal from './ForumFeedPickerModal';
import ShareModal from './ShareModal';
import StoryModal from './StoryModal';
import WatermarkModal from '../../../../../upload-exif/js/src/forum/components/WatermarkModal';
import { openSocialOAuthPopup } from '../utils/oauthPopup';

export default class UserShareModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    this.post = this.attrs.post || null;
    this.canBrandShare = !!this.attrs.canBrandShare;
    this.canStory = !!this.attrs.canStory;

    // 1. Görseller (maks. 20)
    const initialImages = Array.isArray(this.attrs.images) ? this.attrs.images.slice(0, 20) : [];
    this.images = initialImages;
    this.selectedImages = new Set(initialImages);

    // 2. Hesaplar
    this.accounts = [];
    this.selectedAccountIds = new Set();
    this.loadingAccounts = true;

    // 3. Sekmeli Metin Editörü (Ortak / Facebook / Instagram / Threads)
    this.activeCaptionTab = 'common';
    this.captionCommon = this.extractInitialCaption();
    this.platformCaptions = { facebook: '', instagram: '', threads: '' };
    this.aiLoading = false;

    // 4. Gelişmiş Seçenekler & Zamanlama Akordeonu (varsayılan kapalı)
    this.advancedOpen = false;
    this.collaboratorsInput = '';
    this.userTagsInput = '';
    this.locationId = '';
    this.scheduleEnabled = false;
    this.scheduleDateTime = '';

    this.publishing = false;
    this.loadAccounts();
  }

  className() {
    return 'FramioSocial-CompactModal Modal--large';
  }

  title() {
    return (
      <div className="FramioSocial-ModalTitleBar">
        <span>Sosyal Medyada Paylaş</span>
        {(this.canBrandShare || this.canStory) && (
          <div className="FramioSocial-TopSegment" onclick={(e) => e.stopPropagation()}>
            <button type="button" className="is-active">
              Kişisel
            </button>
            {this.canBrandShare && (
              <button
                type="button"
                onclick={() => app.modal.show(ShareModal, { post: this.post, images: this.images, canGoBack: false })}
              >
                Marka
              </button>
            )}
            {this.canStory && (
              <button
                type="button"
                onclick={() => app.modal.show(StoryModal, { post: this.post, images: this.images, imageUrl: this.images[0], canGoBack: false })}
              >
                Hikaye
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  extractInitialCaption() {
    if (!this.post) return '';
    try {
      const discussion = this.post.discussion && this.post.discussion();
      const title = discussion && discussion.title ? discussion.title() : '';
      const html = this.post.contentHtml ? this.post.contentHtml() : '';
      const div = document.createElement('div');
      div.innerHTML = html;
      const text = (div.textContent || div.innerText || '').trim().replace(/\s+\n/g, '\n').trim();
      if (title && text && !text.startsWith(title)) {
        return `${title}\n\n${text}`.slice(0, 2000);
      }
      return (text || title || '').slice(0, 2000);
    } catch (e) {
      return '';
    }
  }

  loadAccounts() {
    this.loadingAccounts = true;
    app.request({
      method: 'GET',
      url: app.forum.attribute('apiUrl') + '/framio-social/user/accounts',
    }).then((res) => {
      this.accounts = (res && res.accounts) || [];
      const defaults = this.accounts.filter((a) => a.is_default).map((a) => a.id);
      if (defaults.length > 0 && this.selectedAccountIds.size === 0) {
        this.selectedAccountIds = new Set(defaults);
      }
      this.loadingAccounts = false;
      m.redraw();
    }).catch(() => {
      this.loadingAccounts = false;
      m.redraw();
    });
  }

  handleAiSuggest() {
    this.aiLoading = true;
    m.redraw();
    const discussion = this.post && this.post.discussion ? this.post.discussion() : null;
    app.request({
      method: 'POST',
      url: app.forum.attribute('apiUrl') + '/framio/social-share/ai-generate',
      body: {
        title: discussion && discussion.title ? discussion.title() : '',
        content: this.captionCommon,
        images: Array.from(this.selectedImages),
      },
    }).then((res) => {
      this.aiLoading = false;
      if (res) {
        if (res.caption) this.captionCommon = res.caption;
        if (res.facebook) this.platformCaptions.facebook = res.facebook;
        if (res.instagram) this.platformCaptions.instagram = res.instagram;
        if (res.threads) this.platformCaptions.threads = res.threads;
        app.alerts.show({ type: 'success' }, 'AI metin önerisi hazırlandı.');
      }
      m.redraw();
    }).catch(() => {
      this.aiLoading = false;
      app.alerts.show({ type: 'error' }, 'AI metin önerisi alınamadı.');
      m.redraw();
    });
  }

  openForumPicker() {
    app.modal.show(ForumFeedPickerModal, {
      onSelect: (pickedUrls) => {
        (pickedUrls || []).forEach((u) => {
          if (this.images.length < 20 && !this.images.includes(u)) {
            this.images.push(u);
            this.selectedImages.add(u);
          }
        });
        m.redraw();
      },
    });
  }

  openLocalUpload(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    e.target.value = '';
    app.modal.show(WatermarkModal, {
      file,
      onComplete: (watermarkedFile) => {
        const formData = new FormData();
        formData.append('file', watermarkedFile || file);
        app.request({
          method: 'POST',
          url: app.forum.attribute('apiUrl') + '/framio/social-share/upload-watermarked',
          body: formData,
          serialize: (raw) => raw,
        }).then((res) => {
          const url = res && (res.url || res.image_url);
          if (url && this.images.length < 20) {
            this.images.push(url);
            this.selectedImages.add(url);
            m.redraw();
          }
        });
      },
    });
  }

  handlePublish() {
    if (this.selectedAccountIds.size === 0) {
      app.alerts.show({ type: 'error' }, 'Lütfen en az bir sosyal medya hesabı seçin.');
      return;
    }

    const collaborators = this.collaboratorsInput
      .split(/[,\s]+/)
      .map((s) => s.replace(/^@/, '').trim())
      .filter(Boolean)
      .slice(0, 3);

    const userTags = this.userTagsInput
      .split(/[,\s]+/)
      .map((s) => s.replace(/^@/, '').trim())
      .filter(Boolean)
      .map((username) => ({ username, x: 0.5, y: 0.5 }));

    this.publishing = true;
    m.redraw();

    app.request({
      method: 'POST',
      url: app.forum.attribute('apiUrl') + '/framio-social/user/publish',
      body: {
        post_id: this.post ? this.post.id() : null,
        account_ids: Array.from(this.selectedAccountIds),
        caption: this.captionCommon,
        platform_captions: this.platformCaptions,
        image_urls: Array.from(this.selectedImages),
        collaborators,
        user_tags: userTags,
        location_id: this.locationId.trim() || null,
        schedule_time: this.scheduleEnabled && this.scheduleDateTime ? this.scheduleDateTime : null,
      },
    }).then((res) => {
      this.publishing = false;
      if (res && res.success) {
        const msg = res.queued
          ? `Gönderi ${res.scheduled_at} için kuyruğa alındı.`
          : `${(res.results || []).length} hesapta başarıyla paylaşıldı.`;
        app.alerts.show({ type: 'success' }, msg);
        this.hide();
      } else {
        const errs = (res && res.errors && res.errors.join(' | ')) || 'Paylaşım başarısız.';
        app.alerts.show({ type: 'error' }, errs);
      }
      m.redraw();
    }).catch((err) => {
      this.publishing = false;
      const msg = (err && err.response && err.response.errors && err.response.errors.join(' | ')) || 'Paylaşım sırasında hata oluştu.';
      app.alerts.show({ type: 'error' }, msg);
      m.redraw();
    });
  }

  content() {
    const hasMeta = !!app.forum.attribute('framio-social-share.meta_app_id');
    const hasThreads = !!app.forum.attribute('framio-social-share.threads_app_id');

    const tabs = [
      { id: 'common', label: 'Ortak', hasCustom: false },
      { id: 'facebook', label: 'FB', hasCustom: !!this.platformCaptions.facebook.trim() },
      { id: 'instagram', label: 'IG', hasCustom: !!this.platformCaptions.instagram.trim() },
      { id: 'threads', label: 'Threads', hasCustom: !!this.platformCaptions.threads.trim() },
    ];

    const currentCaption = this.activeCaptionTab === 'common'
      ? this.captionCommon
      : this.platformCaptions[this.activeCaptionTab];

    const activeBadges = [];
    if (this.collaboratorsInput.trim()) activeBadges.push('Collab');
    if (this.userTagsInput.trim()) activeBadges.push('Etiket');
    if (this.locationId.trim()) activeBadges.push('Konum');
    if (this.scheduleEnabled && this.scheduleDateTime) activeBadges.push('Zamanlı');

    return (
      <div className="Modal-body FramioSocial-CompactBody">
        <div className="FramioSocial-TwoCol">
          {/* SOL SÜTUN: Hesaplar + Kompakt Görsel Şeridi */}
          <div className="FramioSocial-ColLeft">
            <div className="FramioSocial-Section">
              <div className="FramioSocial-SectionHeader">
                <h4>1. Hesaplar</h4>
                <div className="FramioSocial-MiniConnect">
                  {hasMeta && (
                    <button
                      type="button"
                      className="Button FramioSocial-MetaBtn"
                      title="Meta (FB & IG) Bağla"
                      onclick={() => openSocialOAuthPopup('meta', () => this.loadAccounts())}
                    >
                      <i className="fab fa-facebook" /> + Meta
                    </button>
                  )}
                  {hasThreads && (
                    <button
                      type="button"
                      className="Button FramioSocial-ThreadsBtn"
                      title="Threads Bağla"
                      onclick={() => openSocialOAuthPopup('threads', () => this.loadAccounts())}
                    >
                      <i className="fas fa-at" /> + Threads
                    </button>
                  )}
                </div>
              </div>

              {this.loadingAccounts ? (
                <div className="FramioSocial-Loading">Hesaplar yükleniyor...</div>
              ) : (
                <GroupedAccountCards
                  accounts={this.accounts}
                  selectable={true}
                  manageable={true}
                  selectedIds={this.selectedAccountIds}
                  onSelectionChange={(next) => { this.selectedAccountIds = next; }}
                  onToggleDefault={(acc) => {
                    app.request({
                      method: 'PATCH',
                      url: app.forum.attribute('apiUrl') + `/framio-social/user/accounts/${acc.id}/default`,
                    }).then((res) => {
                      if (res && res.account) {
                        acc.is_default = res.account.is_default;
                        m.redraw();
                      }
                    });
                  }}
                  onDelete={(acc) => {
                    if (!confirm(`"${acc.account_name}" hesabını kaldırmak istiyor musunuz?`)) return;
                    app.request({
                      method: 'DELETE',
                      url: app.forum.attribute('apiUrl') + `/framio-social/user/accounts/${acc.id}`,
                    }).then(() => {
                      this.accounts = this.accounts.filter((a) => a.id !== acc.id);
                      this.selectedAccountIds.delete(acc.id);
                      m.redraw();
                    });
                  }}
                  onReorder={(ids) => {
                    app.request({
                      method: 'POST',
                      url: app.forum.attribute('apiUrl') + '/framio-social/user/accounts/reorder',
                      body: { ordered_ids: ids },
                    }).then((res) => {
                      if (res && res.accounts) {
                        this.accounts = res.accounts;
                        m.redraw();
                      }
                    });
                  }}
                />
              )}
            </div>

            <div className="FramioSocial-Section">
              <div className="FramioSocial-SectionHeader">
                <h4>2. Görseller ({this.selectedImages.size}/20)</h4>
                <div className="FramioSocial-MiniConnect">
                  <button type="button" className="Button" onclick={() => this.openForumPicker()}>
                    <i className="fas fa-images" /> + Forum
                  </button>
                  <label className="Button" style={{ margin: 0, cursor: 'pointer' }}>
                    <i className="fas fa-upload" /> + Cihaz
                    <input type="file" accept="image/*" style={{ display: 'none' }} onchange={(e) => this.openLocalUpload(e)} />
                  </label>
                </div>
              </div>

              <div className="FramioSocial-ImageStrip">
                {this.images.map((url) => {
                  const checked = this.selectedImages.has(url);
                  return (
                    <div
                      className={`FramioSocial-Thumb ${checked ? 'is-selected' : ''}`}
                      onclick={() => {
                        if (checked) this.selectedImages.delete(url);
                        else if (this.selectedImages.size < 20) this.selectedImages.add(url);
                      }}
                    >
                      <img src={url} alt="" />
                      <span className="FramioSocial-ImageCheck">{checked ? '✓' : ''}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* SAĞ SÜTUN: Sekmeli Metin Editörü + Daraltılabilir Gelişmiş Seçenekler */}
          <div className="FramioSocial-ColRight">
            <div className="FramioSocial-Section">
              <div className="FramioSocial-SectionHeader">
                <h4>3. Gönderi Metni</h4>
                <Button className="Button FramioSocial-AiBtn" icon="fas fa-magic" loading={this.aiLoading} onclick={() => this.handleAiSuggest()}>
                  AI Öner
                </Button>
              </div>
              <div className="FramioSocial-CaptionTabs">
                {tabs.map((t) => (
                  <button
                    type="button"
                    className={`FramioSocial-CaptionTab ${this.activeCaptionTab === t.id ? 'is-active' : ''}`}
                    onclick={() => { this.activeCaptionTab = t.id; }}
                  >
                    {t.label}
                    {t.hasCustom && <span className="FramioSocial-GreenDot" title="Özel metin girildi" />}
                  </button>
                ))}
              </div>
              <textarea
                className="FormControl FramioSocial-CaptionInput"
                rows="6"
                placeholder={this.activeCaptionTab === 'common' ? 'Ortak gönderi metni...' : `${this.activeCaptionTab} için özel metin (boşsa ortak metin kullanılır)...`}
                value={currentCaption}
                oninput={(e) => {
                  if (this.activeCaptionTab === 'common') this.captionCommon = e.target.value;
                  else this.platformCaptions[this.activeCaptionTab] = e.target.value;
                }}
              />
            </div>

            {/* Gelişmiş Seçenekler & Zamanlama Akordeonu */}
            <div className={`FramioSocial-Accordion ${this.advancedOpen ? 'is-open' : ''}`}>
              <button
                type="button"
                className="FramioSocial-AccordionTrigger"
                onclick={() => { this.advancedOpen = !this.advancedOpen; }}
              >
                <span>
                  <i className="fas fa-sliders-h" /> Gelişmiş Seçenekler & Zamanlama
                  {activeBadges.map((b) => (
                    <span className="FramioSocial-MiniBadge">{b}</span>
                  ))}
                </span>
                <span className={`FramioSocial-Chevron ${this.advancedOpen ? 'is-open' : ''}`}>▾</span>
              </button>

              {this.advancedOpen && (
                <div className="FramioSocial-AccordionBody">
                  <div className="FramioSocial-AdvancedGrid">
                    <div className="Form-group">
                      <label>IG Collab (maks. 3)</label>
                      <input
                        className="FormControl"
                        placeholder="@spottersturkey"
                        value={this.collaboratorsInput}
                        oninput={(e) => { this.collaboratorsInput = e.target.value; }}
                      />
                    </div>
                    <div className="Form-group">
                      <label>IG Kullanıcı Etiketi</label>
                      <input
                        className="FormControl"
                        placeholder="@kullanici1"
                        value={this.userTagsInput}
                        oninput={(e) => { this.userTagsInput = e.target.value; }}
                      />
                    </div>
                    <div className="Form-group">
                      <label>Konum ID (Place / Location)</label>
                      <input
                        className="FormControl"
                        placeholder="106078429431815"
                        value={this.locationId}
                        oninput={(e) => { this.locationId = e.target.value; }}
                      />
                    </div>
                    <div className="Form-group">
                      <label className="FramioSocial-CheckLabel">
                        <input
                          type="checkbox"
                          checked={this.scheduleEnabled}
                          onchange={(e) => { this.scheduleEnabled = e.target.checked; }}
                        />
                        <span>İleri Tarihe Zamanla</span>
                      </label>
                      {this.scheduleEnabled && (
                        <input
                          type="datetime-local"
                          className="FormControl"
                          style={{ marginTop: '4px' }}
                          value={this.scheduleDateTime}
                          oninput={(e) => { this.scheduleDateTime = e.target.value; }}
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sabit Alt Aksiyon Barı */}
        <div className="FramioSocial-StickyFooter">
          <span className="FramioSocial-FooterSummary">
            {this.selectedAccountIds.size} hesap seçili · {this.scheduleEnabled && this.scheduleDateTime ? 'Zamanlı' : 'Anlık paylaşım'}
          </span>
          <div className="FramioSocial-FooterBtns">
            <Button className="Button" onclick={() => this.hide()}>
              İptal
            </Button>
            <Button
              className="Button Button--primary"
              icon={this.scheduleEnabled ? 'fas fa-clock' : 'fas fa-paper-plane'}
              loading={this.publishing}
              onclick={() => this.handlePublish()}
            >
              {this.scheduleEnabled ? 'Kuyruğa Ekle' : 'Paylaş'}
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
