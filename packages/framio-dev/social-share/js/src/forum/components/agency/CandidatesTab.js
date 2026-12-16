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
    this.load();
  }

  load() {
    this.loading = true;
    api.get('/candidates', { target: this.target, limit: 40 }).then((d) => {
      this.items = d;
      this.loading = false;
      m.redraw();
    });
  }

  view() {
    return (
      <div className="AgencyTab">
        <div className="AgencyTab-toolbar">
          {[['showcase', 'Vitrin (@spottersturkey)'], ['feed', 'Yayın (@spottersturkeycom)']].map(([k, l]) => (
            <Button className={'Button' + (this.target === k ? ' Button--primary' : '')} onclick={() => { this.target = k; this.load(); }}>{l}</Button>
          ))}
          <Button className="Button" icon="fas fa-sync" onclick={() => api.post('/desk/run', { task: 'scan' }).then(() => this.load())}>Forumu şimdi tara</Button>
        </div>
        {this.loading ? <LoadingIndicator /> : (
          this.items.length === 0 ? <p className="AgencyEmpty">Bu hesap için bekleyen aday yok.</p> :
          <div className="AgencyCards">{this.items.map((c) => this.card(c))}</div>
        )}
      </div>
    );
  }

  card(c) {
    const b = c.score_breakdown || {};
    return (
      <div className={'AgencyCard' + (c.showcase_flag ? ' is-showcase' : '')}>
        <a href={app.route('discussion', { id: c.discussion_id })} className="AgencyCard-img" style={{ backgroundImage: `url(${c.images[0]})` }}>
          <span className="AgencyScore">{c.score}</span>
        </a>
        <div className="AgencyCard-body">
          <strong>{c.title}</strong>
          <div className="AgencyMeta">
            {c.plate ? <span className="AgencyTag">{c.plate}</span> : null}
            {c.plate_firms > 1 ? <span className="AgencyTag AgencyTag--hot">{c.plate_firms} firma geçmişi</span> : null}
            {c.in_portfolio ? <span className="AgencyTag AgencyTag--ok">Portfolyoda</span> : null}
            {(c.story_signals || []).map((s) => <span className="AgencyTag">{SIGNAL[s] || s}</span>)}
          </div>
          {Array.isArray(b.firms) && b.firms.length > 1 ? <p className="AgencyStory">Hikâye: {b.firms.join(' → ')}</p> : null}
          <p className="AgencyBreak">Hikâye {b.story} · Görsel {b.visual} · Kalıp {b.pattern} · Forum {b.forum} · Güncellik {b.fresh}</p>
          <div className="AgencyActions">
            <Button className={'Button Button--small' + (c.showcase_flag ? ' Button--primary' : '')} icon="fas fa-star"
              onclick={() => api.patch('/candidates/' + c.id, { showcase_flag: !c.showcase_flag }).then(() => this.load())}>
              {c.showcase_flag ? 'Vitrin adayı' : 'Vitrin adayı yap'}
            </Button>
            <Button className="Button Button--small Button--primary" icon="fas fa-magic" loading={c._busy} onclick={() => this.draft(c)}>Taslak oluştur</Button>
            <Button className="Button Button--small" icon="fas fa-times"
              onclick={() => api.patch('/candidates/' + c.id, { status: 'dismissed' }).then(() => this.load())}>Geç</Button>
          </div>
        </div>
      </div>
    );
  }

  draft(c, extra = {}) {
    c._busy = true;
    api.post('/drafts', Object.assign({ candidate_id: c.id, target: this.target }, extra))
      .then((d) => {
        app.alerts.show({ type: 'success' }, 'Taslak hazır: ' + (d.scheduled_at || '') + ' — Takvim sekmesinden onaylayın.');
        this.load();
      })
      .catch((e) => {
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
