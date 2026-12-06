import app from 'flarum/admin/app';
import ExtensionPage from 'flarum/admin/components/ExtensionPage';
import Button from 'flarum/common/components/Button';
import Switch from 'flarum/common/components/Switch';
import saveSettings from 'flarum/admin/utils/saveSettings';

const SLOTS = [
  { key: 'homepage_after_hero', label: 'Ana Sayfa — Hero Altı (Leaderboard)', defaultFormat: 'horizontal', defaultHeight: 90 },
  { key: 'homepage_before_gallery', label: 'Ana Sayfa — Galeri Üstü (In-Feed)', defaultFormat: 'auto', defaultHeight: 100 },
  { key: 'discussion_list_top', label: 'Tartışma Listesi (/all) — Üst Alan', defaultFormat: 'horizontal', defaultHeight: 90 },
  { key: 'discussion_list_infeed', label: 'Tartışma Listesi (/all) — Liste İçi', defaultFormat: 'fluid', defaultHeight: 95 },
  { key: 'post_stream_after_op', label: 'Konu İçi (/d/*) — İlk Gönderi (OP) Altı', defaultFormat: 'auto', defaultHeight: 110 },
  { key: 'post_stream_infeed', label: 'Konu İçi (/d/*) — Gönderiler Arası', defaultFormat: 'auto', defaultHeight: 110 },
  { key: 'discussion_sidebar', label: 'Konu İçi (/d/*) — Sağ Scrubber Altı', defaultFormat: 'rectangle', defaultHeight: 180 },
  { key: 'footer_above', label: 'Footer Üstü (Genel)', defaultFormat: 'horizontal', defaultHeight: 90 },
];

export default class AdsSettingsPage extends ExtensionPage {
  oninit(vnode) {
    super.oninit(vnode);
    this.loading = false;

    const s = app.data.settings || {};
    this.enabled = s['framio-ads.enabled'] === '1' || s['framio-ads.enabled'] === true;
    this.publisherId = s['framio-ads.publisher_id'] || '';
    this.guestsOnly = s['framio-ads.guests_only'] === '1' || s['framio-ads.guests_only'] === true;
    this.showLabel = s['framio-ads.show_label'] !== '0';
    this.excludedTags = s['framio-ads.excluded_tags'] || '';
    this.discussionListInterval = Number(s['framio-ads.discussion_list_interval']) || 6;
    this.postStreamInterval = Number(s['framio-ads.post_stream_interval']) || 4;
    this.adsTxt = s['framio-ads.ads_txt'] || '';
    this.footerEnabled = s['framio-ads.footer_enabled'] !== '0';
    this.footerCopyright = s['framio-ads.footer_copyright'] || '';
    this.footerLinksJson = s['framio-ads.footer_links_json'] || '[]';

    try {
      this.slots = JSON.parse(s['framio-ads.slots_json'] || '{}') || {};
    } catch (e) {
      this.slots = {};
    }
  }

  getSlot(key, def) {
    if (!this.slots[key]) {
      this.slots[key] = {
        enabled: false,
        adSlot: '',
        customHtml: '',
        format: def.defaultFormat,
        device: 'all',
        minHeight: def.defaultHeight,
      };
    }
    return this.slots[key];
  }

  save(e) {
    e.preventDefault();
    this.loading = true;

    saveSettings({
      'framio-ads.enabled': this.enabled ? '1' : '0',
      'framio-ads.publisher_id': this.publisherId.trim(),
      'framio-ads.guests_only': this.guestsOnly ? '1' : '0',
      'framio-ads.show_label': this.showLabel ? '1' : '0',
      'framio-ads.excluded_tags': this.excludedTags.trim(),
      'framio-ads.discussion_list_interval': String(this.discussionListInterval),
      'framio-ads.post_stream_interval': String(this.postStreamInterval),
      'framio-ads.ads_txt': this.adsTxt.trim(),
      'framio-ads.footer_enabled': this.footerEnabled ? '1' : '0',
      'framio-ads.footer_copyright': this.footerCopyright.trim(),
      'framio-ads.footer_links_json': this.footerLinksJson.trim() || '[]',
      'framio-ads.slots_json': JSON.stringify(this.slots),
    })
      .then(() => {
        app.alerts.show({ type: 'success' }, app.translator.trans('framio-ads.admin.settings.saved_toast'));
      })
      .finally(() => {
        this.loading = false;
        m.redraw();
      });
  }

