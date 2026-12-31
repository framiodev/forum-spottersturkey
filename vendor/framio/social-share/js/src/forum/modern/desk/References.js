import { FORMAT, Photo, choose, embed, get, icon, load, nf, outside, post, shortDate, waiting, wall, work } from './shared';
import { say } from '../util';

const film = (x) => x.media_type === 'REELS' || x.media_type === 'VIDEO';

/** Takip edilen Instagram hesaplarının son paylaşımları */
export default class References {
  oninit({ attrs }) {
    this.desk = attrs.desk;
    Object.assign(this, { mode: 'recent', vehicle: 'all', format: 'all', shown: 16, name: '' });
    this.load();
  }

  load() { return load(this, async (fresh) => { const d = await get('/desk/references'); if (fresh()) { this.accounts = d.accounts || []; this.recent = d.recent || []; } }); }
  change(username, body, text) { return work(this, 'r' + username, async () => { await post('/desk/references', { username, ...body }); if (text) say('success', text); await this.load(); }, 'Hesap kaydedilemedi.'); }
  add() { const u = this.name.trim().replace(/^@/, ''); if (u) this.change(u, {}, `@${u} eklendi. Paylaşımları görmek için şimdi incele.`).then(() => { this.name = ''; m.redraw(); }); }
  scan() { return work(this, 'scan', async () => { await post('/desk/run', { task: 'references' }); await this.load(); say('success', 'Referans hesaplar incelendi.'); }, 'Hesaplar incelenemedi.'); }
  think() { return work(this, 'ideas', async () => { this.ideas = (await post('/desk/ref-ideas')) || []; if (!this.ideas.length) say('error', 'Bu kez fikir çıkmadı. Yeniden deneyin.'); }, 'Fikir alınamadı.'); }

  tile(x) {
    return (
      <button type="button" className="Sy-pic is-ref" onclick={() => (this.open = x)}>
        {x.thumbnail && /\.mp4/i.test(x.thumbnail) ? <video src={x.thumbnail + '#t=0.5'} muted playsinline preload="metadata"></video> : <Photo src={x.thumbnail} note={FORMAT[x.media_type] || 'Gönderi'} />}
        <span><span><b>@{x.username}</b><small>{x.hook || 'Metinsiz'}</small></span><em className="is-small" title="Beğeni">{nf(x.likes)}</em></span>
      </button>
    );
  }

