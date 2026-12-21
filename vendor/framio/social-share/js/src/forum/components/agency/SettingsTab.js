import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, errorText } from './api';

export default class SettingsTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    api.get('/desk/settings').then((d) => { this.s = d; m.redraw(); });
  }

  view() {
    if (!this.s) return <LoadingIndicator />;
    const s = this.s;
    const isAdmin = app.session.user.isAdmin();
    const field = (k, label, help, multiline = false) => (
      <div className="Form-group">
        <label for={'agency-' + k}>{label}</label>
        {multiline
          ? <textarea id={'agency-' + k} className="FormControl" rows="3" value={s[k] || ''} disabled={!isAdmin} oninput={(e) => (s[k] = e.target.value)} />
          : <input id={'agency-' + k} className="FormControl" value={s[k] || ''} disabled={!isAdmin} oninput={(e) => (s[k] = e.target.value)} />}
        {help ? <small>{help}</small> : null}
      </div>
    );
    const accSelect = (k, label) => (
      <div className="Form-group">
        <label for={'agency-' + k}>{label}</label>
        <select id={'agency-' + k} className="FormControl" value={s[k] || ''} disabled={!isAdmin} onchange={(e) => (s[k] = e.target.value)}>
          <option value="">— seçin —</option>
          {s.accounts.map((a) => <option value={a.ig_id}>@{a.name}</option>)}
        </select>
      </div>
    );
    return (
      <div className="AgencyTab AgencySettings">
        {!isAdmin ? <p className="AgencyHelp">Ayarları yalnızca yönetici değiştirebilir.</p> : null}
        {accSelect('planner_showcase_ig_id', 'Vitrin hesabı (en iyi içerikler)')}
        {accSelect('planner_feed_ig_id', 'Yayın hesabı (site içerikleri ve haberler)')}
        {field('planner_users', 'Sosyal Yönetim kullanıcıları', 'Virgülle ayrılmış kullanıcı adları (adminler her zaman erişir).')}
        {field('planner_report_emails', 'Haftalık rapor & AI bülten e-posta adresleri', 'Boş bırakılırsa rapor yalnızca bu sayfada görünür.')}
        {field('planner_brand_accounts', 'Marka / firma Instagram hesapları', 'Bu hesaplardan gelen yorum ve etiketler "iş birliği fırsatı" olarak işaretlenir.')}
        {field('planner_weights', 'Puanlama ağırlıkları (JSON)', 'Aylık öğrenme döngüsü otomatik günceller. Boş = varsayılan.', true)}
        {isAdmin ? (
          <Button className="Button Button--primary" loading={this.saving} onclick={() => this.save()}>Kaydet</Button>
        ) : null}
      </div>
    );
  }

  save() {
    this.saving = true;
    const body = Object.assign({}, this.s);
    delete body.accounts;
    api.post('/desk/settings', body)
      .then((d) => { this.s = d; this.saving = false; app.alerts.show({ type: 'success' }, 'Kaydedildi.'); m.redraw(); })
      .catch((e) => { this.saving = false; app.alerts.show({ type: 'error' }, errorText(e)); m.redraw(); });
  }
}
