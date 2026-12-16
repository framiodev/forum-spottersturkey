import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, errorText } from './api';

const TYPE = {
  gunun_onerisi: ['fas fa-sun', 'Günün önerisi'], seri: ['fas fa-layer-group', 'Seri'], takip: ['fas fa-comments', 'Takip gönderisi'],
  vitrine_tasi: ['fas fa-arrow-up', 'Vitrine taşı'], format: ['fas fa-film', 'Format'], profil: ['fas fa-user-check', 'Profil'],
  dusuk: ['fas fa-chart-line', 'Düşük performans'], isbirligi: ['fas fa-handshake', 'İş birliği'], gundem: ['fas fa-bolt', 'Gündem'],
};

export default class RecommendationsTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.load();
  }

  load() {
    this.loading = true;
    api.get('/desk/recommendations').then((d) => { this.items = d; this.loading = false; m.redraw(); });
  }

  view() {
    if (this.loading) return <LoadingIndicator />;
    return (
      <div className="AgencyTab">
        <div className="AgencyTab-toolbar">
          <Button className="Button" icon="fas fa-sync" onclick={() => api.post('/desk/run', { task: 'actions' }).then(() => this.load())}>Önerileri şimdi üret</Button>
        </div>
        {this.items.length === 0 ? <p className="AgencyEmpty">Açık öneri yok. İstatistikler toplandıkça burada aksiyon önerileri belirecek.</p> :
          this.items.map((r) => {
            const [icon, label] = TYPE[r.type] || ['fas fa-lightbulb', r.type];
            const p = r.payload || {};
            return (
              <div className={'AgencyRec AgencyRec--' + r.type}>
                <i className={icon} />
                <div className="AgencyRec-body">
                  <small>{label}</small>
                  <strong>{r.title}</strong>
                  <p>{r.body}</p>
                  <div className="AgencyActions">
                    {p.permalink ? <a className="Button Button--small" href={p.permalink} target="_blank" rel="noopener">Gönderiyi aç</a> : null}
                    {p.reference ? <a className="Button Button--small" href={p.reference} target="_blank" rel="noopener">Referans gönderi</a> : null}
                    {r.type === 'gunun_onerisi' && p.candidate_id ? (
                      <Button className="Button Button--small Button--primary" onclick={() => this.makeDraft(r, { candidate_id: p.candidate_id, target: p.target, scheduled_at: p.scheduled_at })}>Taslak oluştur</Button>
                    ) : null}
                    {r.type === 'vitrine_tasi' && p.candidate_id ? (
                      <Button className="Button Button--small Button--primary" onclick={() => this.makeDraft(r, { candidate_id: p.candidate_id, target: 'showcase', promotion: true })}>Vitrin taslağı oluştur</Button>
                    ) : null}
                    <Button className="Button Button--small" icon="fas fa-check" onclick={() => this.set(r, 'done')}>Yapıldı</Button>
                    <Button className="Button Button--small" icon="fas fa-times" onclick={() => this.set(r, 'dismissed')}>Geç</Button>
                  </div>
                </div>
              </div>
            );
          })}
      </div>
    );
  }

  makeDraft(r, body) {
    api.post('/drafts', body)
      .then(() => { app.alerts.show({ type: 'success' }, 'Taslak oluşturuldu; Takvim sekmesinden onaylayın.'); this.set(r, 'done'); })
      .catch((e) => app.alerts.show({ type: 'error' }, errorText(e)));
  }

  set(r, status) {
    api.post('/desk/recommendations', { id: r.id, status }).then(() => this.load());
  }
}
