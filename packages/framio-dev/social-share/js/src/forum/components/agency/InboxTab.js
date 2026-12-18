import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, fmtDate, errorText } from './api';

const CATS = [['', 'Tümü'], ['marka', 'Marka / firma'], ['bilgi', 'Bilgi katkısı'], ['soru', 'Soru'], ['diger', 'Diğer'], ['spam', 'Spam']];
const CAT_LABEL = Object.fromEntries(CATS.slice(1));

export default class InboxTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.category = '';
    this.load();
  }

  load() {
    this.loading = true;
    api.get('/desk/inbox', { category: this.category }).then((d) => { this.items = d; this.loading = false; m.redraw(); });
  }

  view() {
    if (this.loading) return <LoadingIndicator />;
    return (
      <div className="AgencyTab">
        <div className="AgencyTab-toolbar">
          {CATS.map(([k, l]) => <Button className={'Button' + (this.category === k ? ' Button--primary' : '')} onclick={() => { this.category = k; this.load(); }}>{l}</Button>)}
          <Button className="Button" icon="fas fa-sync" onclick={() => api.post('/desk/run', { task: 'inbox' }).then(() => this.load())}>Yenile</Button>
        </div>
        {this.items.length === 0 ? <p className="AgencyEmpty">Yeni yorum veya etiket yok.</p> : this.items.map((i) => (
          <div className={'AgencyInbox is-' + i.category}>
            <div className="AgencyMeta">
              <span className="AgencyTag">{i.kind === 'mention' ? 'Etiket' : 'Yorum'}</span>
              <span className="AgencyTag">{CAT_LABEL[i.category] || i.category}</span>
              <strong>@{i.username}</strong> <small>{fmtDate(i.posted_at)}</small>
              {i.permalink ? <a href={i.permalink} target="_blank" rel="noopener"> gönderi ↗</a> : null}
            </div>
            <p>{i.text}</p>
            {i.kind === 'comment' ? (
              <div className="AgencyInbox-reply">
                <input className="FormControl" placeholder="Yanıt yazın (onayınızla gönderilir)" value={i._reply || ''} oninput={(e) => (i._reply = e.target.value)} />
                <Button className="Button Button--small Button--primary" onclick={() => this.reply(i)}>Yanıtla</Button>
              </div>
            ) : null}
            <div className="AgencyActions">
              {i.category === 'bilgi' ? (
                <Button className="Button Button--small" icon="fas fa-share" onclick={() => this.forward(i)}>Foruma not olarak ekle</Button>
              ) : null}
              <select className="FormControl AgencySelect" value={i.category} onchange={(e) => api.post('/desk/inbox', { id: i.id, category: e.target.value }).then(() => this.load())}>
                {CATS.slice(1).map(([k, l]) => <option value={k}>{l}</option>)}
              </select>
              <Button className="Button Button--small" icon="fas fa-archive" onclick={() => api.post('/desk/inbox', { id: i.id, action: 'archive' }).then(() => this.load())}>Arşivle</Button>
            </div>
          </div>
        ))}
      </div>
    );
  }

  reply(i) {
    if (!i._reply || !confirm(`@${i.username} kullanıcısına şu yanıt gönderilsin mi?\n\n${i._reply}`)) return;
    api.post('/desk/inbox', { id: i.id, action: 'reply', message: i._reply })
      .then((r) => { app.alerts.show({ type: r.ok ? 'success' : 'error' }, r.ok ? 'Yanıt gönderildi.' : 'Yanıt gönderilemedi.'); this.load(); })
      .catch((e) => app.alerts.show({ type: 'error' }, errorText(e)));
  }

  forward(i) {
    const input = prompt('Notun ekleneceği forum konusunun numarası veya bağlantısı (ör. .../d/1234):');
    if (!input) return;
    const id = parseInt((String(input).match(/\/d\/(\d+)/) || [null, input])[1], 10);
    if (!id) return;
    api.post('/desk/inbox', { id: i.id, action: 'forward', discussion_id: id })
      .then(() => { app.alerts.show({ type: 'success' }, 'Foruma eklendi.'); this.load(); })
      .catch((e) => app.alerts.show({ type: 'error' }, errorText(e)));
  }
}
