import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { api, DAYS, fmtDate } from './api';

const FMT = { IMAGE: 'Görsel', CAROUSEL_ALBUM: 'Albüm', REELS: 'Reels', VIDEO: 'Video' };

export default class AnalyticsTab extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.days = 30;
    this.account = null;
    this.sort = 'views';
    this.openPost = null;
    this.commentsMap = {};
    this.load();
  }

  togglePost(m2) {
    if (this.openPost === m2.media_id) {
      this.openPost = null;
      m.redraw();
      return;
    }
    this.openPost = m2.media_id;
    if (!this.commentsMap[m2.media_id]) {
      this.commentsMap[m2.media_id] = { loading: true, items: [] };
      api.get('/desk/post-comments', { media_id: m2.media_id, account: this.account })
        .then((rows) => { this.commentsMap[m2.media_id] = { loading: false, items: rows || [] }; m.redraw(); })
        .catch(() => { this.commentsMap[m2.media_id] = { loading: false, items: [] }; m.redraw(); });
    }
    m.redraw();
  }

  load() {
    this.loading = true;
    api.get('/desk/insights', { account: this.account || '', days: this.days }).then((d) => {
      this.d = d;
      this.account = d.account;
      this.loading = false;
      m.redraw();
    });
  }

  view() {
    if (this.loading) return <LoadingIndicator />;
    const d = this.d;
    const t = d.totals;
    const media = [...d.media].sort((a, b) => (b[this.sort] || 0) - (a[this.sort] || 0));
    return (
      <div className="AgencyTab">
        <div className="AgencyTab-toolbar">
          {d.accounts.map((a) => (
            <Button className={'Button' + (a.ig_id === this.account ? ' Button--primary' : '')} onclick={() => { this.account = a.ig_id; this.load(); }}>@{a.name}</Button>
          ))}
          <select className="FormControl AgencySelect" value={this.days} onchange={(e) => { this.days = e.target.value; this.load(); }}>
            {[7, 30, 90, 180].map((n) => <option value={n}>Son {n} gün</option>)}
            <option value={0}>Tüm zamanlar</option>
          </select>
          <Button className="Button" icon="fas fa-sync" onclick={() => api.post('/desk/run', { task: 'insights' }).then(() => this.load())}>İstatistikleri şimdi çek</Button>
        </div>

        <div className="AgencyKpis">
          {[['Gönderi', t.posts], ['Görüntüleme', t.views], ['Erişim', t.reach], ['Kaydetme', t.saves], ['Yorum', t.comments], ['Paylaşım', t.shares], ['Profil ziyareti', t.profile_visits], ['Takip', t.follows]]
            .map(([l, v]) => <div className="AgencyKpi"><b>{(v || 0).toLocaleString('tr-TR')}</b><span>{l}</span></div>)}
        </div>

        <h3>En iyi gün ve saatler</h3>
        {this.heatmap(d.heatmap)}

        <div className="AgencyCols">
          <div>
            <h3>İçerik tipine göre</h3>
            <table className="AgencyTable">
              <thead><tr><th>Tip</th><th>Adet</th><th>Ort. erişim</th><th>Ort. kayıt</th><th>Ort. yorum</th></tr></thead>
              <tbody>{d.by_type.map((r) => <tr><td>{r.label}</td><td>{r.count}</td><td>{r.avg_reach}</td><td>{r.avg_saves}</td><td>{r.avg_comments}</td></tr>)}</tbody>
            </table>
          </div>
          <div>
            <h3>Formata göre</h3>
            <table className="AgencyTable">
              <thead><tr><th>Format</th><th>Adet</th><th>Ort. erişim</th><th>Ort. kayıt</th></tr></thead>
              <tbody>{d.by_format.map((r) => <tr><td>{FMT[r.format] || r.format}</td><td>{r.count}</td><td>{(r.avg_reach || 0).toLocaleString('tr-TR')}</td><td>{r.avg_saves}</td></tr>)}</tbody>
            </table>
          </div>
        </div>

        {d.growth.length > 1 ? this.growth(d.growth) : null}

        <div className="AgencyPosts-head">
          <h3>Gönderiler ({media.length})</h3>
          <div className="AgencyPosts-sorts">
            {[['views', 'Görüntüleme'], ['reach', 'Erişim'], ['likes', 'Beğeni'], ['saves', 'Kayıt'], ['shares', 'Paylaşım'], ['comments', 'Yorum'], ['follows', 'Takip']].map(([k, l]) => (
              <Button className={'Button Button--small' + (this.sort === k ? ' Button--primary' : '')} onclick={() => (this.sort = k)}>{l}</Button>
            ))}
          </div>
        </div>
        {media.length === 0 ? <p className="AgencyEmpty">Seçili tarih aralığında gönderi bulunamadı. "Tüm zamanlar" seçebilirsiniz.</p> : (
          <div className="AgencyPostGrid">
            {media.map((m2) => (
              <div className="AgencyPostTile" onclick={() => this.togglePost(m2)}>
                <div className="AgencyPostTile-img" style={{ backgroundImage: m2.thumbnail ? `url(${m2.thumbnail})` : 'none' }}>
                  <span className="AgencyPostTile-type">{FMT[m2.type] || m2.type}</span>
                  <div className="AgencyPostTile-overlay">
                    <span><i className="fas fa-eye" /> {(m2.views || 0).toLocaleString('tr-TR')}</span>
                    <span><i className="fas fa-heart" /> {(m2.likes || 0).toLocaleString('tr-TR')}</span>
                    <span><i className="fas fa-comment" /> {m2.comments || 0}</span>
                    <span><i className="fas fa-bookmark" /> {m2.saves || 0}</span>
                  </div>
                </div>
                <div className="AgencyPostTile-foot">
                  <strong>{m2.title || '(açıklamasız)'}</strong>
                  <small>{fmtDate(m2.posted_at)} · Etkileşim %{m2.er}</small>
                </div>
              </div>
            ))}
          </div>
        )}

        {this.openPost ? (() => {
          const m2 = media.find((x) => x.media_id === this.openPost);
          if (!m2) return null;
          const cm = this.commentsMap[m2.media_id];
          return (
            <div className="AgencyModalBackdrop" onclick={() => { this.openPost = null; m.redraw(); }}>
              <div className="AgencyModal" onclick={(e) => e.stopPropagation()}>
                <button className="AgencyModal-close" onclick={() => { this.openPost = null; m.redraw(); }} aria-label="Kapat">×</button>
                <div className="AgencyModal-grid">
                  <div className="AgencyModal-media">
                    {m2.thumbnail ? <img src={m2.thumbnail} /> : null}
                  </div>
                  <div className="AgencyModal-body">
                    <div className="AgencyMeta">
                      <span className="AgencyTag AgencyTag--showcase">{FMT[m2.type] || m2.type}</span>
                      <span className="AgencyTag">{m2.content_type}</span>
                      {m2.er > 0 ? <span className="AgencyTag AgencyTag--ok">Etkileşim %{m2.er}</span> : null}
                      <small>{fmtDate(m2.posted_at)}</small>
                    </div>
                    <h3>{m2.title || '(açıklamasız)'}</h3>
                    <div className="AgencyPostCard-stats">
                      <div><b>{(m2.views || 0).toLocaleString('tr-TR')}</b><span>Görüntüleme</span></div>
                      <div><b>{(m2.reach || 0).toLocaleString('tr-TR')}</b><span>Erişim</span></div>
                      <div><b>{(m2.likes || 0).toLocaleString('tr-TR')}</b><span>Beğeni</span></div>
                      <div><b>{m2.comments || 0}</b><span>Yorum</span></div>
                      <div><b>{m2.saves || 0}</b><span>Kayıt</span></div>
                      <div><b>{m2.shares || 0}</b><span>Paylaşım</span></div>
                      <div><b>{m2.profile_visits || 0}</b><span>Profil</span></div>
                      <div><b>{m2.follows || 0}</b><span>Takip</span></div>
                    </div>
                    {m2.caption ? <div className="AgencyPostCard-caption">{m2.caption}</div> : null}
                    {m2.reach_24h !== null && m2.reach_24h !== undefined ? (
                      <small>24. saat anlık görüntüsü: <b>{m2.reach_24h}</b> erişim · <b>{m2.saves_24h || 0}</b> kayıt</small>
                    ) : null}
                    <div className="AgencyPostCard-comments">
                      <strong>Instagram Yorumları ({m2.comments || 0})</strong>
                      {cm && cm.loading ? <LoadingIndicator size="small" display="inline" /> : (
                        cm && cm.items.length > 0 ? cm.items.map((c) => (
                          <div className="AgencyPostCard-comment">
                            <b>@{c.username}</b> <small>{fmtDate(c.posted_at)}</small>
                            {c.likes ? <span className="AgencyTag">♥ {c.likes}</span> : null}
                            <p>{c.text}</p>
                          </div>
                        )) : <small>Bu gönderide henüz yorum yok.</small>
                      )}
                    </div>
                    <div className="AgencyActions">
                      {m2.permalink ? <a className="Button Button--primary Button--small" href={m2.permalink} target="_blank" rel="noopener"><i className="fab fa-instagram" /> Instagram'da Aç</a> : null}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          );
        })() : null}
      </div>
    );
  }

  heatmap(grid) {
    const hours = Array.from({ length: 16 }, (_, i) => i + 8);
    return (
      <div className="AgencyHeat">
        <div className="AgencyHeat-row AgencyHeat-head"><span />{hours.map((h) => <span>{h}</span>)}</div>
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <div className="AgencyHeat-row">
            <span>{DAYS[d]}</span>
            {hours.map((h) => {
              const v = (grid[d] || {})[h] || 0;
              return <span className="AgencyHeat-cell" title={`${DAYS[d]} ${h}:00 → ${v}`} style={{ background: `rgba(200, 16, 46, ${Math.max(0.05, v / 100)})` }} />;
            })}
          </div>
        ))}
      </div>
    );
  }

  growth(rows) {
    const w = 600, h = 120;
    const vals = rows.map((r) => r.followers);
    const min = Math.min(...vals), max = Math.max(...vals) || 1;
    const pts = rows.map((r, i) => `${(i / (rows.length - 1)) * w},${h - ((r.followers - min) / Math.max(1, max - min)) * (h - 10) - 5}`).join(' ');
    return (
      <div>
        <h3>Takipçi büyümesi ({vals[0]} → {vals[vals.length - 1]})</h3>
        <svg className="AgencyGrowth" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
          <polyline points={pts} fill="none" stroke="#c8102e" stroke-width="2" />
        </svg>
      </div>
    );
  }
}
