import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, fmtDate, errorText } from './api';

const FMT = { IMAGE: 'Görsel', CAROUSEL_ALBUM: 'Albüm', REELS: 'Reels', VIDEO: 'Video' };

export default class ReferencesTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.mode = 'recent'; // recent | priority | accounts
    this.vehicle = 'all'; // all | bus | truck
    this.format = 'all'; // all | reels | post
    this.limit = 16;
    this.preview = null;
    this.ideas = null;
    this.loadingIdeas = false;
    this.load();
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

  generateIdeas() {
    this.loadingIdeas = true;
    m.redraw();
    api.post('/desk/ref-ideas')
      .then((res) => { this.ideas = res || []; this.loadingIdeas = false; m.redraw(); })
      .catch((e) => { this.loadingIdeas = false; alert(errorText(e)); m.redraw(); });
  }

  tile(m2) {
    const isVideo = !!(m2.thumbnail && (m2.media_type === 'REELS' || m2.media_type === 'VIDEO' || String(m2.thumbnail).includes('.mp4')));
    const proxyUrl = m2.thumbnail
      ? app.forum.attribute('apiUrl') + '/framio/social-share/proxy-image?url=' + encodeURIComponent(m2.thumbnail)
      : null;
    return (
      <div className="AgencyPostTile" onclick={() => { this.preview = m2; m.redraw(); }}>
        <div className="AgencyPostTile-img" style={{ backgroundImage: 'linear-gradient(135deg,#1e293b,#0f172a)' }}>
          {m2.thumbnail ? (
            isVideo ? (
              <video
                src={m2.thumbnail + '#t=0.5'}
                muted
                playsinline
                preload="metadata"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <img
                src={m2.thumbnail}
                loading="lazy"
                referrerpolicy="no-referrer"
                onerror={(e) => { if (!e.target.dataset.proxied && proxyUrl) { e.target.dataset.proxied = '1'; e.target.src = proxyUrl; } }}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
              />
            )
          ) : null}
          {isVideo || !m2.thumbnail ? (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255,255,255,.88)', pointerEvents: 'none', textShadow: '0 2px 10px rgba(0,0,0,.6)' }}>
              <i className="fas fa-play-circle" style={{ fontSize: '40px' }} />
            </div>
          ) : null}
          <span className="AgencyPostTile-type">@{m2.username} · {FMT[m2.media_type] || m2.media_type}</span>
          <div className="AgencyPostTile-overlay">
            <span><i className="fas fa-heart" /> {(m2.likes || 0).toLocaleString('tr-TR')}</span>
            <span><i className="fas fa-comment" /> {m2.comments || 0}</span>
            <span>{m2.type}</span>
          </div>
        </div>
        <div className="AgencyPostTile-foot">
          <strong>{m2.hook || '(açıklamasız)'}</strong>
          <small>{fmtDate(m2.posted_at)}</small>
        </div>
      </div>
    );
  }

  view() {
    if (this.loading) return <LoadingIndicator />;
    const recentList = (this.recent || []).filter((x) => {
      if (this.mode === 'priority' && !x.is_priority) return false;
      if (this.vehicle !== 'all' && x.vehicle !== this.vehicle) return false;
      if (this.format === 'reels' && x.media_type !== 'REELS') return false;
      if (this.format === 'post' && x.media_type === 'REELS') return false;
      return true;
    });
    return (
      <div className="AgencyTab">
        <div className="AgencyTab-toolbar">
          <Button className={'Button Button--small' + (this.mode === 'recent' ? ' Button--primary' : '')} icon="fas fa-th" onclick={() => { this.mode = 'recent'; m.redraw(); }}>
            Görsel Akış
          </Button>
          <Button className={'Button Button--small' + (this.mode === 'priority' ? ' Button--primary' : '')} icon="fas fa-star" onclick={() => { this.mode = 'priority'; m.redraw(); }}>
            ★ Öncelikli
          </Button>
          <Button className={'Button Button--small' + (this.mode === 'accounts' ? ' Button--primary' : '')} icon="fas fa-users" onclick={() => { this.mode = 'accounts'; m.redraw(); }}>
            Hesaplar ({this.items.length})
          </Button>
          <Button className="Button Button--primary Button--small" icon="fas fa-lightbulb" loading={this.loadingIdeas} onclick={() => this.generateIdeas()}>
            İçerik Fikri Üret
          </Button>
          <Button className="Button Button--small" icon="fas fa-sync" onclick={() => api.post('/desk/run', { task: 'references' }).then(() => this.load())}>
            Şimdi Analiz Et
          </Button>
        </div>

        <div className="AgencyTab-toolbar">
          {[['all', 'Tüm Araçlar'], ['bus', 'Otobüs'], ['truck', 'Çekici / TIR / Kamyon']].map(([k, l]) => (
            <Button className={'Button Button--small' + (this.vehicle === k ? ' Button--primary' : '')} onclick={() => { this.vehicle = k; m.redraw(); }}>{l}</Button>
          ))}
          {[['all', 'Tüm Formatlar'], ['reels', 'Reels'], ['post', 'Gönderi']].map(([k, l]) => (
            <Button className={'Button Button--small' + (this.format === k ? ' Button--primary' : '')} onclick={() => { this.format = k; m.redraw(); }}>{l}</Button>
          ))}
          <input className="FormControl" placeholder="@kullaniciadi ekle" value={this.newU || ''} oninput={(e) => (this.newU = e.target.value)} />
          <Button className="Button Button--small Button--primary" onclick={() => api.post('/desk/references', { username: this.newU }).then(() => { this.newU = ''; this.load(); })}>Ekle</Button>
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

        {this.mode !== 'accounts' ? (
          recentList.length === 0
            ? <p className="AgencyEmpty">Gösterilecek paylaşım yok. "★ Öncelikli Hesaplar" için önce Hesap Yönetimi'nden yıldızlayabilir veya "Şimdi Analiz Et" diyebilirsiniz.</p>
            : (
              <div>
                <div className="AgencyPostGrid">{recentList.slice(0, this.limit).map((m2) => this.tile(m2))}</div>
                {recentList.length > this.limit ? (
                  <div style={{ textAlign: 'center', marginTop: '16px' }}>
                    <Button className="Button" onclick={() => { this.limit += 16; m.redraw(); }}>
                      Daha Fazla Göster ({recentList.length - this.limit} kaldı)
                    </Button>
                  </div>
                ) : null}
              </div>
            )
        ) : this.items.map((r) => {
          const p = r.style_profile || {};
          return (
            <div className={'AgencyRef' + (r.active ? '' : ' is-off')}>
              <div className="AgencyRef-head">
                <a href={'https://instagram.com/' + r.username} target="_blank" rel="noopener"><strong>@{r.username}</strong></a>
                <span>{(r.followers || 0).toLocaleString('tr-TR')} takipçi</span>
                {p.avg_er ? <span>Ort. ER %{p.avg_er} · En iyi %20: %{p.top_er}</span> : <span>Henüz analiz edilmedi</span>}
                <Button className={'Button Button--small' + (r.is_priority ? ' Button--primary' : '')} icon="fas fa-star"
                  onclick={() => api.post('/desk/references', { username: r.username, action: 'priority', priority: !r.is_priority }).then(() => this.load())}>
                  {r.is_priority ? 'Öncelikli' : 'Öncelikli Yap'}
                </Button>
                <Button className="Button Button--small" onclick={() => api.post('/desk/references', { username: r.username, action: 'toggle', active: !r.active }).then(() => this.load())}>{r.active ? 'Durdur' : 'Etkinleştir'}</Button>
                <Button className="Button Button--small Button--icon" icon="fas fa-trash" aria-label="Sil" onclick={() => api.post('/desk/references', { username: r.username, action: 'remove' }).then(() => this.load())} />
              </div>
              {p.summary ? <p className="AgencyRef-style">{p.summary}</p> : null}
              {p.best_hours && p.best_hours.length ? <small style={{ display: 'block', marginBottom: '10px' }}>En iyi saatleri: {p.best_hours.map((h) => h + ':00').join(', ')}</small> : null}
              <div className="AgencyPostGrid">
                {(r.top_media || []).map((m2) => this.tile(m2))}
              </div>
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
