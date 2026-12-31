import app from 'flarum/forum/app';
import Page from 'flarum/common/components/Page';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, isPlannerUser, DAYS } from './api';
import CandidatesTab from './CandidatesTab';
import CalendarTab from './CalendarTab';
import RecommendationsTab from './RecommendationsTab';
import AnalyticsTab from './AnalyticsTab';
import InboxTab from './InboxTab';
import ReferencesTab from './ReferencesTab';
import ReportsTab from './ReportsTab';
import SettingsTab from './SettingsTab';
import { isModern } from '../../modern/util';
import DeskView from '../../modern/desk/DeskView';

const TABS = [
  ['recommendations', 'fas fa-lightbulb', 'Öneriler', RecommendationsTab],
  ['candidates', 'fas fa-images', 'Adaylar', CandidatesTab],
  ['calendar', 'fas fa-calendar-alt', 'Taslaklar & Takvim', CalendarTab],
  ['analytics', 'fas fa-chart-bar', 'Analitik', AnalyticsTab],
  ['inbox', 'fas fa-inbox', 'Gelen kutusu', InboxTab],
  ['references', 'fas fa-binoculars', 'Referanslar', ReferencesTab],
  ['reports', 'fas fa-file-alt', 'Raporlar', ReportsTab],
  ['settings', 'fas fa-cog', 'Ayarlar', SettingsTab],
];

export default class AgencyDeskPage extends Page {
  oninit(vnode) {
    super.oninit(vnode);
    this.bodyClass = 'App--agencyDesk';
    app.setTitle('Sosyal Yönetim');
    this.tab = m.route.param('tab') || 'recommendations';
    this.syncing = false;
    this.modern = isModern();
    if (isPlannerUser() && !this.modern) {
      this.loadSummary();
    }
  }

  loadSummary() {
    api.get('/desk/summary').then((d) => { this.summary = d; m.redraw(); });
  }

  runQuick(task, label) {
    this.syncing = true;
    m.redraw();
    api.post('/desk/run', { task })
      .then((res) => {
        this.syncing = false;
        const msg = res && res.scanned !== undefined
          ? `${label}: ${res.scanned} gönderi tarandı (${res.created} yeni, ${res.updated} güncellendi).`
          : `${label} tamamlandı.`;
        app.alerts.show({ type: 'success' }, msg);
        this.loadSummary();
      })
      .catch(() => {
        this.syncing = false;
        app.alerts.show({ type: 'error' }, `${label} sırasında hata oluştu.`);
        m.redraw();
      });
  }

  view() {
    if (!isPlannerUser()) {
      return <div className="container"><p className="AgencyEmpty">Bu sayfaya erişim yetkiniz yok.</p></div>;
    }
    if (this.modern) return <DeskView />;
    const routeTab = m.route.param('tab');
    if (routeTab && routeTab !== this.tab) {
      this.tab = routeTab;
      this.loadSummary();
    }
    const s = this.summary;
    const Tab = (TABS.find((t) => t[0] === this.tab) || TABS[0])[3];
    const badge = (k) => {
      if (!s) return null;
      const c = s.counts;
      const n = { recommendations: c.recommendations, candidates: c.candidates_showcase + c.candidates_feed, calendar: c.drafts, inbox: c.inbox }[k];
      return n ? <span className="AgencyBadge">{n}</span> : null;
    };
    return (
      <div className="AgencyDesk container">
        <header key="head" className="AgencyDesk-head">
          <div className="AgencyDesk-top">
            <h1><i className="fas fa-bullhorn" /> Sosyal Yönetim</h1>
            <div className="AgencyDesk-quickActions">
              <Button className="Button Button--small" icon="fas fa-search" loading={this.syncing}
                onclick={() => this.runQuick('scan_all', 'Tüm arşiv taraması')}>
                Tüm Arşivi Tara
              </Button>
              <Button className="Button Button--small" icon="fas fa-sync-alt" loading={this.syncing}
                onclick={() => this.runQuick('actions', 'Öneri güncelleme')}>
                Önerileri Yenile
              </Button>
            </div>
          </div>

          {s ? (
            <div className="AgencyAccounts">
              {s.accounts.map((a) => (
                <div className="AgencyAccount">
                  <div className="AgencyAccount-row">
                    <span className="AgencyAccount-name">
                      <i className="fab fa-instagram" /> @{a.name}
                    </span>
                    <span className={'AgencyTag ' + (a.role === 'showcase' ? 'AgencyTag--showcase' : a.role === 'feed' ? 'AgencyTag--feed' : '')}>
                      {a.role === 'showcase' ? 'Vitrin' : a.role === 'feed' ? 'Yayın' : 'Rol atanmadı'}
                    </span>
                  </div>
                  <div className="AgencyAccount-row">
                    <div className="AgencyAccount-stat">
                      {(a.followers || 0).toLocaleString('tr-TR')}<span>takipçi</span>
                    </div>
                    {a.followers_30d !== null ? (
                      <em className={a.followers_30d >= 0 ? 'up' : 'down'}>
                        {a.followers_30d >= 0 ? '+' : ''}{a.followers_30d} / 30g
                      </em>
                    ) : null}
                  </div>
                  <small><i className="far fa-clock" /> En iyi saatler: {(a.best_slots || []).map((x) => `${DAYS[x.day]} ${x.hour}:00`).join(' · ') || 'Veri toplanıyor'}</small>
                </div>
              ))}
            </div>
          ) : <LoadingIndicator display="inline" />}
        </header>

        <nav key="tabs" className="AgencyTabs">
          {TABS.map(([k, icon, label]) => (
            <a className={this.tab === k ? 'active' : ''} href={app.route('framio.agency-desk') + '?tab=' + k}
              onclick={(e) => { e.preventDefault(); this.tab = k; m.route.set(app.route('framio.agency-desk'), { tab: k }, { replace: true }); }}>
              <i className={icon} /> {label} {badge(k)}
            </a>
          ))}
        </nav>

        <Tab key={this.tab} />
      </div>
    );
  }
}