  sheet(x) {
    return (
      <div className="Sy-over" role="dialog" aria-label={'@' + x.username} tabindex="-1" oncreate={({ dom }) => dom.focus()} onkeydown={(e) => { if (e.key === 'Escape') this.open = null; }} onclick={(e) => { if (e.target === e.currentTarget) this.open = null; }}>
        <div className="Sy-sheet is-embed">
          <div className="Sy-sheetPhoto">{embed(x.permalink) || <Photo src={x.thumbnail} full={true} note="Gönderi açılamadı" />}</div>
          <div className="Sy-sheetBody">
            <button type="button" className="Sy-close" aria-label="Kapat" onclick={() => (this.open = null)}>{icon('fas fa-times')}</button>
            <h3>@{x.username}</h3>
            <p className="is-muted">{[shortDate(x.posted_at), FORMAT[x.media_type] || x.media_type, x.type].filter(Boolean).join(', ')}</p>
            <div className="Sy-facts">{[['Beğeni', nf(x.likes)], ['Yorum', nf(x.comments)], ['Etkileşim', '%' + Number(x.er || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 })]].map(([n, v]) => <div><b>{v}</b><span>{n}</span></div>)}</div>
            {x.hook ? <p className="Sy-said">{x.hook}</p> : null}
            {outside(x.permalink, 'Instagram’da aç')}
          </div>
        </div>
      </div>
    );
  }

  accountsView() {
    return (
      <div>
        <label className="Sy-search is-add">{icon('fab fa-instagram')}<input type="text" placeholder="Eklemek istediğiniz kullanıcı adı" value={this.name} oninput={(e) => (this.name = e.target.value)} onkeydown={(e) => { if (e.key === 'Enter') this.add(); }} />
          <button type="button" className="Sy-link" disabled={!this.name.trim()} onclick={() => this.add()}>Ekle</button></label>
        {this.accounts.map((r) => {
          const p = r.style_profile || {};
          const busy = this.busy && this.busy['r' + r.username];
          return (
            <section className={'Sy-ref' + (r.active ? '' : ' is-off')} key={r.username}>
              <header>
                <div><h3>{outside('https://instagram.com/' + r.username, '@' + r.username, 'Sy-plain')}</h3><p className="is-muted">{nf(r.followers)} takipçi{p.avg_er ? `, ortalama etkileşim %${String(p.avg_er).replace('.', ',')}` : ', henüz incelenmedi'}{(p.best_hours || []).length ? `, en iyi saatleri ${p.best_hours.map((h) => h + '.00').join(', ')}` : ''}</p></div>
                <div className="Sy-inline">
                  <button type="button" className={r.is_priority ? 'is-red' : ''} disabled={busy} aria-pressed={String(!!r.is_priority)} onclick={() => this.change(r.username, { action: 'priority', priority: !r.is_priority })}>{r.is_priority ? 'Öncelikli' : 'Öncelikli yap'}</button>
                  <button type="button" disabled={busy} onclick={() => this.change(r.username, { action: 'toggle', active: !r.active })}>{r.active ? 'Durdur' : 'Yeniden takip et'}</button>
                  <button type="button" className="is-muted" disabled={busy} onclick={() => { if (confirm(`@${r.username} referanslardan silinsin mi?`)) this.change(r.username, { action: 'remove' }, 'Hesap silindi.'); }}>Sil</button>
                </div>
              </header>
              {p.summary ? <p>{p.summary}</p> : null}
              {(r.top_media || []).length ? <div className="Sy-wall">{wall(r.top_media, (x) => x.thumbnail, (x) => this.tile(x), [6])}</div> : null}
            </section>
          );
        })}
      </div>
    );
  }

  view() {
    if (this.state !== 'ok') return waiting(this, () => this.load());
    const b = this.busy || {};
    const list = this.recent.filter((x) => (this.mode !== 'priority' || x.is_priority) && (this.vehicle === 'all' || x.vehicle === this.vehicle) && (this.format === 'all' || (this.format === 'reels') === film(x)));
    const accounts = this.mode === 'accounts';
    return (
      <div>
        <div className="Sy-filter">
          {choose([['recent', 'Son paylaşımlar'], ['priority', 'Öncelikliler'], ['accounts', `Hesaplar (${this.accounts.length})`]], this.mode, (k) => { this.mode = k; this.shown = 16; }, 'Görünüm')}
          {accounts ? null : [<u></u>, choose([['all', 'Bütün araçlar'], ['bus', 'Otobüs'], ['truck', 'Kamyon ve çekici']], this.vehicle, (k) => { this.vehicle = k; this.shown = 16; }, 'Araç'), <u></u>, choose([['all', 'Hepsi'], ['post', 'Fotoğraf'], ['reels', 'Video']], this.format, (k) => { this.format = k; this.shown = 16; }, 'Biçim')]}
          <button type="button" className="Sy-link is-end" disabled={b.ideas} onclick={() => this.think()}>{b.ideas ? 'Düşünüyor' : 'İçerik fikri iste'}</button>
          <button type="button" className="Sy-link" disabled={b.scan} onclick={() => this.scan()}>{b.scan ? 'İnceleniyor' : 'Şimdi incele'}</button>
        </div>
        {this.ideas && this.ideas.length ? (
          <div className="Sy-ideas"><div className="Sy-sec"><h2>Sizin için fikirler</h2><button type="button" className="is-muted is-end" onclick={() => (this.ideas = null)}>Kapat</button></div>
            <div>{this.ideas.map((x) => <section><h3>{x.title}</h3><p>{x.idea}</p><p className="is-muted">{[x.target, x.format, x.inspired_by].filter(Boolean).join(', ')}</p></section>)}</div></div>
        ) : null}
        {accounts ? this.accountsView() : !list.length ? <p className="Sy-note">{this.mode === 'priority' && !this.accounts.some((a) => a.is_priority) ? 'Öncelikli hesap yok. Hesaplar bölümünden seçebilirsiniz.' : 'Bu seçime uyan paylaşım yok.'}</p> : (
          <div className="Sy-wall">{wall(list.slice(0, this.shown), (x) => x.thumbnail, (x) => this.tile(x), [4])}{list.length > this.shown ? <button type="button" className="Sy-soft" onclick={() => (this.shown += 16)}>Daha fazla göster</button> : null}</div>
        )}
        {this.open ? this.sheet(this.open) : null}
      </div>
    );
  }
}
