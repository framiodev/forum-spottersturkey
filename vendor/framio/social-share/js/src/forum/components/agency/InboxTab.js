import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, fmtDate, errorText } from './api';

const CATS = [['', 'Tümü'], ['marka', 'Firma / Marka / Kaptan'], ['bilgi', 'Bilgi / Künye Katkısı'], ['soru', 'Cevap Bekleyen Soru'], ['diger', 'Spotter / Topluluk'], ['spam', 'Spam']];
const CAT_LABEL = Object.fromEntries(CATS.slice(1));

export default class InboxTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.category = '';
    this.kind = 'all'; // all | comment | mention
    this.status = 'new'; // new | archived
    this.sortDir = 'desc'; // desc (en yeni) | asc (en eski)
    this.selectedId = null;
    this.matches = {};
    this.load();
  }

  load() {
    this.loading = true;
    api.get('/desk/inbox', { status: this.status }).then((d) => {
      this.allItems = d || [];
      this.loading = false;
      const visible = this.filtered();
      if (!visible.find((x) => x.id === this.selectedId)) {
        this.selectedId = visible[0] ? visible[0].id : null;
      }
      m.redraw();
    });
  }

  filtered() {
    const arr = (this.allItems || []).filter((i) => {
      if (this.category && i.category !== this.category) return false;
      if (this.kind !== 'all' && i.kind !== this.kind) return false;
      return true;
    });
    return arr.sort((a, b) => {
      const ta = new Date(String(a.posted_at || '').replace(' ', 'T')).getTime() || 0;
      const tb = new Date(String(b.posted_at || '').replace(' ', 'T')).getTime() || 0;
      return this.sortDir === 'desc' ? tb - ta : ta - tb;
    });
  }

  countKind(k) {
    return (this.allItems || []).filter((i) => k === 'all' || i.kind === k).length;
  }

  view() {
    if (this.loading) return <LoadingIndicator />;
    const list = this.filtered();
    const active = list.find((x) => x.id === this.selectedId) || list[0] || null;
    if (active && active.id !== this.selectedId) this.selectedId = active.id;

    return (
      <div className="AgencyTab">
        <div className="AgencyTab-toolbar">
          {[['all', 'Tümü'], ['comment', 'Yorumlar'], ['mention', 'Etiketler']].map(([k, l]) => (
            <Button className={'Button Button--small' + (this.status === 'new' && this.kind === k ? ' Button--primary' : '')}
              onclick={() => {
                const needLoad = this.status !== 'new';
                this.status = 'new'; this.kind = k;
                if (needLoad) { this.load(); } else { const v = this.filtered(); this.selectedId = v[0] ? v[0].id : null; m.redraw(); }
              }}>
              {l} ({this.countKind(k)})
            </Button>
          ))}
          <Button className={'Button Button--small' + (this.status === 'archived' ? ' Button--primary' : '')} icon="fas fa-archive"
            onclick={() => { this.status = 'archived'; this.kind = 'all'; this.load(); }}>
            Arşiv
          </Button>
          <select className="FormControl AgencySelect" style={{ width: 'auto', minWidth: '150px' }} value={this.category}
            onchange={(e) => { this.category = e.target.value; const v = this.filtered(); this.selectedId = v[0] ? v[0].id : null; m.redraw(); }}>
            <option value="">Tüm kategoriler</option>
            {CATS.slice(1).map(([k, l]) => <option value={k}>{l}</option>)}
          </select>
          <select className="FormControl AgencySelect" style={{ width: 'auto', minWidth: '130px' }} value={this.sortDir}
            onchange={(e) => { this.sortDir = e.target.value; m.redraw(); }}>
            <option value="desc">En yeni önce</option>
            <option value="asc">En eski önce</option>
          </select>
          <Button className="Button Button--small" icon="fas fa-sync" onclick={() => api.post('/desk/run', { task: 'inbox' }).then(() => this.load())}>Yenile</Button>
        </div>

        {list.length === 0 ? <p className="AgencyEmpty">Bu filtrede yorum veya etiket yok.</p> : (
          <div className="AgencyInboxSplit">
            <div className="AgencyInboxList">
              {list.map((i) => (
                <div className={'AgencyInboxRow' + (active && active.id === i.id ? ' is-active' : '')}
                  onclick={() => { this.selectedId = i.id; m.redraw(); }}>
                  <div className="AgencyInboxRow-avatar">{(i.username || '?')[0].toUpperCase()}</div>
                  <div className="AgencyInboxRow-body">
                    <div className="AgencyInboxRow-top">
                      <strong>@{i.username}</strong>
                      <small>{fmtDate(i.posted_at)}</small>
                    </div>
                    <div className="AgencyInboxRow-tags">
                      <span className="AgencyTag">{i.kind === 'mention' ? 'Etiket' : 'Yorum'}</span>
                      <span className={'AgencyTag ' + (i.category === 'marka' ? 'AgencyTag--hot' : i.category === 'soru' ? 'AgencyTag--showcase' : '')}>
                        {CAT_LABEL[i.category] || i.category}
                      </span>
                    </div>
                    <p>{(i.text || '').replace(/\s+/g, ' ').slice(0, 85)}</p>
                  </div>
                </div>
              ))}
            </div>

            {active ? this.detail(active) : null}
          </div>
        )}
      </div>
    );
  }

  detail(i) {
    const matchInfo = this.matches[i.id];
    const hasEmbed = !!(i.permalink && /instagram\.com\/(p|reel|tv)\//i.test(i.permalink));
    const postComments = i.media_id
      ? (this.allItems || []).filter((x) => x.kind === 'comment' && x.media_id === i.media_id)
      : (i.kind === 'comment' ? [i] : []);
    return (
      <div className="AgencyInboxDetail">
        <div className="AgencyInboxDetail-head">
          <div>
            <strong>@{i.username}</strong>
            <small> · {fmtDate(i.posted_at)}</small>
          </div>
          <div className="AgencyMeta">
            <span className="AgencyTag">{i.kind === 'mention' ? 'Etiket' : 'Yorum'}</span>
            <span className="AgencyTag">{CAT_LABEL[i.category] || i.category}</span>
            {i.permalink ? <a className="Button Button--small" href={i.permalink} target="_blank" rel="noopener"><i className="fab fa-instagram" /> Gönderi</a> : null}
          </div>
        </div>

        <div className="AgencyIgCard">
          {hasEmbed ? (
            <div className="AgencyIgCard-embed">
              <iframe
                key={'ig-' + i.id}
                src={i.permalink.replace(/\/?(\?.*)?$/, '/embed/captioned/')}
                frameborder="0"
                scrolling="yes"
                allowtransparency="true"
              />
            </div>
          ) : (i.thumbnail ? (
            <a href={i.permalink || '#'} target="_blank" rel="noopener" className="AgencyIgCard-img">
              <img src={i.thumbnail} loading="lazy" />
            </a>
          ) : null)}

          {i.kind === 'comment' ? (
            <div className="AgencyIgCard-comments">
              <div className="AgencyIgCard-commentsTitle">Bu gönderideki yorumlar ({postComments.length})</div>
              {postComments.map((c) => (
                <div className={'AgencyIgCard-comment' + (c.id === i.id ? ' is-selected' : '')}
                  onclick={() => { this.selectedId = c.id; m.redraw(); }}>
                  <strong>{c.username}</strong> {c.text}
                  {c.id === i.id ? <span className="AgencyIgCard-pill">Seçili</span> : null}
                </div>
              ))}
            </div>
          ) : (!hasEmbed ? (
            <div className="AgencyIgCard-comments">
              <div className="AgencyIgCard-comment is-selected"><strong>{i.username}</strong> {i.text}</div>
            </div>
          ) : null)}

          {i.kind === 'comment' ? (
            <div className="AgencyIgCard-reply">
              <textarea className="FormControl" rows="2" placeholder="Yanıt yazın (onayınızla Instagram'a gönderilir)..."
                value={i._reply || ''} oninput={(e) => (i._reply = e.target.value)} />
              <div className="AgencyIgCard-replyActions">
                <Button className="Button Button--small" icon="fas fa-robot" loading={i._suggesting} onclick={() => this.suggestReply(i)}>AI Yanıt Öner</Button>
                <Button className="Button Button--small Button--primary" icon="fas fa-paper-plane" onclick={() => this.reply(i)}>Yanıtla</Button>
              </div>
            </div>
          ) : null}
        </div>

        <div className="AgencyInboxDetail-footer">
          <select className="FormControl AgencySelect" value={i.category}
            onchange={(e) => api.post('/desk/inbox', { id: i.id, category: e.target.value }).then(() => this.load())}>
            {CATS.slice(1).map(([k, l]) => <option value={k}>{l}</option>)}
          </select>
          <Button className="Button Button--small" icon="fas fa-share" loading={matchInfo && matchInfo.loading} onclick={() => this.findAndForward(i)}>
            Foruma Not Ekle
          </Button>
          <Button className="Button Button--small" icon="fas fa-archive"
            onclick={() => api.post('/desk/inbox', { id: i.id, action: this.status === 'archived' ? 'new' : 'archive' }).then(() => this.load())}>
            {this.status === 'archived' ? 'Geri Al' : 'Arşivle'}
          </Button>
        </div>

        {matchInfo && !matchInfo.loading ? (
          <div className="AgencyIntel">
            <div className="AgencyIntel-head">
              <span><i className="fas fa-link" /> Foruma Eklenecek Konuyu Seç {matchInfo.plate ? `(${matchInfo.plate})` : ''}</span>
            </div>
            {(matchInfo.discussions || []).length > 0 ? (
              <div className="AgencyIntel-matches">
                {matchInfo.discussions.map((d) => (
                  <a href="#" onclick={(e) => { e.preventDefault(); this.forwardToId(i, d.id); }}>
                    <span>#{d.id} · {d.title}</span>
                    <span>Ekle →</span>
                  </a>
                ))}
              </div>
            ) : <small>Plaka ile eşleşen forum konusu bulunamadı.</small>}
            <Button className="Button Button--small" onclick={() => this.forwardManual(i)}>Konu numarasını elle gir</Button>
          </div>
        ) : null}
      </div>
    );
  }

  suggestReply(i) {
    i._suggesting = true;
    m.redraw();
    api.post('/desk/inbox', { id: i.id, action: 'suggest_reply' })
      .then((r) => { i._suggesting = false; i._reply = r.reply || ''; m.redraw(); })
      .catch((e) => { i._suggesting = false; app.alerts.show({ type: 'error' }, errorText(e)); m.redraw(); });
  }

  reply(i) {
    if (!i._reply || !confirm(`@${i.username} kullanıcısına şu yanıt gönderilsin mi?\n\n${i._reply}`)) return;
    api.post('/desk/inbox', { id: i.id, action: 'reply', message: i._reply })
      .then((r) => { app.alerts.show({ type: r.ok ? 'success' : 'error' }, r.ok ? 'Yanıt gönderildi.' : 'Yanıt gönderilemedi.'); this.load(); })
      .catch((e) => app.alerts.show({ type: 'error' }, errorText(e)));
  }

  findAndForward(i) {
    this.matches[i.id] = { loading: true };
    m.redraw();
    api.post('/desk/inbox', { id: i.id, action: 'find_discussion' })
      .then((r) => { this.matches[i.id] = { loading: false, plate: r.plate, discussions: r.discussions || [] }; m.redraw(); })
      .catch(() => { this.matches[i.id] = { loading: false, discussions: [] }; m.redraw(); });
  }

  forwardToId(i, id) {
    api.post('/desk/inbox', { id: i.id, action: 'forward', discussion_id: id })
      .then(() => { app.alerts.show({ type: 'success' }, 'Foruma eklendi.'); this.load(); })
      .catch((e) => app.alerts.show({ type: 'error' }, errorText(e)));
  }

  forwardManual(i) {
    const input = prompt('Notun ekleneceği forum konusunun numarası veya bağlantısı (ör. .../d/1234):');
    if (!input) return;
    const id = parseInt((String(input).match(/\/d\/(\d+)/) || [null, input])[1], 10);
    if (id) this.forwardToId(i, id);
  }
}
