import { nf, Photo, canEmbed, choose, embed, get, icon, load, outside, pickMenu, post, shortDate, waiting, work } from './shared';
import { say } from '../util';

const TOPICS = [['', 'Bütün konular'], ['soru', 'Soru'], ['marka', 'Firma ve marka'], ['bilgi', 'Bilgi ve künye'], ['diger', 'Topluluk'], ['spam', 'İstenmeyen']];

/** Instagram yorumları ve etiketlemeler; düzen Mesajlar ekranıyla aynı */
export default class Inbox {
  oninit({ attrs }) {
    this.desk = attrs.desk;
    Object.assign(this, { kind: 'all', topic: '', acc: '', order: 'new', status: 'new', sel: attrs.message || null, text: {}, ideas: {}, found: {}, dead: {} });
    this.load();
  }

  load() {
    return load(this, async (fresh) => { const items = await get('/desk/inbox', { status: this.status }); if (fresh()) this.items = items || []; });
  }

  list() {
    const at = (i) => new Date(String(i.posted_at || '').replace(' ', 'T')).getTime() || 0;
    return (this.items || []).filter((i) => (this.kind === 'all' || i.kind === this.kind) && (!this.topic || i.category === this.topic) && (!this.acc || String(i.account_key) === this.acc))
      .sort((a, b) => (this.order === 'new' ? at(b) - at(a) : at(a) - at(b)));
  }

  /** Listeden çıkan kaydın yerine sıradakini seçer */
  drop(i) {
    const l = this.list();
    const n = l.indexOf(i);
    this.sel = (l[n + 1] || l[n - 1] || {}).id || null;
    this.items = this.items.filter((x) => x !== i);
    this.desk.refresh();
  }

  sync() { return work(this, 'sync', async () => { const r = await post('/desk/run', { task: 'inbox' }); await this.load(); this.desk.refresh(); say('success', r && r.new ? `${nf(r.new)} yeni kayıt geldi.` : 'Yeni bir şey yok.'); }, 'Instagram’dan alınamadı.'); }
  suggest(i) { return work(this, 'idea' + i.id, async () => { const r = await post('/desk/inbox', { id: i.id, action: 'suggest_reply' }); if (!r.reply) throw new Error('Öneri gelmedi. Yeniden deneyin.'); this.ideas[i.id] = r.reply; }, 'Öneri alınamadı.'); }
  send(i) {
    const message = (this.text[i.id] || '').trim();
    if (!message) return undefined;
    return work(this, 'send' + i.id, async () => {
      const r = await post('/desk/inbox', { id: i.id, action: 'reply', message });
      if (!r || !r.ok) throw new Error('Instagram yanıtı kabul etmedi. Metniniz duruyor, yeniden deneyebilirsiniz.');
      delete this.text[i.id];
      say('success', 'Yanıtınız gönderildi.');
      this.drop(i);
    }, 'Yanıt gönderilemedi.');
  }
  archive(i) { return work(this, 'arc' + i.id, async () => { await post('/desk/inbox', { id: i.id, action: this.status === 'archived' ? 'new' : 'archive' }); this.drop(i); }); }
  setTopic(i, category) { return work(this, 'cat' + i.id, async () => { await post('/desk/inbox', { id: i.id, category }); i.category = category; this.desk.refresh(); }); }
  find(i) { return work(this, 'find' + i.id, async () => { this.found[i.id] = await post('/desk/inbox', { id: i.id, action: 'find_discussion' }); }, 'Konu aranamadı.'); }
  forward(i, id) { return work(this, 'fwd' + i.id, async () => { await post('/desk/inbox', { id: i.id, action: 'forward', discussion_id: id }); say('success', 'Not, forumdaki konuya eklendi.'); this.drop(i); }, 'Not eklenemedi.'); }

