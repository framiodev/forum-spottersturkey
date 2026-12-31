import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, errorText } from './api';

const SIGNAL = { first: 'İlk', last: 'Son / veda', rare: 'Nadir', transfer: 'Transfer', milestone: 'Dönüm noktası' };

export default class CandidatesTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.target = 'showcase';
    this.era = 'all'; // all | fresh | archive
    this.query = '';
    this.intelMap = {};
    this.scanning = false;
    this.load();
  }

  load() {
    this.loading = true;
    const params = { limit: 40 };
    if (this.query && this.query.trim()) {
      params.q = this.query.trim();
    } else {
      params.target = this.target;
    }
    api.get('/candidates', params).then((d) => {
      this.items = d;
      this.loading = false;
      m.redraw();
    });
  }

  scan(task) {
    this.scanning = true;
    m.redraw();
    api.post('/desk/run', { task }).then((res) => {
      this.scanning = false;
      app.alerts.show({ type: 'success' }, `Tarama tamamlandı: ${res.scanned || 0} gönderi (${res.created || 0} yeni).`);
      this.load();
    }).catch((e) => {
      this.scanning = false;
      app.alerts.show({ type: 'error' }, errorText(e));
      m.redraw();
    });
  }

  lookupIntel(c) {
    this.intelMap[c.id] = { loading: true };
    m.redraw();
    api.post('/desk/intel', { candidate_id: c.id })
      .then((d) => { this.intelMap[c.id] = { loading: false, data: d }; m.redraw(); })
      .catch((e) => { this.intelMap[c.id] = { loading: false, error: errorText(e) }; m.redraw(); });
  }

  view() {
    return (
      <div className="AgencyTab">
        <div className="AgencyTab-toolbar">
          {[['showcase', 'Vitrin (@spottersturkey)'], ['feed', 'Yayın (@spottersturkeycom)']].map(([k, l]) => (
            <Button className={'Button' + (this.target === k ? ' Button--primary' : '')} onclick={() => { this.target = k; this.load(); }}>{l}</Button>
          ))}
          {[['all', 'Tümü'], ['fresh', 'Güncel'], ['archive', 'Arşiv (2+ yıl)']].map(([k, l]) => (
            <Button className={'Button Button--small' + (this.era === k ? ' Button--primary' : '')} onclick={() => { this.era = k; m.redraw(); }}>{l}</Button>
          ))}
          <Button className="Button" icon="fas fa-sync" loading={this.scanning} onclick={() => this.scan('scan')}>Son 30 Günü Tara</Button>
          <Button className="Button" icon="fas fa-database" loading={this.scanning} onclick={() => this.scan('scan_all')}>Tüm Arşivi Tara (1800+)</Button>
        </div>
        <div className="AgencyTab-toolbar">
          <input className="FormControl" style={{ maxWidth: '320px' }} placeholder="Firma, plaka veya model ara (ör. Nilüfer, 34 VT)..."
            value={this.query}
            oninput={(e) => (this.query = e.target.value)}
            onkeydown={(e) => { if (e.key === 'Enter') this.load(); }} />
          <Button className="Button Button--primary Button--small" icon="fas fa-search" onclick={() => this.load()}>Arşivde Ara</Button>
          {this.query ? (
            <Button className="Button Button--small" icon="fas fa-times" onclick={() => { this.query = ''; this.load(); }}>Temizle</Button>
          ) : null}
        </div>
        {this.loading ? <LoadingIndicator /> : (() => {
          const filtered = (this.items || []).filter((c) => {
            const isArch = !!(c.score_breakdown && c.score_breakdown.is_archive);
            if (this.era === 'fresh') return !isArch;
            if (this.era === 'archive') return isArch;
            return true;
          });
          return filtered.length === 0
            ? <p className="AgencyEmpty">Bu filtrede bekleyen aday yok. "Tüm Arşivi Tara" ile forumdaki tüm görselleri tarayabilirsiniz.</p>
            : <div className="AgencyCards">{filtered.map((c) => this.card(c))}</div>;
        })()}
      </div>
    );
  }

  card(c) {
    const b = c.score_breakdown || {};
    const intel = this.intelMap[c.id];
    return (
      <div className={'AgencyCard' + (c.showcase_flag ? ' is-showcase' : '')}>
        <a href={app.route('discussion', { id: c.discussion_id })} className="AgencyCard-img" style={{ backgroundImage: `url(${c.images[0]})` }}>
          <span className="AgencyScore">{c.score}</span>
        </a>
        <div className="AgencyCard-body">
          <strong>{c.title}</strong>
          <div className="AgencyMeta">
            {c.plate ? <span className="AgencyTag">{c.plate}</span> : null}
            <span className={'AgencyTag ' + (b.is_archive ? 'AgencyTag--archive' : 'AgencyTag--fresh')}>{b.is_archive ? 'Arşiv' : 'Güncel'}</span>
            {b.optical_score !== undefined && b.optical_score !== null ? (
              <span className={'AgencyTag AgencyTag--opt-' + (b.optical_tier || 'yellow')} title={b.optical_note || ''}>
                <i className="fas fa-camera" /> Optik {b.optical_score}{b.optical_score < 50 ? ' (!)' : b.optical_score < 80 ? ' (İkaz)' : ''}
              </span>
            ) : null}
            {c.plate_firms > 1 ? <span className="AgencyTag AgencyTag--hot">{c.plate_firms} firma geçmişi</span> : null}
            {c.in_portfolio ? <span className="AgencyTag AgencyTag--ok">Portfolyoda</span> : null}
            {b.is_urban ? <span className="AgencyTag AgencyTag--urban">Şehiriçi</span> : null}
            {b.outdated_firm ? <span className="AgencyTag AgencyTag--hot">Eski firma{b.latest_firm ? ` · Güncel: ${b.latest_firm}` : ''}</span> : null}
            {b.tight_crop ? <span className="AgencyTag AgencyTag--urban">Dar kadraj</span> : null}
            {(c.story_signals || []).map((s) => <span className="AgencyTag">{SIGNAL[s] || s}</span>)}
          </div>
          {b.why ? <p className="AgencyStory">{b.why}</p> : (Array.isArray(b.firms) && b.firms.length > 1 ? <p className="AgencyStory">Hikâye: {b.firms.join(' → ')}</p> : null)}
          <p className="AgencyBreak">Hikâye {b.story} · Görsel {b.visual} · Kalıp {b.pattern} · Forum {b.forum} · Güncellik {b.fresh}</p>
          <div className="AgencyCard-actions">
            {c._busy ? (
              <div className="AgencyProgressBtn">
                <div className="AgencyProgressBtn-bar" style={{ width: (c._pct || 10) + '%' }} />
                <span className="AgencyProgressBtn-label">
                  {c._stage || 'Taslak hazırlanıyor...'} ({c._pct || 10}%)
                </span>
              </div>
            ) : (
              <Button className="Button Button--primary AgencyBtn-main" icon="fas fa-magic" onclick={() => this.draft(c)}>
                Taslak Oluştur
              </Button>
            )}
            <div className="AgencyCard-subActions">
              {this.target !== 'showcase' || c.showcase_flag ? (
                <Button className={'Button Button--small' + (c.showcase_flag ? ' Button--primary' : '')} icon="fas fa-star"
                  title={c.showcase_flag ? 'Vitrin işaretini kaldır' : 'Vitrin adayı yap'}
                  onclick={() => api.patch('/candidates/' + c.id, { showcase_flag: !c.showcase_flag }).then(() => this.load())}>
                  {c.showcase_flag ? 'Vitrinde' : 'Vitrin'}
                </Button>
              ) : null}
              <Button className="Button Button--small" icon="fas fa-globe" loading={intel && intel.loading} onclick={() => this.lookupIntel(c)}>Künye</Button>
              <a className="Button Button--small" href={app.route('discussion', { id: c.discussion_id })} target="_blank" rel="noopener">
                <i className="fas fa-external-link-alt" /> Konu
              </a>
              <Button className="Button Button--small AgencyBtn-dismiss" icon="fas fa-times"
                onclick={() => api.patch('/candidates/' + c.id, { status: 'dismissed' }).then(() => this.load())}>Geç</Button>
            </div>
          </div>

          {intel && intel.data ? (
            <div className="AgencyIntel">
              <div className="AgencyIntel-head">
                <span><i className="fas fa-globe" /> Künye & Sosyal Medya</span>
              </div>
              {intel.data.web_summary ? <div className="AgencyIntel-summary">{intel.data.web_summary}</div> : null}
              {intel.data.social_matches && intel.data.social_matches.length > 0 ? (
                <div className="AgencyIntel-matches">
                  <strong>Referans Hesaplarda Paylaşılmış:</strong>
                  {intel.data.social_matches.map((m) => (
                    <a href={m.permalink} target="_blank" rel="noopener">
                      <span>@{m.username} · {m.match_type}</span>
                      <span>♥ {m.likes} · 💬 {m.comments}</span>
                    </a>
                  ))}
                </div>
              ) : <small>Referans Instagram hesaplarında eşleşme yok.</small>}
              {intel.data.web_sources && intel.data.web_sources.length > 0 ? (
                <div className="AgencyIntel-matches">
                  <strong>Web Kaynakları:</strong>
                  {intel.data.web_sources.map((s) => (
                    <a href={s.url} target="_blank" rel="noopener"><span>{s.title}</span><i className="fas fa-external-link-alt" /></a>
                  ))}
                </div>
              ) : null}
              <div className="AgencyIntel-links">
                <a className="Button Button--small" href={intel.data.quick_links.google} target="_blank" rel="noopener"><i className="fab fa-google" /> Google</a>
                <a className="Button Button--small" href={intel.data.quick_links.instagram} target="_blank" rel="noopener"><i className="fab fa-instagram" /> Instagram</a>
                <a className="Button Button--small" href={intel.data.quick_links.youtube} target="_blank" rel="noopener"><i className="fab fa-youtube" /> YouTube</a>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  draft(c, extra = {}) {
    c._busy = true;
    c._pct = 12;
    c._stage = 'Künye & plaka geçmişi okunuyor';
    m.redraw();

    const stages = [
      [30, 'Referans paylaşımlar inceleniyor'],
      [58, 'Özgün spotter metni yazılıyor'],
      [82, 'En iyi paylaşım saati hesaplanıyor'],
      [94, 'Taslak kaydediliyor'],
    ];
    let step = 0;
    const timer = setInterval(() => {
      if (!c._busy) { clearInterval(timer); return; }
      if (step < stages.length) {
        c._pct = stages[step][0];
        c._stage = stages[step][1];
        step++;
      } else if (c._pct < 97) {
        c._pct += 1;
      }
      m.redraw();
    }, 900);

    api.post('/drafts', Object.assign({ candidate_id: c.id, target: this.target }, extra))
      .then((d) => {
        clearInterval(timer);
        c._pct = 100;
        c._stage = 'Taslak hazır!';
        m.redraw();
        setTimeout(() => {
          c._busy = false;
          app.alerts.show({ type: 'success' }, 'Taslak oluşturuldu (' + (d.scheduled_at || '') + ') — Taslaklar & Takvim sekmesine yönlendiriliyorsunuz.');
          m.route.set(app.route('framio.agency-desk'), { tab: 'calendar' });
        }, 350);
      })
      .catch((e) => {
        clearInterval(timer);
        c._busy = false;
        const msg = errorText(e);
        if (msg.includes('plaka') && confirm(msg + '\n\nYeni bir hikâye açısı varsa yine de taslak oluşturulsun mu?')) {
          this.draft(c, { story_exception: true });
        } else {
          app.alerts.show({ type: 'error' }, msg);
        }
        m.redraw();
      });
  }
}
