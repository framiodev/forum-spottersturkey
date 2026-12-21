import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import app from 'flarum/forum/app';
import GroupedAccountCards from './GroupedAccountCards';
import { openSocialOAuthPopup } from '../utils/oauthPopup';

export default class UserSocialAccountsSection extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.accounts = [];
    this.loading = true;
    this.accessRequest = null;
    this.fbHandleInput = '';
    this.submittingReq = false;
    this.showGuide = false;
    this.loadAccounts();
    this.loadAccessRequest();
  }

  loadAccounts() {
    this.loading = true;
    app.request({
      method: 'GET',
      url: app.forum.attribute('apiUrl') + '/framio-social/user/accounts',
    }).then((res) => {
      this.accounts = (res && res.accounts) || [];
      this.loading = false;
      m.redraw();
    }).catch(() => {
      this.loading = false;
      m.redraw();
    });
  }

  loadAccessRequest() {
    app.request({
      method: 'GET',
      url: app.forum.attribute('apiUrl') + '/framio-social/user/access-request',
    }).then((res) => {
      this.accessRequest = (res && res.request) || null;
      if (this.accessRequest && this.accessRequest.facebook_handle && !this.fbHandleInput) {
        this.fbHandleInput = this.accessRequest.facebook_handle;
      }
      m.redraw();
    }).catch(() => {});
  }

  submitAccessRequest(e) {
    e.preventDefault();
    const val = this.fbHandleInput.trim();
    if (!val) {
      app.alerts.show({ type: 'error' }, 'Lütfen Facebook kullanıcı adınızı veya profil linkinizi girin.');
      return;
    }
    this.submittingReq = true;
    m.redraw();
    app.request({
      method: 'POST',
      url: app.forum.attribute('apiUrl') + '/framio-social/user/access-request',
      body: { facebook_handle: val },
    }).then((res) => {
      this.submittingReq = false;
      this.accessRequest = (res && res.request) || null;
      app.alerts.show({ type: 'success' }, 'Erişim isteğiniz yöneticilere iletildi. Davet gönderildiğinde buradan onaylayabilirsiniz.');
      m.redraw();
    }).catch(() => {
      this.submittingReq = false;
      app.alerts.show({ type: 'error' }, 'İstek gönderilemedi.');
      m.redraw();
    });
  }

  handleToggleDefault(acc) {
    app.request({
      method: 'PATCH',
      url: app.forum.attribute('apiUrl') + `/framio-social/user/accounts/${acc.id}/default`,
    }).then((res) => {
      if (res && res.account) {
        acc.is_default = res.account.is_default;
        m.redraw();
      }
    });
  }

  handleDelete(acc) {
    if (!confirm(`"${acc.account_name}" (${acc.platform}) hesabının bağlantısını kaldırmak istiyor musunuz?`)) {
      return;
    }
    app.request({
      method: 'DELETE',
      url: app.forum.attribute('apiUrl') + `/framio-social/user/accounts/${acc.id}`,
    }).then(() => {
      this.accounts = this.accounts.filter((a) => a.id !== acc.id);
      app.alerts.show({ type: 'success' }, 'Hesap bağlantısı kaldırıldı.');
      m.redraw();
    });
  }

  handleReorder(orderedIds) {
    app.request({
      method: 'POST',
      url: app.forum.attribute('apiUrl') + '/framio-social/user/accounts/reorder',
      body: { ordered_ids: orderedIds },
    }).then((res) => {
      if (res && res.accounts) {
        this.accounts = res.accounts;
        m.redraw();
      }
    });
  }

  renderDevGuide() {
    const req = this.accessRequest;
    const isInvited = req && (req.status === 'invited' || req.status === 'approved');
    const isPending = req && req.status === 'pending';

    return (
      <div className="FramioSocial-DevGuide">
        <div className="FramioSocial-DevGuideTitle">
          <i className="fas fa-info-circle" /> İlk Kez Bağlanacak Üyeler İçin 3 Adımlı Rehber
        </div>

        <div className="FramioSocial-DevStep">
          <span className={`FramioSocial-StepNum ${req ? 'is-done' : ''}`}>1</span>
          <div className="FramioSocial-StepContent">
            <strong>Erişim İsteği Gönder:</strong> Facebook kullanıcı adınızı veya profil linkinizi yazın; yönetici sizi test erişimine eklesin.
            <form className="FramioSocial-AccessForm" onsubmit={(e) => this.submitAccessRequest(e)}>
              <input
                className="FormControl"
                placeholder="Örn: facebook.com/kullaniciadi veya @kullaniciadi"
                value={this.fbHandleInput}
                oninput={(e) => { this.fbHandleInput = e.target.value; }}
              />
              <Button className="Button Button--primary" type="submit" loading={this.submittingReq}>
                {req ? 'Güncelle' : 'Erişim İste'}
              </Button>
            </form>
            {isPending && (
              <div className="FramioSocial-ReqStatus is-pending">
                <i className="fas fa-clock" /> İsteğiniz beklemede — yönetici Meta davetini gönderdiğinde Adım 2 aktifleşecektir.
              </div>
            )}
            {isInvited && (
              <div className="FramioSocial-ReqStatus is-invited">
                <i className="fas fa-check-circle" /> Yönetici Meta davetinizi gönderdi! Şimdi Adım 2'deki butona tıklayıp onaylayın.
              </div>
            )}
          </div>
        </div>

        <div className="FramioSocial-DevStep">
          <span className={`FramioSocial-StepNum ${isInvited ? 'is-active' : ''}`}>2</span>
          <div className="FramioSocial-StepContent">
            <strong>Meta Davetini Onayla:</strong> Yönetici ekledikten sonra aşağıdaki linke tıklayıp gelen daveti <em>Onayla (Accept)</em> deyin.
            <div style={{ marginTop: '6px' }}>
              <a
                href="https://developers.facebook.com/settings/developer/requests/"
                target="_blank"
                rel="noopener noreferrer"
                className={`Button ${isInvited ? 'Button--primary' : ''}`}
              >
                <i className="fas fa-external-link-alt" /> Meta Davetini Onayla
              </a>
            </div>
          </div>
        </div>

        <div className="FramioSocial-DevStep">
          <span className="FramioSocial-StepNum">3</span>
          <div className="FramioSocial-StepContent">
            <strong>Hesabını Bağla:</strong> Daveti onayladıktan sonra yukarıdaki <strong>Meta ile Bağlan (FB & IG)</strong> veya <strong>Threads ile Bağlan</strong> butonuna tıklayın.
          </div>
        </div>
      </div>
    );
  }

  view() {
    const devGuideEnabled = app.forum.attribute('framio-social-share.show_dev_guide') !== '0';
    const shouldShowGuide = devGuideEnabled && (this.accounts.length === 0 || this.showGuide);

    return (
      <div className="FramioSocial-SettingsSection">
        <div className="FramioSocial-ConnectBar">
          <Button
            className="Button Button--primary FramioSocial-MetaBtn"
            icon="fab fa-facebook"
            onclick={() => openSocialOAuthPopup('meta', () => this.loadAccounts())}
          >
            Meta ile Bağlan (FB & IG)
          </Button>
          <Button
            className="Button FramioSocial-ThreadsBtn"
            icon="fas fa-at"
            onclick={() => openSocialOAuthPopup('threads', () => this.loadAccounts())}
          >
            Threads ile Bağlan
          </Button>
          {devGuideEnabled && this.accounts.length > 0 && (
            <Button
              className="Button Button--link"
              icon="fas fa-question-circle"
              onclick={() => { this.showGuide = !this.showGuide; }}
            >
              {this.showGuide ? 'Rehberi Gizle' : 'Bağlantı Rehberi'}
            </Button>
          )}
        </div>

        {shouldShowGuide && this.renderDevGuide()}

        {this.loading ? (
          <div className="FramioSocial-Loading">Hesaplar yükleniyor...</div>
        ) : (
          <GroupedAccountCards
            accounts={this.accounts}
            selectable={false}
            manageable={true}
            onToggleDefault={(acc) => this.handleToggleDefault(acc)}
            onDelete={(acc) => this.handleDelete(acc)}
            onReorder={(ids) => this.handleReorder(ids)}
          />
        )}
      </div>
    );
  }
}
