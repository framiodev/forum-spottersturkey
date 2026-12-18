import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, fmtDate, errorText } from './api';

const FMT = { IMAGE: 'Görsel', CAROUSEL_ALBUM: 'Albüm', REELS: 'Reels', VIDEO: 'Video' };

export default class ReferencesTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.mode = 'recent'; // recent (tarihe göre) | accounts (hesaplara göre)
    this.preview = null;
    this.ideas = null;
    this.loadingIdeas = false;
    this.load();
  }

  generateIdeas() {
    this.loadingIdeas = true;
    m.redraw();
    api.post('/desk/ref-ideas')
      .then((res) => { this.ideas = res || []; this.loadingIdeas = false; m.redraw(); })
      .catch((e) => { this.loadingIdeas = false; alert(errorText(e)); m.redraw(); });
  }

  load() {
    this.loading = true;
    api.get('/desk/references').then((d) => {
      this.items = Array.isArray(d) ? d : (d.accounts || []);
      this.recent = Array.isArray(d) ? [] : (d.recent || []);
      this.loading = false;
      m.redraw();
    });
  }

  view() {
    if (this.loading) return <LoadingIndicator />;
    return (
      <div className="AgencyTab">
        <p className="AgencyHelp">Referans hesapların herkese açık gönderileri Instagram'ın resmi Business Discovery API'siyle okunur.
          Açıklamalar kopyalanmaz; yalnızca kalıplar (kanca, uzunluk, soru, etiket, format, saat) çıkarılıp vitrin açıklamalarına yön verir.</p>
        <div className="AgencyTab-toolbar">
          <Button className={'Button Button--small' + (this.mode === 'recent' ? ' Button--primary' : '')} icon="fas fa-clock" onclick={() => { this.mode = 'recent'; m.redraw(); }}>
            Son Paylaşımlar (Tarihe Göre)
          </Button>
          <Button className={'Button Button--small' + (this.mode === 'accounts' ? ' Button--primary' : '')} icon="fas fa-users" onclick={() => { this.mode = 'accounts'; m.redraw(); }}>
            Hesaplara Göre ({this.items.length})
          </Button>
          <input className="FormControl" placeholder="@kullaniciadi" value={this.newU || ''} oninput={(e) => (this.newU = e.target.value)} />
          <Button className="Button Button--primary" onclick={() => api.post('/desk/references', { username: this.newU }).then(() => { this.newU = ''; this.load(); })}>Ekle</Button>
          <Button className="Button Button--primary Button--small" icon="fas fa-lightbulb" loading={this.loadingIdeas} onclick={() => this.generateIdeas()}>
            Referanslardan İçerik Fikri Üret
          </Button>
          <Button className="Button" icon="fas fa-sync" onclick={() => api.post('/desk/run', { task: 'references' }).then(() => this.load())}>Şimdi analiz et</Button>
        </div>

        {this.ideas && this.ideas.length > 0 ? (
          <div className="AgencyRef" style={{ borderColor: 'var(--primary-color)' }}>
            <div className="AgencyRef-head">
              <strong><i className="fas fa-lightbulb" /> Referanslara Göre Önerilen Yeni İçerik & Çekim Fikirleri</strong>
            </div>
            <div className="AgencyGrid2">
              {this.ideas.map((id) => (
                <div className="AgencyRef-style" style={{ marginBottom: 0 }}>
                  <div className="AgencyMeta" style={{ marginBottom: '6px' }}>
                    <span className="AgencyTag AgencyTag--showcase">{id.target}</span>
                    <span className="AgencyTag AgencyTag--hot">{id.format}</span>
                    {id.inspired_by ? <span className="AgencyTag">{id.inspired_by}</span> : null}
                  </div>
                  <strong style={{ display: 'block', marginBottom: '4px' }}>{id.title}</strong>
                  <p style={{ margin: 0 }}>{id.idea}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {this.mode === 'recent' ? (
          <div className="AgencyRef">
            <ul className="AgencyRef-media">
              {(this.recent || []).map((m2) => (
                <li>
                  <a href={m2.permalink} onclick={(e) => { e.preventDefault(); this.preview = m2; m.redraw(); }}>
                    <strong style={{ marginRight: '6px' }}>@{m2.username}</strong>
                    {m2.hook || '(açıklamasız)'}
                  </a>
                  <div className="AgencyMeta" style={{ alignItems: 'center' }}>
                    <small>{fmtDate(m2.posted_at)}</small>
                    <span className="AgencyTag">{m2.type}</span>
                    <span className="AgencyTag AgencyTag--showcase">{FMT[m2.media_type] || m2.media_type}</span>
                    <span className="AgencyTag">♥ {(m2.likes || 0).toLocaleString('tr-TR')} · 💬 {m2.comments}</span>
                    <Button className="Button Button--small" icon="fas fa-eye" onclick={() => { this.preview = m2; m.redraw(); }}>İzle / Gör</Button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : this.items.map((r) => {
          const p = r.style_profile || {};
          return (
            <div className={'AgencyRef' + (r.active ? '' : ' is-off')}>
              <div className="AgencyRef-head">
                <a href={'https://instagram.com/' + r.username} target="_blank" rel="noopener"><strong>@{r.username}</strong></a>
                <span>{(r.followers || 0).toLocaleString('tr-TR')} takipçi</span>
                {p.avg_er ? <span>Ort. etkileşim %{p.avg_er} · En iyi %20: %{p.top_er}</span> : <span>Henüz analiz edilmedi</span>}
                <Button className="Button Button--small" onclick={() => api.post('/desk/references', { username: r.username, action: 'toggle', active: !r.active }).then(() => this.load())}>{r.active ? 'Durdur' : 'Etkinleştir'}</Button>
                <Button className="Button Button--small Button--icon" icon="fas fa-trash" aria-label="Sil" onclick={() => api.post('/desk/references', { username: r.username, action: 'remove' }).then(() => this.load())} />
              </div>
              {p.summary ? <p className="AgencyRef-style">{p.summary}</p> : null}
              {p.best_hours && p.best_hours.length ? <small style={{ display: 'block', marginBottom: '8px' }}>En iyi saatleri: {p.best_hours.map((h) => h + ':00').join(', ')}</small> : null}
              <ul className="AgencyRef-media">
                {(r.top_media || []).map((m2) => (
                  <li>
                    <a href={m2.permalink} onclick={(e) => { e.preventDefault(); this.preview = Object.assign({ username: r.username }, m2); m.redraw(); }}>
                      <i className="fab fa-instagram" style={{ marginRight: '6px' }} />
                      {m2.hook || '(açıklamasız)'}
                    </a>
                    <div className="AgencyMeta" style={{ alignItems: 'center' }}>
                      <span className="AgencyTag">{m2.type}</span>
                      <span className="AgencyTag AgencyTag--showcase">{FMT[m2.media_type] || m2.media_type}</span>
                      <span className="AgencyTag">♥ {(m2.likes || 0).toLocaleString('tr-TR')} · 💬 {m2.comments}</span>
                      <Button className="Button Button--small" icon="fas fa-eye"
                        onclick={() => { this.preview = Object.assign({ username: r.username }, m2); m.redraw(); }}>
                        İzle / Gör
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}

        {this.preview ? (
          <div className="AgencyModalBackdrop" onclick={() => { this.preview = null; m.redraw(); }}>
            <div className="AgencyModal" style={{ maxWidth: '500px' }} onclick={(e) => e.stopPropagation()}>
              <button className="AgencyModal-close" onclick={() => { this.preview = null; m.redraw(); }} aria-label="Kapat">×</button>
              <div className="AgencyMeta" style={{ marginBottom: '12px' }}>
                <strong>@{this.preview.username}</strong>
                <span className="AgencyTag">{this.preview.type}</span>
                <span className="AgencyTag AgencyTag--showcase">{FMT[this.preview.media_type] || this.preview.media_type}</span>
                <span className="AgencyTag AgencyTag--ok">♥ {(this.preview.likes || 0).toLocaleString('tr-TR')} · 💬 {this.preview.comments}</span>
              </div>
              {this.preview.permalink && /instagram\.com\/(p|reel|tv)\//i.test(this.preview.permalink) ? (
                <div className="AgencyIgCard-embed">
                  <iframe
                    key={'ref-' + this.preview.permalink}
                    src={this.preview.permalink.replace(/\/?(\?.*)?$/, '/embed/captioned/')}
                    style={{ width: '100%', height: '580px', border: '1px solid var(--control-bg)', borderRadius: '12px', background: '#fff' }}
                    frameborder="0"
                    scrolling="yes"
                    allowtransparency="true"
                  />
                </div>
              ) : null}
              <div className="AgencyActions" style={{ marginTop: '10px' }}>
                <a className="Button Button--primary Button--small" href={this.preview.permalink} target="_blank" rel="noopener">
                  <i className="fab fa-instagram" /> Instagram'da Aç
                </a>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }
}