  content() {
    return (
      <div className="ExtensionPage-settings FramioAdsSettings">
        <div className="container">
          <form onsubmit={this.save.bind(this)}>
            <h2>{app.translator.trans('framio-ads.admin.settings.title')}</h2>

            <div className="Form-group">
              <Switch state={this.enabled} onchange={(v) => (this.enabled = v)}>
                {app.translator.trans('framio-ads.admin.settings.enabled')}
              </Switch>
              <p className="helpText">{app.translator.trans('framio-ads.admin.settings.enabled_help')}</p>
            </div>

            <div className="Form-group">
              <label>{app.translator.trans('framio-ads.admin.settings.publisher_id')}</label>
              <input
                className="FormControl"
                type="text"
                placeholder={app.translator.trans('framio-ads.admin.settings.publisher_id_placeholder')}
                value={this.publisherId}
                oninput={(e) => (this.publisherId = e.target.value)}
              />
            </div>

            <div className="Form-group">
              <Switch state={this.guestsOnly} onchange={(v) => (this.guestsOnly = v)}>
                {app.translator.trans('framio-ads.admin.settings.guests_only')}
              </Switch>
              <p className="helpText">{app.translator.trans('framio-ads.admin.settings.guests_only_help')}</p>
            </div>

            <div className="Form-group">
              <Switch state={this.showLabel} onchange={(v) => (this.showLabel = v)}>
                {app.translator.trans('framio-ads.admin.settings.show_label')}
              </Switch>
            </div>

            <div className="FramioAdsSettings-grid2">
              <div className="Form-group">
                <label>{app.translator.trans('framio-ads.admin.settings.discussion_list_interval')}</label>
                <input
                  className="FormControl"
                  type="number"
                  min="2"
                  max="30"
                  value={this.discussionListInterval}
                  oninput={(e) => (this.discussionListInterval = Number(e.target.value) || 6)}
                />
              </div>
              <div className="Form-group">
                <label>{app.translator.trans('framio-ads.admin.settings.post_stream_interval')}</label>
                <input
                  className="FormControl"
                  type="number"
                  min="2"
                  max="30"
                  value={this.postStreamInterval}
                  oninput={(e) => (this.postStreamInterval = Number(e.target.value) || 4)}
                />
              </div>
            </div>

            <div className="Form-group">
              <label>{app.translator.trans('framio-ads.admin.settings.excluded_tags')}</label>
              <input
                className="FormControl"
                type="text"
                placeholder="duyurular, kurallar"
                value={this.excludedTags}
                oninput={(e) => (this.excludedTags = e.target.value)}
              />
              <p className="helpText">{app.translator.trans('framio-ads.admin.settings.excluded_tags_help')}</p>
            </div>

            <div className="Form-group">
              <label>{app.translator.trans('framio-ads.admin.settings.ads_txt')}</label>
              <textarea
                className="FormControl"
                rows="3"
                placeholder="google.com, pub-8204341863643665, DIRECT, f08c47fec0942fa0"
                value={this.adsTxt}
                oninput={(e) => (this.adsTxt = e.target.value)}
              />
              <p className="helpText">{app.translator.trans('framio-ads.admin.settings.ads_txt_help')}</p>
            </div>

            <hr />
            <h3>Footer & Yasal Bağlantılar</h3>

            <div className="Form-group">
              <Switch state={this.footerEnabled} onchange={(v) => (this.footerEnabled = v)}>
                Footer Alanını Göster
              </Switch>
            </div>

            <div className="Form-group">
              <label>Footer Telif Metni</label>
              <input
                className="FormControl"
                type="text"
                placeholder="© 2026 Forum Adı. Tüm hakları saklıdır."
                value={this.footerCopyright}
                oninput={(e) => (this.footerCopyright = e.target.value)}
              />
            </div>

            <div className="Form-group">
              <label>Footer Bağlantıları (JSON — php flarum framio-ads:seed-legal-pages otomatik doldurur)</label>
              <textarea
                className="FormControl"
                rows="3"
                value={this.footerLinksJson}
                oninput={(e) => (this.footerLinksJson = e.target.value)}
              />
            </div>

            <hr />
            <h3>{app.translator.trans('framio-ads.admin.settings.slots_heading')}</h3>

            <div className="FramioAdsSettings-slots">
              {SLOTS.map((def) => {
                const slot = this.getSlot(def.key, def);
                return (
                  <div className="FramioAdsSettings-slotCard" key={def.key}>
                    <div className="FramioAdsSettings-slotHeader">
                      <Switch state={Boolean(slot.enabled)} onchange={(v) => (slot.enabled = v)}>
                        <strong>{def.label}</strong>
                      </Switch>
                      <code>{def.key}</code>
                    </div>

                    {slot.enabled && (
                      <div className="FramioAdsSettings-slotBody">
                        <div className="FramioAdsSettings-grid3">
                          <div className="Form-group">
                            <label>AdSense Slot ID (data-ad-slot)</label>
                            <input
                              className="FormControl"
                              type="text"
                              placeholder="1234567890"
                              value={slot.adSlot || ''}
                              oninput={(e) => (slot.adSlot = e.target.value)}
                            />
                          </div>
                          <div className="Form-group">
                            <label>Görünürlük</label>
                            <select
                              className="FormControl"
                              value={slot.device || 'all'}
                              onchange={(e) => (slot.device = e.target.value)}
                            >
                              <option value="all">Tümü (Masaüstü + Mobil)</option>
                              <option value="desktop">Sadece Masaüstü</option>
                              <option value="mobile">Sadece Mobil</option>
                            </select>
                          </div>
                          <div className="Form-group">
                            <label>Min. Yükseklik (px - CLS)</label>
                            <input
                              className="FormControl"
                              type="number"
                              min="50"
                              max="600"
                              value={slot.minHeight || def.defaultHeight}
                              oninput={(e) => (slot.minHeight = Number(e.target.value) || def.defaultHeight)}
                            />
                          </div>
                        </div>

                        <div className="Form-group">
                          <label>Özel Sponsorluk / HTML Kodu (Opsiyonel — doluysa AdSense yerine bu gösterilir)</label>
                          <textarea
                            className="FormControl"
                            rows="2"
                            placeholder='<a href="..."><img src="..." alt="Sponsor" /></a>'
                            value={slot.customHtml || ''}
                            oninput={(e) => (slot.customHtml = e.target.value)}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="Form-group" style={{ marginTop: '20px' }}>
              <Button type="submit" className="Button Button--primary" loading={this.loading}>
                {app.translator.trans('framio-ads.admin.settings.save_button')}
              </Button>
            </div>
          </form>
        </div>
      </div>
    );
  }
}
