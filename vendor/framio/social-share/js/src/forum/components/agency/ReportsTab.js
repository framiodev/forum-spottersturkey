import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, DAYS } from './api';

export default class ReportsTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.load();
  }

  load() {
    this.loading = true;
    api.get('/desk/reports').then((d) => { this.items = d; this.loading = false; m.redraw(); });
  }

  view() {
    if (this.loading) return <LoadingIndicator />;
    return (
      <div className="AgencyTab">
        <div className="AgencyTab-toolbar">
          <Button className="Button" icon="fas fa-file-alt" onclick={() => api.post('/desk/reports').then(() => this.load())}>Geçen haftanın raporunu oluştur</Button>
        </div>
        {this.items.length === 0 ? <p className="AgencyEmpty">Henüz rapor yok. Raporlar her pazartesi 08:00'de otomatik oluşur.</p> : this.items.map((r) => this.report(r.body))}
      </div>
    );
  }

  report(b) {
    return (
      <div className="AgencyReport">
        <h3>{b.week_start} – {b.week_end}</h3>
        {Object.values(b.accounts || {}).map((a) => (
          <div className="AgencyReport-acc">
            <strong>@{a.name}</strong> <span className="AgencyTag">{a.role === 'showcase' ? 'Vitrin' : a.role === 'feed' ? 'Yayın' : 'Hesap'}</span>
            <p>Takipçi {(a.followers_start || 0).toLocaleString('tr-TR')} → {(a.followers_end || 0).toLocaleString('tr-TR')} ({a.followers_delta >= 0 ? '+' : ''}{a.followers_delta}) · {(a.posts || 0)} gönderi · {(a.reach || 0).toLocaleString('tr-TR')} erişim · {(a.saves || 0)} kayıt · {(a.comments || 0)} yorum</p>
            {a.best ? <p>En iyi: <a href={a.best.permalink} target="_blank" rel="noopener">{a.best.title}</a> ({a.best.type}, {a.best.saves} kayıt)</p> : null}
            {a.worst ? <p>En zayıf: {a.worst.title} ({(a.worst.reach || 0).toLocaleString('tr-TR')} erişim)</p> : null}
            <p>En iyi saatler: {(a.best_slots || []).map((s) => `${DAYS[s.day]} ${s.hour}:00`).join(', ')}</p>
          </div>
        ))}
        {(b.references || []).length ? (
          <div><strong>Referanslarda öne çıkanlar</strong>
            <ul>{b.references.map((x) => <li><a href={x.permalink} target="_blank" rel="noopener">@{x.username}</a> — {x.type}, {(x.likes || 0).toLocaleString('tr-TR')} beğeni / {x.comments} yorum</li>)}</ul>
          </div>
        ) : null}
        {(b.open_recommendations || []).length ? (
          <div><strong>Açık öneriler</strong><ul>{b.open_recommendations.map((x) => <li>{x.title}</li>)}</ul></div>
        ) : null}
      </div>
    );
  }
}
