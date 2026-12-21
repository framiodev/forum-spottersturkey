import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, errorText } from './api';

const TYPE = {
  danisman: ['fas fa-robot', 'AI Büyüme Danışmanı'],
  cekim_gorevi: ['fas fa-camera', 'Çekim Görevi (Gündem)'],
  gunun_onerisi: ['fas fa-sun', 'Günün önerisi'], seri: ['fas fa-layer-group', 'Seri'], takip: ['fas fa-comments', 'Takip gönderisi'],
  vitrine_tasi: ['fas fa-arrow-up', 'Vitrine taşı'], format: ['fas fa-film', 'Format'], profil: ['fas fa-user-check', 'Profil'],
  dusuk: ['fas fa-chart-line', 'Düşük performans'], isbirligi: ['fas fa-handshake', 'İş birliği'], gundem: ['fas fa-bolt', 'Gündem'],
};

export default class RecommendationsTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.intelMap = {};
    this.load();
  }

  load() {
    this.loading = true;
    api.get('/desk/recommendations').then((d) => { this.items = d; this.loading = false; m.redraw(); });
  }

  lookupIntel(r) {
    const p = r.payload || {};
    this.intelMap[r.id] = { loading: true };
    m.redraw();
    api.post('/desk/intel', {
      candidate_id: p.candidate_id || 0,
      plate: p.plate || null,
      company: p.company || null,
      model: p.model || null,
      title: r.title,
    }).then((d) => {
      this.intelMap[r.id] = { loading: false, data: d };
      m.redraw();
    }).catch((e) => {
      this.intelMap[r.id] = { loading: false, error: errorText(e) };
      m.redraw();
    });
  }

  view() {
    if (this.loading) return <LoadingIndicator />;
    return (
      <div className="AgencyTab">
        <div className="AgencyTab-toolbar">
          <Button className="Button Button--primary" icon="fas fa-robot" loading={this.advising} onclick={() => this.runAdvisor()}>
            AI Büyüme Danışmanını Çalıştır
          </Button>
          <Button className="Button" icon="fas fa-bolt" loading={this.trending} onclick={() => this.runTrends()}>
            Sektör Gündemi & Çekim Radarı
          </Button>
          <Button className="Button" icon="fas fa-sync" onclick={() => api.post('/desk/run', { task: 'actions' }).then(() => this.load())}>Önerileri şimdi üret</Button>
        </div>
        {this.items.length === 0 ? <p className="AgencyEmpty">Açık öneri yok. İstatistikler toplandıkça burada aksiyon önerileri belirecek.</p> :
          this.items.map((r) => {
            const [icon, label] = TYPE[r.type] || ['fas fa-lightbulb', r.type];
            const p = r.payload || {};
            const intel = this.intelMap[r.id];
            return (
              <div className={'AgencyRec AgencyRec--' + r.type}>
                {p.image
                  ? <div className="AgencyRec-thumb" style={{ backgroundImage: `url(${p.image})` }} />
                  : <i className={icon} />}
                <div className="AgencyRec-body">
                  <div className="AgencyMeta">
                    <small>{label}</small>
                    {p.plate ? <span className="AgencyTag">{p.plate}</span> : null}
                    {p.score ? <span className="AgencyTag AgencyTag--hot">Puan {p.score}</span> : null}
                  </div>
                  <strong>{r.title}</strong>
                  <p>{r.body}</p>
                  <div className="AgencyActions">
                    {p.permalink ? <a className="Button Button--small" href={p.permalink} target="_blank" rel="noopener">Gönderiyi aç</a> : null}
                    {p.discussion_id ? <a className="Button Button--small" href={app.route('discussion', { id: p.discussion_id })} target="_blank" rel="noopener">Foruma git</a> : null}
                    {p.reference ? <a className="Button Button--small" href={p.reference} target="_blank" rel="noopener">Referans gönderi</a> : null}
                    {r.type === 'gunun_onerisi' && p.candidate_id ? (
                      <Button className="Button Button--small Button--primary" icon="fas fa-magic" onclick={() => this.makeDraft(r, { candidate_id: p.candidate_id, target: p.target, scheduled_at: p.scheduled_at })}>Taslak oluştur</Button>
                    ) : null}
                    {r.type === 'vitrine_tasi' && p.candidate_id ? (
                      <Button className="Button Button--small Button--primary" icon="fas fa-magic" onclick={() => this.makeDraft(r, { candidate_id: p.candidate_id, target: 'showcase', promotion: true })}>Vitrin taslağı oluştur</Button>
                    ) : null}
                    {p.candidate_id ? (
                      <Button className="Button Button--small" icon="fas fa-globe" loading={intel && intel.loading} onclick={() => this.lookupIntel(r)}>Künyeyi İnternette Ara</Button>
                    ) : null}
                    <Button className="Button Button--small" icon="fas fa-check" onclick={() => this.set(r, 'done')}>Yapıldı</Button>
                    <Button className="Button Button--small" icon="fas fa-times" onclick={() => this.set(r, 'dismissed')}>Geç</Button>
                  </div>

                  {intel && intel.data ? (
                    <div className="AgencyIntel">
                      <div className="AgencyIntel-head">
                        <span><i className="fas fa-globe" /> Künye & Sosyal Medya İstihbaratı</span>
                      </div>
                      {intel.data.web_summary ? <div className="AgencyIntel-summary">{intel.data.web_summary}</div> : null}
                      {intel.data.social_matches && intel.data.social_matches.length > 0 ? (
                        <div className="AgencyIntel-matches">
                          <strong>Referans Instagram Eşleşmeleri:</strong>
                          {intel.data.social_matches.map((m) => (
                            <a href={m.permalink} target="_blank" rel="noopener">
                              <span>@{m.username} · {m.match_type}</span>
                              <span>♥ {m.likes} · 💬 {m.comments}</span>
                            </a>
                          ))}
                        </div>
                      ) : <small>Referans Instagram hesaplarında birebir eşleşme bulunamadı.</small>}
                      <div className="AgencyIntel-links">
                        <a className="Button Button--small" href={intel.data.quick_links.google} target="_blank" rel="noopener"><i className="fab fa-google" /> Google</a>
                        <a className="Button Button--small" href={intel.data.quick_links.instagram} target="_blank" rel="noopener"><i className="fab fa-instagram" /> Instagram'da Ara</a>
                        <a className="Button Button--small" href={intel.data.quick_links.youtube} target="_blank" rel="noopener"><i className="fab fa-youtube" /> YouTube</a>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
      </div>
    );
  }

  runAdvisor() {
    this.advising = true;
    m.redraw();
    api.post('/desk/advise')
      .then((res) => {
        this.advising = false;
        app.alerts.show({ type: 'success' }, `AI Büyüme Danışmanı ${(res || []).length} yeni stratejik öneri üretti.`);
        this.load();
      })
      .catch((e) => {
        this.advising = false;
        app.alerts.show({ type: 'error' }, errorText(e));
        m.redraw();
      });
  }

  runTrends() {
    this.trending = true;
    m.redraw();
    api.post('/desk/trends')
      .then((res) => {
        this.trending = false;
        app.alerts.show({ type: 'success' }, `Sektör gündem radarı ${(res || []).length} gündem maddesi / çekim görevi tespit etti.`);
        this.load();
      })
      .catch((e) => {
        this.trending = false;
        app.alerts.show({ type: 'error' }, errorText(e));
        m.redraw();
      });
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
