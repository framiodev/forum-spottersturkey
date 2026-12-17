import app from 'flarum/forum/app';
import Page from 'flarum/common/components/Page';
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
    if (isPlannerUser()) {
      api.get('/desk/summary').then((d) => { this.summary = d; m.redraw(); });
    }
  }

  view() {
    if (!isPlannerUser()) {
      return <div className="container"><p className="AgencyEmpty">Bu sayfaya erişim yetkiniz yok.</p></div>;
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
          <h1><i className="fas fa-bullhorn" /> Sosyal Yönetim</h1>
          {s ? (
            <div className="AgencyAccounts">
              {s.accounts.map((a) => (
                <div className="AgencyAccount">
                  <strong>@{a.name}</strong>
                  <span className="AgencyTag">{a.role === 'showcase' ? 'Vitrin' : a.role === 'feed' ? 'Yayın' : 'Rol atanmadı'}</span>
                  <b>{(a.followers || 0).toLocaleString('tr-TR')}</b> takipçi
                  {a.followers_30d !== null ? <em className={a.followers_30d >= 0 ? 'up' : 'down'}> ({a.followers_30d >= 0 ? '+' : ''}{a.followers_30d} / 30 gün)</em> : null}
                  <small>En iyi: {(a.best_slots || []).map((x) => `${DAYS[x.day]} ${x.hour}:00`).join(' · ')}</small>
                </div>
              ))}
            </div>
          ) : <LoadingIndicator display="inline" />}
          {s && s.today.length ? (
            <div className="AgencyToday">
              <i className="fas fa-sun" /> {s.today.map((t) => <span>{t.title} — {t.body}</span>)}
            </div>
          ) : null}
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
