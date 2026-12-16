import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api } from './api';

export default class ReferencesTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.load();
  }

  load() {
    this.loading = true;
    api.get('/desk/references').then((d) => { this.items = d; this.loading = false; m.redraw(); });
  }

  view() {
    if (this.loading) return <LoadingIndicator />;
    return (
      <div className="AgencyTab">
        <p className="AgencyHelp">Referans hesapların herkese açık gönderileri Instagram'ın resmi Business Discovery API'siyle okunur.
          Açıklamalar kopyalanmaz; yalnızca kalıplar (kanca, uzunluk, soru, etiket, format, saat) çıkarılıp vitrin açıklamalarına yön verir.</p>
        <div className="AgencyTab-toolbar">
          <input className="FormControl" placeholder="@kullaniciadi" value={this.newU || ''} oninput={(e) => (this.newU = e.target.value)} />
          <Button className="Button Button--primary" onclick={() => api.post('/desk/references', { username: this.newU }).then(() => { this.newU = ''; this.load(); })}>Ekle</Button>
          <Button className="Button" icon="fas fa-sync" onclick={() => api.post('/desk/run', { task: 'references' }).then(() => this.load())}>Şimdi analiz et</Button>
        </div>
        {this.items.map((r) => {
          const p = r.style_profile || {};
          return (
            <div className={'AgencyRef' + (r.active ? '' : ' is-off')}>
              <div className="AgencyRef-head">
                <a href={'https://instagram.com/' + r.username} target="_blank" rel="noopener"><strong>@{r.username}</strong></a>
                <span>{(r.followers || 0).toLocaleString('tr-TR')} takipçi</span>
                {p.avg_er ? <span>Ort. etkileşim %{p.avg_er} · En iyi %20: %{p.top_er}</span> : <span>Henüz analiz edilmedi</span>}
                <Button className="Button Button--small" onclick={() => api.post('/desk/references', { username: r.username, action: 'toggle', active: !r.active }).then(() => this.load())}>{r.active ? 'Durdur' : 'Etkinleştir'}</Button>
                <Button className="Button Button--small" icon="fas fa-trash" onclick={() => api.post('/desk/references', { username: r.username, action: 'remove' }).then(() => this.load())} />
              </div>
              {p.summary ? <p className="AgencyStory">{p.summary}</p> : null}
              {p.best_hours && p.best_hours.length ? <small>En iyi saatleri: {p.best_hours.map((h) => h + ':00').join(', ')}</small> : null}
              <ul className="AgencyRef-top">
                {(r.top_media || []).map((m2) => (
                  <li><a href={m2.permalink} target="_blank" rel="noopener">{m2.hook || '(açıklamasız)'}</a> — {m2.type}, {m2.media_type}, {m2.likes} beğeni / {m2.comments} yorum</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    );
  }
}