  bubble(x, on) {
    return (
      <div className={'Sy-talk' + (on ? '' : ' is-other')} onclick={on ? null : () => (this.sel = x.id)}>
        <span className="Sy-face">{(x.username || '?')[0].toLocaleUpperCase('tr-TR')}</span>
        <div><small>{x.username || 'Instagram üyesi'}</small><p>{x.text || 'Yazısız'}</p></div>
      </div>
    );
  }

  thread(i) {
    const others = i.kind === 'comment' && i.media_id ? this.items.filter((x) => x !== i && x.kind === 'comment' && x.media_id === i.media_id) : [];
    const src = [i.thumbnail, i.photo].filter(Boolean);
    const show = src.length && !this.dead[i.id];
    const busy = this.busy || {};
    const text = this.text[i.id] || '';
    return (
      <div className="Sy-thread" key={i.id}>
        <div className="Sy-threadScroll">
          <div className="Sy-post">{show ? <Photo src={src} full={true} onfail={() => { this.dead[i.id] = true; }} /> : this.full === i.id ? embed(i.permalink) : canEmbed(i.permalink) ? <button type="button" className="Sy-reveal" onclick={() => (this.full = i.id)}>{icon('fab fa-instagram')}Gönderiyi burada göster</button> : <Photo src={null} note="Gönderinin görseli yok" />}</div>
          <div className="Sy-talks">
            {others.map((x) => this.bubble(x, false))}
            {this.bubble(i, true)}
            {this.ideas[i.id] ? <div className="Sy-idea"><p>{this.ideas[i.id]}</p><small>Öneri, henüz gönderilmedi. <button type="button" className="Sy-link" onclick={() => { this.text[i.id] = this.ideas[i.id]; delete this.ideas[i.id]; }}>Kullan</button><button type="button" className="Sy-link" onclick={() => this.suggest(i)}>{busy['idea' + i.id] ? 'Yazılıyor' : 'Başka öner'}</button></small></div> : null}
          </div>
        </div>
        {i.kind === 'comment' ? (
          <div className="Sy-type">
            <textarea rows="1" aria-label="Yanıt" placeholder={`${i.username || 'Üyeye'} yanıt yazın`.replace('Üyeye yanıt', 'Yanıt')} value={text} disabled={busy['send' + i.id]}
              oncreate={({ dom }) => fit(dom)} onupdate={({ dom }) => fit(dom)} oninput={(e) => (this.text[i.id] = e.target.value)}
              onkeydown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send(i); } }}></textarea>
            <button type="button" className="Sy-magic" title="Yanıt öner" aria-label="Yanıt öner" disabled={busy['idea' + i.id]} onclick={() => this.suggest(i)}>{icon(busy['idea' + i.id] ? 'fas fa-spinner fa-spin' : 'fas fa-wand-magic-sparkles')}</button>
            <button type="button" className="Sy-send" disabled={!text.trim() || busy['send' + i.id]} onclick={() => this.send(i)}>{busy['send' + i.id] ? 'Gidiyor' : 'Gönder'}</button>
          </div>
        ) : <p className="Sy-note is-small">Etiketlemeye buradan yanıt verilemiyor. {outside(i.permalink, 'Instagram’da aç')}</p>}
      </div>
    );
  }

  about(i) {
    const f = this.found[i.id];
    const busy = this.busy || {};
    return (
      <div className="Sy-about">
        <h3>{i.media_title || (i.kind === 'mention' ? 'Sizi etiketledi' : 'Gönderi')}</h3>
        {i.media_views ? <p className="is-muted">{nf(i.media_views)} görüntüleme, {nf(i.media_likes)} beğeni</p> : null}
        <div className="Sy-row"><span>Konu</span>{pickMenu(TOPICS.slice(1), i.category, (k) => this.setTopic(i, k), { right: true })}</div>
        <button type="button" className="Sy-row" disabled={busy['find' + i.id]} onclick={() => (f ? delete this.found[i.id] : this.find(i))}><b>{busy['find' + i.id] ? 'Konu aranıyor' : 'Forumdaki konuya not ekle'}</b></button>
        {f ? (
          <div className="Sy-found">
            {(f.discussions || []).length ? f.discussions.map((d) => <button type="button" disabled={busy['fwd' + i.id]} onclick={() => this.forward(i, d.id)}><b>{d.title}</b><span className="Sy-link">Ekle</span></button>) : <p className="is-muted">Yorumdaki plakayla eşleşen konu yok.</p>}
            <label><input type="text" placeholder="Konu bağlantısı ya da numarası" value={f.link || ''} oninput={(e) => (f.link = e.target.value)} />
              <button type="button" className="Sy-link" disabled={!num(f.link) || busy['fwd' + i.id]} onclick={() => this.forward(i, num(f.link))}>Ekle</button></label>
            <p className="is-muted">Yorum, sizin adınızla konuya alıntı olarak eklenir.</p>
          </div>
        ) : null}
        {outside(i.permalink, <b>Instagram’da aç</b>, 'Sy-row')}
        <button type="button" className="Sy-row" disabled={busy['arc' + i.id]} onclick={() => this.archive(i)}><b>{this.status === 'archived' ? 'Gelen kutusuna al' : 'Arşivle'}</b></button>
      </div>
    );
  }

  view() {
    const list = this.state === 'ok' ? this.list() : [];
    const i = list.find((x) => x.id === this.sel) || list[0] || null;
    const accs = this.desk.accounts();
    const syncing = this.busy && this.busy.sync;
    return (
      <div>
        <div className="Sy-filter">
          {choose([['all', 'Tümü'], ['comment', 'Yorumlar'], ['mention', 'Etiketler']], this.kind, (k) => (this.kind = k), 'Tür')}<u></u>
          {pickMenu(TOPICS, this.topic, (k) => (this.topic = k), { className: 'is-muted' })}
          {accs.length > 1 ? pickMenu([['', 'Bütün hesaplar'], ...accs.map((a) => [String(a.ig_id), '@' + a.name])], this.acc, (k) => (this.acc = k), { className: 'is-muted' }) : null}
          {pickMenu([['new', 'En yeni önce'], ['old', 'En eski önce']], this.order, (k) => (this.order = k), { className: 'is-muted' })}
          <button type="button" className={'is-end' + (this.status === 'archived' ? ' is-on' : ' is-muted')} aria-pressed={String(this.status === 'archived')} onclick={() => { this.status = this.status === 'archived' ? 'new' : 'archived'; this.sel = null; this.state = 'wait'; this.load(); }}>Arşiv</button>
          <button type="button" className="Sy-link" disabled={syncing} onclick={() => this.sync()}>{syncing ? 'Alınıyor' : 'Yenile'}</button>
        </div>
        {this.state !== 'ok' ? waiting(this, () => this.load()) : !list.length ? <p className="Sy-note">{this.status === 'archived' ? 'Arşivde bu seçime uyan kayıt yok.' : 'Bu seçime uyan yorum ya da etiket yok.'}</p> : (
          <div className="Sy-inbox">
            <div className="Sy-list">{list.map((x) => (
              <button type="button" key={x.id} className={x === i ? 'is-on' : ''} aria-current={x === i ? 'true' : null} onclick={() => (this.sel = x.id)}>
                <span className="Sy-face">{(x.username || '?')[0].toLocaleUpperCase('tr-TR')}</span>
                <span><small>{shortDate(x.posted_at)}</small><b>{x.username || 'Instagram üyesi'}</b><span>{x.kind === 'mention' ? 'Sizi etiketledi: ' : ''}{String(x.text || '').replace(/^[.\s📍|]+/u, '').replace(/\s+/g, ' ')}</span></span>
              </button>
            ))}</div>
            {m.fragment({}, [this.thread(i)])}
            {this.about(i)}
          </div>
        )}
      </div>
    );
  }
}

const num = (v) => parseInt((String(v || '').match(/\/d\/(\d+)/) || String(v || '').match(/^\s*#?(\d+)\s*$/) || [])[1], 10) || 0;
const fit = (t) => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 110) + 'px'; };
