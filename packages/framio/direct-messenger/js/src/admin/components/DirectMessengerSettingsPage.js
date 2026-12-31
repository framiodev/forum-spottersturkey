import app from 'flarum/admin/app';
import ExtensionPage from 'flarum/admin/components/ExtensionPage';
import Button from 'flarum/common/components/Button';
import Switch from 'flarum/common/components/Switch';
import Form from 'flarum/common/components/Form';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import Stream from 'flarum/common/utils/Stream';

export default class DirectMessengerSettingsPage extends ExtensionPage {
  oninit(vnode) {
    super.oninit(vnode);

    this.activeTab = 'text_channels'; // 'text_channels' | 'voice_rooms' | 'direct_messaging'

    // Text Channels State
    this.textChannels = [];
    this.loadingChannels = true;
    this.savingChannel = false;
    this.editingChannelId = null;
    this.channelName = Stream('');
    this.channelDescription = Stream('');
    this.channelIcon = Stream('fas fa-hashtag');
    this.channelSortOrder = Stream(0);
    this.channelIsActive = Stream(true);

    this.loadChannels();
  }

  loadChannels() {
    this.loadingChannels = true;
    m.redraw();

    app.request({
      method: 'GET',
      url: app.forum.attribute('apiUrl') + '/text-channels',
    }).then((response) => {
      const raw = response.data || [];
      this.textChannels = raw.map(ch => {
        const attrs = ch.attributes || {};
        return {
          id: ch.id || attrs.id,
          name: ch.name || attrs.name || '',
          description: ch.description || attrs.description || '',
          icon: ch.icon || attrs.icon || 'fas fa-hashtag',
          sort_order: ch.sort_order !== undefined ? ch.sort_order : (attrs.sortOrder || 0),
          is_active: ch.is_active !== undefined ? ch.is_active : (attrs.isActive !== undefined ? attrs.isActive : true),
        };
      });
      this.loadingChannels = false;
      m.redraw();
    }).catch(() => {
      this.loadingChannels = false;
      m.redraw();
    });
  }

  resetChannelForm() {
    this.editingChannelId = null;
    this.channelName('');
    this.channelDescription('');
    this.channelIcon('fas fa-hashtag');
    this.channelSortOrder(0);
    this.channelIsActive(true);
  }

  startEditChannel(ch) {
    this.editingChannelId = ch.id;
    this.channelName(ch.name);
    this.channelDescription(ch.description || '');
    this.channelIcon(ch.icon || 'fas fa-hashtag');
    this.channelSortOrder(ch.sort_order || 0);
    this.channelIsActive(ch.is_active !== false);
  }

  saveChannel(e) {
    e.preventDefault();
    if (!this.channelName() || !this.channelName().trim()) {
      alert('Bir kanal adı girin.');
      return;
    }

    this.savingChannel = true;

    const data = {
      name: this.channelName().trim(),
      description: this.channelDescription().trim(),
      icon: this.channelIcon().trim() || 'fas fa-hashtag',
      sort_order: parseInt(this.channelSortOrder()) || 0,
      is_active: this.channelIsActive(),
    };

    const isEdit = !!this.editingChannelId;
    const url = app.forum.attribute('apiUrl') + (isEdit ? `/text-channels/${this.editingChannelId}` : '/text-channels');
    const method = isEdit ? 'PATCH' : 'POST';

    app.request({
      method,
      url,
      body: data,
    }).then(() => {
      this.savingChannel = false;
      this.resetChannelForm();
      this.loadChannels();
    }).catch((err) => {
      this.savingChannel = false;
      const msg = (err.response && err.response.error) || 'Kanal kaydedilirken bir hata oluştu.';
      alert(msg);
      m.redraw();
    });
  }

  deleteChannel(ch) {
    if (!confirm(`"${ch.name}" adlı kanalı ve tüm mesajlarını silmek istediğinize emin misiniz?`)) {
      return;
    }

    app.request({
      method: 'DELETE',
      url: app.forum.attribute('apiUrl') + `/text-channels/${ch.id}`,
    }).then(() => {
      this.loadChannels();
    }).catch((err) => {
      const msg = (err.response && err.response.error) || 'Silme işlemi başarısız.';
      alert(msg);
    });
  }

