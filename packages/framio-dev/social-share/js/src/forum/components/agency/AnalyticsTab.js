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
    this.sort = 'saves';
    this.load();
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

        <h3>Gönderiler</h3>
        <table className="AgencyTable AgencyTable--media">
          <thead>
            <tr>
              <th></th><th>Gönderi</th><th>Tip</th><th>Tarih</th>
              {['views', 'reach', 'likes', 'comments', 'saves', 'shares', 'follows'].map((k) => (
                <th className={'is-sortable' + (this.sort === k ? ' is-active' : '')} onclick={() => (this.sort = k)}>
                  {{ views: 'Görüntüleme', reach: 'Erişim', likes: 'Beğeni', comments: 'Yorum', saves: 'Kayıt', shares: 'Paylaşım', follows: 'Takip' }[k]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {media.map((m2) => (
              <tr>
                <td>{m2.thumbnail ? <img src={m2.thumbnail} loading="lazy" /> : null}</td>
                <td><a href={m2.permalink} target="_blank" rel="noopener">{m2.title || '(açıklamasız)'}</a>{m2.from_desk ? <span className="AgencyTag AgencyTag--ok">Masa</span> : null}</td>
                <td>{m2.content_type} · {FMT[m2.type] || m2.type}</td>
                <td>{fmtDate(m2.posted_at)}</td>
                <td>{(m2.views || 0).toLocaleString('tr-TR')}</td><td>{(m2.reach || 0).toLocaleString('tr-TR')}</td><td>{(m2.likes || 0).toLocaleString('tr-TR')}</td><td>{m2.comments}</td><td>{m2.saves}</td><td>{m2.shares}</td><td>{m2.follows}</td>
              </tr>
            ))}
          </tbody>
        </table>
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
