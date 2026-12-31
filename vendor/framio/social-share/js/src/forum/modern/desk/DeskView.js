import app from 'flarum/forum/app';
import Today from './Today';
import Candidates from './Candidates';
import Calendar from './Calendar';
import Inbox from './Inbox';
import Results from './Results';
import References from './References';
import Settings from './Settings';
import { get, icon, nf } from './shared';

/**
 * Sosyal Yönetim (yeni tasarım). Adresteki ?tab= eski sekme adlarını korur:
 * Öneriler → Bugün, Analitik ve Raporlar → Sonuçlar.
 */
const TABS = [['recommendations', 'Bugün', Today], ['candidates', 'Adaylar', Candidates], ['calendar', 'Takvim', Calendar], ['inbox', 'Gelen kutusu', Inbox], ['analytics', 'Sonuçlar', Results], ['references', 'Referanslar', References], ['settings', 'Ayarlar', Settings]];

// Adres değişince sayfa yeniden kurulabilir; sekmeler arası taşınan seçim burada bekler
const carry = { pass: null, acc: null };

export default class DeskView {
  oninit() {
    this.turn = 0;
    this.pass = carry.pass || {};
    this.acc = carry.acc;
    carry.pass = null;
    this.summary = carry.summary;
    this.refresh();
    this.desk = {
      go: (tab, pass) => this.go(tab, pass),
      refresh: () => this.refresh(),
      accounts: () => (this.summary ? this.summary.accounts : []),
      weights: () => this.summary && this.summary.weights,
      /** Vitrin ya da yayın hesabı */
      account: (role) => (this.summary ? this.summary.accounts.find((a) => a.role === role) : null),
      accountId: () => this.acc,
    };
  }

  tab() { const t = m.route.param('tab'); return t === 'reports' ? 'analytics' : TABS.some(([k]) => k === t) ? t : 'recommendations'; }
  refresh() { get('/desk/summary').then((d) => { this.summary = carry.summary = d; m.redraw(); }, () => {}); }

  go(tab, pass) {
    this.pass = carry.pass = pass || {};
    carry.acc = this.acc;
    this.turn++;
    setTimeout(() => { carry.pass = null; }, 1500);
    m.route.set(app.route('framio.agency-desk'), { tab });
    window.scrollTo(0, 0);
  }

  view() {
    const s = this.summary;
    const cur = this.tab();
    const Tab = TABS.find(([k]) => k === cur)[2];
    const c = (s && s.counts) || {};
    const badge = { recommendations: c.recommendations, calendar: c.drafts, inbox: c.inbox };
    const logo = app.forum.attribute('logoUrl');
    const accounts = s ? s.accounts : [];
    const chosen = this.acc || (accounts[0] && accounts[0].ig_id);
    const link = ([k, name], extra) => (
      <a className={k === cur ? 'is-on' : ''} aria-current={k === cur ? 'page' : null} href={app.route('framio.agency-desk') + '?tab=' + k}
        onclick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); this.go(k); }}>{extra}{name}{badge[k] ? <i>{badge[k] > 99 ? '99+' : badge[k]}</i> : null}</a>
    );
    return (
      <div className="Sy-page">
        <header className="Sy-band"><div className="Sy-in">
          <div className="Sy-head">
            <h1>Sosyal Yönetim</h1>
            <div className="Sy-accounts">{accounts.map((a) => (
              <button type="button" title="Sonuçlarını gör" className={cur === 'analytics' && a.ig_id !== chosen ? 'is-dim' : cur === 'analytics' ? 'is-on' : ''} onclick={() => { this.acc = a.ig_id; if (cur !== 'analytics') this.go('analytics'); }}>
                <span className="Sy-face is-logo" style={logo ? { backgroundImage: `url("${logo}")` } : {}}>{logo ? '' : a.name[0]}</span>
                <span><b>{a.name}</b><small>{nf(a.followers)} takipçi{a.followers_30d ? `, 30 günde ${a.followers_30d > 0 ? '+' : ''}${nf(a.followers_30d)}` : ''}</small></span>
              </button>
            ))}</div>
          </div>
          <nav className="Sy-tabs" aria-label="Sosyal Yönetim">{TABS.slice(0, 6).map((t) => link(t))}<span></span>{link(TABS[6], icon('fas fa-gear'))}</nav>
        </div></header>
        <main className="Sy-in Sy-main">
          {s && !['analytics', 'settings', 'references'].includes(cur) && !(this.desk.account('showcase') && this.desk.account('feed')) ? <p className="Sy-slot">Vitrin ve yayın hesabı seçilmeden taslak hazırlanamaz. <button type="button" className="Sy-link" onclick={() => this.go('settings')}>Hesapları seç</button></p> : null}
          {m.fragment({}, [<Tab key={cur + ':' + this.turn} desk={this.desk} account={this.acc} reports={m.route.param('tab') === 'reports'} {...this.pass} />])}
        </main>
      </div>
    );
  }
}