  content() {
    const tabs = [
      { id: 'text_channels', label: 'Metin Kanalları', icon: 'fas fa-hashtag' },
      { id: 'voice_rooms', label: 'Sesli Odalar', icon: 'fas fa-headset' },
      { id: 'direct_messaging', label: 'Özel Mesajlaşma', icon: 'fas fa-paper-plane' },
    ];

    return (
      <div className="DirectMessengerSettingsPage container">
        {/* Flarum Native Style Navigation Tabs */}
        <nav className="DirectMessengerSettingsPage-tabs" role="tablist">
          {tabs.map((tab) => {
            const isActive = this.activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`DirectMessengerSettingsPage-tab ${isActive ? 'DirectMessengerSettingsPage-tab--active' : ''}`}
                onclick={() => {
                  this.activeTab = tab.id;
                  m.redraw();
                }}
              >
                <i className={tab.icon} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Tab Panel Content */}
        <div className="DirectMessengerSettingsPage-panel">
          {this.activeTab === 'text_channels' && this.renderTextChannelsTab()}
          {this.activeTab === 'voice_rooms' && this.renderVoiceRoomsTab()}
          {this.activeTab === 'direct_messaging' && this.renderDirectMessagingTab()}
        </div>
      </div>
    );
  }

  renderTextChannelsTab() {
    const channelCount = this.textChannels.length;
    const canAddMore = channelCount < 10;

    return (
      <div className="DM-tab-content">
        <div style={{
          background: 'rgba(255, 255, 255, 0.03)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '10px',
          padding: '20px',
          marginBottom: '24px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div>
              <h3 style={{ margin: 0, fontWeight: 700, fontSize: '17px' }}>
                <i className="fas fa-comments" style={{ marginRight: '8px', color: '#5865F2' }} />
                Metin kanalları ({channelCount}/10)
              </h3>
              <p style={{ margin: '4px 0 0 0', color: '#888', fontSize: '13px' }}>
                Discord benzeri genel metin kanalları. Forum üyeleri bu odalarda anlık yazılı sohbet gerçekleştirebilir.
              </p>
            </div>
            <span style={{
              background: canAddMore ? '#2f9e44' : '#e03131',
              color: '#fff',
              padding: '4px 10px',
              borderRadius: '12px',
              fontWeight: 700,
              fontSize: '12px'
            }}>
              {channelCount} / 10 Oda Dolu
            </span>
          </div>

          {this.loadingChannels ? (
            <LoadingIndicator />
          ) : (
            <div style={{ overflowX: 'auto', marginBottom: '20px' }}>
              {this.textChannels.length === 0 ? (
                <p style={{ color: '#888', fontStyle: 'italic' }}>Henüz metin kanalı oluşturulmamış.</p>
              ) : (
                <table className="Table" style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #333' }}>
                      <th style={{ padding: '10px 8px' }}>İkon</th>
                      <th style={{ padding: '10px 8px' }}>Kanal Adı</th>
                      <th style={{ padding: '10px 8px' }}>Açıklama</th>
                      <th style={{ padding: '10px 8px' }}>Sıra</th>
                      <th style={{ padding: '10px 8px' }}>Durum</th>
                      <th style={{ padding: '10px 8px', textAlign: 'right' }}>İşlemler</th>
                    </tr>
                  </thead>
                  <tbody>
                    {this.textChannels.map((ch) => (
                      <tr key={ch.id} style={{ borderBottom: '1px solid #282828' }}>
                        <td style={{ padding: '10px 8px' }}><i className={ch.icon || 'fas fa-hashtag'} style={{ color: '#5865F2' }} /></td>
                        <td style={{ padding: '10px 8px', fontWeight: 600 }}>{ch.name}</td>
                        <td style={{ padding: '10px 8px', color: '#aaa', fontSize: '12px' }}>{ch.description || '-'}</td>
                        <td style={{ padding: '10px 8px' }}>{ch.sort_order}</td>
                        <td style={{ padding: '10px 8px' }}>
                          {ch.is_active ? (
                            <span style={{ color: '#43b581', fontSize: '12px', fontWeight: 600 }}>● Aktif</span>
                          ) : (
                            <span style={{ color: '#f04747', fontSize: '12px', fontWeight: 600 }}>● Pasif</span>
                          )}
                        </td>
                        <td style={{ padding: '10px 8px', textAlign: 'right' }}>
                          <Button
                            className="Button Button--link"
                            icon="fas fa-edit"
                            onclick={() => this.startEditChannel(ch)}
                            title="Düzenle"
                          />
                          <Button
                            className="Button Button--link"
                            icon="fas fa-trash"
                            style={{ color: '#f04747', marginLeft: '6px' }}
                            onclick={() => this.deleteChannel(ch)}
                            title="Sil"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Form */}
          <div style={{
            background: 'rgba(0, 0, 0, 0.25)',
            padding: '18px',
            borderRadius: '8px',
            border: '1px solid rgba(255, 255, 255, 0.05)'
          }}>
            <h4 style={{ margin: '0 0 14px 0', fontWeight: 700, fontSize: '15px' }}>
              {this.editingChannelId ? `Kanalı Düzenle (#${this.editingChannelId})` : 'Yeni Metin Kanalı Ekle'}
            </h4>

            {!this.editingChannelId && !canAddMore ? (
              <div className="Alert Alert--warning" style={{ padding: '10px 14px', borderRadius: '4px' }}>
                Maksimum 10 metin kanalı sınırına ulaşıldı. Yeni kanal eklemek için mevcut bir kanalı silmelisiniz.
              </div>
            ) : (
              <form onsubmit={this.saveChannel.bind(this)}>
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 100px', gap: '14px', marginBottom: '12px' }}>
                  <div className="Form-group">
                    <label style={{ display: 'block', marginBottom: '4px', fontWeight: 600, fontSize: '13px' }}>Kanal Adı</label>
                    <input
                      type="text"
                      className="FormControl"
                      placeholder="Örn: Genel Sohbet"
                      bidi={this.channelName}
                      required
                    />
                  </div>

                  <div className="Form-group">
                    <label style={{ display: 'block', marginBottom: '4px', fontWeight: 600, fontSize: '13px' }}>İkon (FontAwesome)</label>
                    <input
                      type="text"
                      className="FormControl"
                      placeholder="fas fa-comments"
                      bidi={this.channelIcon}
                    />
                  </div>

                  <div className="Form-group">
                    <label style={{ display: 'block', marginBottom: '4px', fontWeight: 600, fontSize: '13px' }}>Sıra</label>
                    <input
                      type="number"
                      className="FormControl"
                      placeholder="0"
                      bidi={this.channelSortOrder}
                    />
                  </div>
                </div>

                <div className="Form-group" style={{ marginBottom: '12px' }}>
                  <label style={{ display: 'block', marginBottom: '4px', fontWeight: 600, fontSize: '13px' }}>Kanal Açıklaması</label>
                  <input
                    type="text"
                    className="FormControl"
                    placeholder="Bu kanalın amacı ve konusu"
                    bidi={this.channelDescription}
                  />
                </div>

                <div className="Form-group" style={{ marginBottom: '16px' }}>
                  <label className="checkbox" style={{ fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={this.channelIsActive()}
                      onchange={(e) => this.channelIsActive(e.target.checked)}
                    />{' '}
                    Kanal Aktif (Kullanıcılar görebilir ve mesaj atabilir)
                  </label>
                </div>

                <div style={{ display: 'flex', gap: '10px' }}>
                  <Button
                    type="submit"
                    className="Button Button--primary"
                    loading={this.savingChannel}
                    disabled={!this.editingChannelId && !canAddMore}
                  >
                    {this.editingChannelId ? 'Değişiklikleri Kaydet' : 'Kanalı Oluştur'}
                  </Button>

                  {this.editingChannelId && (
                    <Button
                      type="button"
                      className="Button"
                      onclick={this.resetChannelForm.bind(this)}
                    >
                      Vazgeç
                    </Button>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  /** Tek satır aç/kapa ayarı; değer '1' / '0' olarak saklanır */
  toggle(key, label, help) {
    const s = this.setting('framio-direct-messenger.' + key, '1');
    return (
      <div className="Form-group">
        <Switch state={s() !== '0'} onchange={(v) => s(v ? '1' : '0')}>{label}</Switch>
        <div className="helpText">{help}</div>
      </div>
    );
  }

  renderVoiceRoomsTab() {
    return (
      <div className="DM-tab-content">
        <h3>Sesli odalar</h3>
        <Form>
          {this.toggle('enable_discussion_voice_rooms', 'Konu ve kategorilerde sesli oda düğmesi', 'Konu sayfasında ve kategorilerde o kategorinin sesli odasına giriş düğmesi görünür.')}
          <div className="Form-group Form-controls">{this.submitButton()}</div>
        </Form>
      </div>
    );
  }

  renderDirectMessagingTab() {
    return (
      <div className="DM-tab-content">
        <h3>Özel mesajlar</h3>
        <Form>
          {this.toggle('enable_sound_notifications', 'Yeni mesajda ses çal', 'Açık sohbet penceresine yeni mesaj gelince kısa bir ses çalar.')}
          {this.toggle('show_profile_msg_btn', 'Üye kartında "Mesaj Gönder" düğmesi', 'Üye kartlarının üstünde mesaj düğmesi görünür. Üç nokta menüsündeki seçenek her zaman kalır.')}
          <div className="Form-group Form-controls">{this.submitButton()}</div>
        </Form>
      </div>
    );
  }
}
