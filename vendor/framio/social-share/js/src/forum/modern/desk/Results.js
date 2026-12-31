import { DAYS, DAYS_SHORT, FORMAT, MONTHS, Photo, choose, dayKey, get, hour, icon, load, nf, outside, parse, pickMenu, plusDays, post, shortDate, waiting, work } from './shared';
import { say } from '../util';

const SORTS = [['views', 'Görüntüleme'], ['reach', 'Erişim'], ['likes', 'Beğeni'], ['saves', 'Kaydetme'], ['shares', 'Paylaşım'], ['comments', 'Yorum'], ['follows', 'Takip']];
const HOURS = Array.from({ length: 16 }, (_, i) => i + 8);

/** Gönderileri süreye göre gün, hafta ya da ay ay toplar */
function buckets(media) {
  const dated = media.map((x) => [parse(x.posted_at), x.views || 0]).filter(([d]) => d && !isNaN(d));
  if (!dated.length) return null;
  const first = new Date(Math.min(...dated.map(([d]) => d)));
  const now = new Date();
  const span = (now - first) / 864e5;
  const unit = span <= 12 ? 'day' : span <= 84 ? 'week' : 'month';
  const start = (d) => (unit === 'day' ? plusDays(d, 0) : unit === 'week' ? plusDays(d, -((d.getDay() || 7) - 1)) : new Date(d.getFullYear(), d.getMonth(), 1));
  const list = [];
  for (let d = start(first); d <= now; d = unit === 'day' ? plusDays(d, 1) : unit === 'week' ? plusDays(d, 7) : new Date(d.getFullYear(), d.getMonth() + 1, 1)) list.push({ d, k: dayKey(d), v: 0, n: 0 });
  dated.forEach(([d, v]) => { const b = list.find((x) => x.k === dayKey(start(d))); if (b) { b.v += v; b.n++; } });
  const shown = list.slice(-12);
  const name = (d) => (unit === 'month' ? `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()}` : `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`);
  return { title: { day: 'Günlere göre görüntüleme', week: 'Haftalara göre görüntüleme', month: list.length > 12 ? 'Son 12 ayın görüntülemesi' : 'Aylara göre görüntüleme' }[unit], list: shown.map((b) => ({ ...b, name: name(b.d) })) };
}
const tiny = (v) => (v >= 1e6 ? (v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' mn' : v >= 10000 ? nf(v / 1000) + ' bin' : nf(v));

export default class Results {
  oninit({ attrs }) {
    this.desk = attrs.desk;
    this.days = 30;
    this.sort = 'views';
    this.mode = attrs.reports ? 'reports' : 'numbers';
    this.count = 5;
    this.comments = {};
    this.load();
    if (this.mode === 'reports') this.loadReports();
  }
  onbeforeupdate({ attrs }) { if (attrs.account && attrs.account !== this.account) { this.account = attrs.account; this.load(); } }

  load() {
    this.account = this.desk.accountId() || this.account || '';
    return load(this, async (fresh) => { const d = await get('/desk/insights', { account: this.account, days: this.days }); if (fresh()) { this.d = d; this.account = d.account; this.open = null; } });
  }
  loadReports() { return work(this, 'reports', async () => { this.reports = await get('/desk/reports'); }, 'Raporlar alınamadı.'); }
  refresh() { return work(this, 'sync', async () => { await post('/desk/run', { task: 'insights' }); await this.load(); this.desk.refresh(); say('success', 'Sayılar güncellendi.'); }, 'Instagram’dan alınamadı.'); }
  build() { return work(this, 'build', async () => { await post('/desk/reports'); await this.loadReports(); say('success', 'Geçen haftanın raporu hazır.'); }, 'Rapor hazırlanamadı.'); }

  show(x) {
    this.open = x.media_id;
    if (!this.comments[x.media_id]) get('/desk/post-comments', { media_id: x.media_id, account: this.account }).then((r) => { this.comments[x.media_id] = r || []; }, () => { this.comments[x.media_id] = 'fail'; }).then(() => m.redraw());
  }

  chart(media) {
    const b = buckets(media);
    if (!b || !b.list.some((x) => x.v)) return <div><div className="Sy-sec"><h2>Görüntüleme</h2></div><p className="Sy-note">Bu dönemde gönderi yok.</p></div>;
    const top = Math.max(...b.list.map((x) => x.v));
    return (
      <div>
        <div className="Sy-sec"><h2>{b.title}</h2></div>
        <div className="Sy-cols" role="img" aria-label={b.list.map((x) => `${x.name}: ${nf(x.v)}`).join(', ')}>
          {b.list.map((x) => <div title={`${x.name}: ${nf(x.v)} görüntüleme, ${x.n} gönderi`}><b>{x.v ? tiny(x.v) : ''}</b><i style={{ height: (x.v / top) * 100 + '%' }}></i><span>{x.name}</span></div>)}
        </div>
      </div>
    );
  }

  heat(grid) {
    let best = null;
    [1, 2, 3, 4, 5, 6, 7].forEach((d) => HOURS.forEach((h) => { const v = (grid[d] || {})[h] || 0; if (!best || v > best.v) best = { d, h, v }; }));
    const same = best && best.v ? [1, 2, 3, 4, 5, 6, 7].filter((d) => ((grid[d] || {})[best.h] || 0) >= best.v).length : 0;
    return (
      <div>
        <div className="Sy-sec"><h2>En iyi saatler</h2></div>
        {same ? [
          <div className="Sy-heat">
            <span></span>{HOURS.map((h) => <span>{h % 2 ? '' : h}</span>)}
            {[1, 2, 3, 4, 5, 6, 7].map((d) => [<span>{DAYS_SHORT[d]}</span>, HOURS.map((h) => { const v = Math.round((grid[d] || {})[h] || 0); return <i title={`${DAYS[d]} ${h}.00: 100 üzerinden ${v}`} style={{ '--p': v + '%' }}></i>; })])}
          </div>,
          <p className="is-muted">Takipçileriniz en çok {same > 3 ? 'her gün' : DAYS[best.d].toLocaleLowerCase('tr-TR') + ' günü'} {best.h}.00’da etkin. Koyu kutular daha iyi saatler.</p>,
        ] : <p className="Sy-note">Saat bilgisi henüz toplanmadı.</p>}
      </div>
    );
  }

  growth(rows) {
    if (rows.length < 2) return null;
    const v = rows.map((r) => r.followers);
    const min = Math.min(...v);
    const span = Math.max(1, Math.max(...v) - min);
    const pt = rows.map((r, i) => [(i / (rows.length - 1)) * 600, 104 - ((r.followers - min) / span) * 92]);
    const diff = v[v.length - 1] - v[0];
    return (
      <div className="Sy-growth">
        <div className="Sy-sec"><h2>Takipçi</h2><span className="is-muted">{nf(v[0])}, şimdi {nf(v[v.length - 1])}</span><b className="is-end">{diff > 0 ? '+' : ''}{nf(diff)}</b></div>
        <svg viewBox="0 0 600 112" preserveAspectRatio="none" role="img" aria-label={`Takipçi ${nf(v[0])} iken ${nf(v[v.length - 1])} oldu`}>
          <polyline points={pt.map((p) => p.join()).join(' ')} vector-effect="non-scaling-stroke"></polyline>
          {rows.map((r, i) => <rect x={Math.max(0, pt[i][0] - 300 / rows.length)} y="0" width={600 / rows.length} height="112"><title>{`${shortDate(r.day)}: ${nf(r.followers)} takipçi`}</title></rect>)}
        </svg>
      </div>
    );
  }

  table(title, rows, name) {
    return (
      <div>
        <div className="Sy-sec"><h2>{title}</h2></div>
        <table className="Sy-table"><thead><tr><th></th><th>Gönderi</th><th>Erişim</th><th>Kaydetme</th><th>Yorum</th></tr></thead>
          <tbody>{rows.slice().sort((a, b) => b.avg_reach - a.avg_reach).map((r) => <tr><td>{name(r)}</td><td>{nf(r.count)}</td><td>{nf(r.avg_reach)}</td><td>{Number(r.avg_saves || 0).toLocaleString('tr-TR')}</td><td>{r.avg_comments == null ? '' : Number(r.avg_comments).toLocaleString('tr-TR')}</td></tr>)}</tbody></table>
        <p className="is-muted">Erişim, kaydetme ve yorum gönderi başına ortalamadır.</p>
      </div>
    );
  }

  detail(x) {
    const c = this.comments[x.media_id];
    const d = parse(x.posted_at);
    return (
      <div className="Sy-over" role="dialog" aria-label={x.title || 'Gönderi'} onclick={(e) => { if (e.target === e.currentTarget) this.open = null; }}
        tabindex="-1" oncreate={({ dom }) => dom.focus()} onkeydown={(e) => { if (e.key === 'Escape') this.open = null; }}>
        <div className="Sy-sheet">
          <div className="Sy-sheetPhoto"><Photo src={[x.thumbnail, x.photo]} full={true} note="Instagram görseli artık açılmıyor" /></div>
          <div className="Sy-sheetBody">
            <button type="button" className="Sy-close" aria-label="Kapat" onclick={() => (this.open = null)}>{icon('fas fa-times')}</button>
            <h3>{x.title || 'Metinsiz gönderi'}</h3>
            <p className="is-muted">{[d ? `${shortDate(x.posted_at)} ${hour(d)}` : '', FORMAT[x.type] || x.type, x.content_type, x.er ? `etkileşim %${String(x.er).replace('.', ',')}` : ''].filter(Boolean).join(', ')}</p>
            <div className="Sy-facts">{[['Görüntüleme', x.views], ['Erişim', x.reach], ['Beğeni', x.likes], ['Yorum', x.comments], ['Kaydetme', x.saves], ['Paylaşım', x.shares], ['Profil ziyareti', x.profile_visits], ['Takip', x.follows]].map(([n, v]) => <div><b>{nf(v)}</b><span>{n}</span></div>)}</div>
            {x.reach_24h != null ? <p className="is-muted">İlk 24 saatte {nf(x.reach_24h)} erişim, {nf(x.saves_24h)} kaydetme.</p> : null}
            {x.caption ? <p className="Sy-said">{x.caption}</p> : null}
            <h4>Yorumlar</h4>
            {!c ? <p className="is-muted" role="status">Yükleniyor</p> : c === 'fail' ? <p className="is-muted">Yorumlar alınamadı.</p> : !c.length ? <p className="is-muted">Henüz yorum yok.</p>
              : c.map((r) => <div className="Sy-comment"><b>{r.username}</b><small>{shortDate(r.posted_at)}{r.likes ? `, ${nf(r.likes)} beğeni` : ''}</small><p>{r.text}</p></div>)}
            {outside(x.permalink, 'Instagram’da aç')}
          </div>
        </div>
      </div>
    );
  }

  reportsView() {
    const list = this.reports;
    const wait = this.busy && this.busy.build;
    return (
      <div>
        <div className="Sy-sec"><h2>Haftalık raporlar</h2><button type="button" className="Sy-link is-end" disabled={wait} onclick={() => this.build()}>{wait ? 'Hazırlanıyor' : 'Geçen haftayı hazırla'}</button></div>
        {!list ? <p className="Sy-note">Yükleniyor</p> : !list.length ? <p className="Sy-note">Henüz rapor yok. Her pazartesi 08.00’de kendiliğinden hazırlanır.</p> : list.map(({ body: b }) => (
          <section className="Sy-report">
            <h3>{shortDate(b.week_start)}, {shortDate(b.week_end)}</h3>
            <div>
              {Object.values(b.accounts || {}).map((a) => (
                <div className="Sy-reportAcc">
                  <h4>@{a.name}{a.role === 'showcase' ? <small>Vitrin</small> : a.role === 'feed' ? <small>Yayın</small> : null}</h4>
                  <p>{a.followers_end ? [<b>{nf(a.followers_end)}</b>, ` takipçi${a.followers_delta ? ` (${a.followers_delta > 0 ? '+' : ''}${nf(a.followers_delta)})` : ''}, `] : null}<b>{nf(a.posts)}</b> gönderi, <b>{nf(a.reach)}</b> erişim, <b>{nf(a.saves)}</b> kaydetme</p>
                  {a.best ? <p>En iyisi: {outside(a.best.permalink, a.best.title) || a.best.title}, {nf(a.best.saves)} kaydetme</p> : null}
                  {a.worst ? <p>En zayıfı: {a.worst.title}, {nf(a.worst.reach)} erişim</p> : null}
                  {(a.best_slots || []).length ? <p className="is-muted">En iyi saatler: {a.best_slots.map((s) => `${DAYS_SHORT[s.day]} ${s.hour}.00`).join(', ')}</p> : null}
                </div>
              ))}
              {(b.references || []).length ? <div><h4>Referanslarda öne çıkanlar</h4>{b.references.map((x) => <p>{outside(x.permalink, '@' + x.username) || '@' + x.username}: {x.type}, {nf(x.likes)} beğeni, {nf(x.comments)} yorum</p>)}</div> : null}
              {(b.open_recommendations || []).length ? <div><h4>Açık öneriler</h4>{b.open_recommendations.map((x) => <p>{x.title}</p>)}</div> : null}
            </div>
          </section>
        ))}
      </div>
    );
  }

  view() {
    const syncing = this.busy && this.busy.sync;
    const rep = this.mode === 'reports';
    const filter = (
      <div className="Sy-filter">
        {choose([[7, '7 gün'], [30, '30 gün'], [90, '90 gün'], [180, '6 ay'], [0, 'Tüm zamanlar']], rep ? null : this.days, (k) => { this.mode = 'numbers'; this.days = k; this.count = 5; this.load(); }, 'Süre')}
        <u></u>{choose([['reports', 'Haftalık raporlar']], this.mode, () => { this.mode = 'reports'; if (!this.reports) this.loadReports(); })}
        <button type="button" className="Sy-link is-end" disabled={syncing} onclick={() => this.refresh()}>{syncing ? 'Alınıyor' : 'Şimdi güncelle'}</button>
      </div>
    );
    if (rep) return <div>{filter}{this.reportsView()}</div>;
    if (this.state !== 'ok') return <div>{filter}{waiting(this, () => this.load())}</div>;
    const { d } = this;
    const t = d.totals;
    const media = d.media.slice().sort((a, b) => (b[this.sort] || 0) - (a[this.sort] || 0));
    const open = this.open && media.find((x) => x.media_id === this.open);
    return (
      <div className={this.reloading ? 'is-loading' : ''}>
        {filter}
        {d.denied ? <p className="Sy-note">Instagram bu hesap için erişim, görüntüleme ve kaydetme sayılarını vermiyor; bağlantıda istatistik izni yok. Yönetim panelinde hesabı instagram_manage_insights izniyle yeniden bağlayın.</p> : null}
        <div className="Sy-kpi">
          <div><b>{nf(t.views)}</b><span>görüntüleme, {nf(t.posts)} gönderi</span></div>
          {[['erişim', t.reach], ['kaydetme', t.saves], ['paylaşım', t.shares], ['yorum', t.comments], ['profil ziyareti', t.profile_visits], ['takip', t.follows]].map(([n, v]) => <div><b>{nf(v)}</b><span>{n}</span></div>)}
        </div>
        <div className="Sy-charts">{this.chart(d.media)}{this.heat(d.heatmap || {})}</div>
        {this.growth(d.growth || [])}
        <div className="Sy-sec"><h2>{this.count > 5 ? 'Gönderiler' : 'Öne çıkanlar'}</h2>{pickMenu(SORTS, this.sort, (k) => (this.sort = k), { className: 'is-muted' })}
          {media.length > 5 ? <button type="button" className="Sy-link is-end" onclick={() => (this.count = this.count > 5 ? 5 : 200)}>{this.count > 5 ? 'Yalnız ilk beş' : `${media.length} gönderinin tümü`}</button> : null}</div>
        {media.length ? (
          <div className="Sy-top">{media.slice(0, this.count).map((x) => (
            <button type="button" key={x.media_id} onclick={() => this.show(x)}><span><Photo src={[x.thumbnail, x.photo]} note={FORMAT[x.type] || 'Gönderi'} /></span><b>{nf(x[this.sort])}</b><small>{x.title || 'Metinsiz gönderi'}</small></button>
          ))}</div>
        ) : <p className="Sy-note">Bu sürede gönderi yok. Daha uzun bir süre seçebilirsiniz.</p>}
        {media.length ? <div className="Sy-tables">{this.table('İçeriğe göre', d.by_type || [], (r) => r.label)}{this.table('Biçime göre', d.by_format || [], (r) => FORMAT[r.format] || r.format)}</div> : null}
        {open ? this.detail(open) : null}
      </div>
    );
  }
}
