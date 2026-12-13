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
    this.loadAccounts();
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

  view() {
    const hasMeta = !!app.forum.attribute('framio-social-share.meta_app_id');
    const hasThreads = !!app.forum.attribute('framio-social-share.threads_app_id');

    return (
      <div className="FramioSocial-SettingsSection">
        <div className="FramioSocial-ConnectBar">
          {hasMeta && (
            <Button
              className="Button Button--primary FramioSocial-MetaBtn"
              icon="fab fa-facebook"
              onclick={() => openSocialOAuthPopup('meta', () => this.loadAccounts())}
            >
              Meta ile Bağlan (FB & IG)
            </Button>
          )}
          {hasThreads && (
            <Button
              className="Button FramioSocial-ThreadsBtn"
              icon="fas fa-at"
              onclick={() => openSocialOAuthPopup('threads', () => this.loadAccounts())}
            >
              Threads ile Bağlan
            </Button>
          )}
        </div>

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
