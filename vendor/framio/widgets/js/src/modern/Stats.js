import app from 'flarum/forum/app';
import Link from 'flarum/common/components/Link';
import { Face, Pick, kit, topicId } from './util';

/** İstatistikler sayfası (yeni tasarım). p: StatsPage; veri ve dönem seçimi ondadır */

const SERIES = [['posts', 'Mesaj'], ['photos', 'Fotoğraf'], ['discussions', 'Konu'], ['users', 'Yeni üye'], ['views', 'Görüntülenme'], ['visitors', 'Ziyaretçi']];
const UNIT = { posts: 'mesaj', photos: 'fotoğraf', discussions: 'konu', users: 'yeni üye', views: 'görüntülenme', visitors: 'ziyaretçi' };
const num = (n, digits) => Number(n || 0).toLocaleString('tr-TR', { maximumFractionDigits: digits || 0 });
const day = (iso, year) => { const d = new Date(iso + 'T00:00:00'); return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) + (year ? ' ' + d.getFullYear() : ''); };

/** Eksen için yuvarlak üst sınır: 27 → 30, 4 → 4 */
function ceiling(max) {
  if (max <= 4) return 4;
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((k) => k * step).find((v) => v >= max && Number.isInteger(v)) || Math.ceil(max);
}

function chart(p, d) {
  const series = SERIES.filter(([k]) => Array.isArray(d.daily[k]));
  if (!series.length) return null;
  // Başlık seçilmediyse verisi olan ilkiyle açılır: boş grafik karşılamasın
  const filled = series.find(([k]) => d.daily[k].some(Boolean)) || series[0];
  const key = p.picked && series.some(([k]) => k === p.picked) ? p.picked : filled[0];
  const values = d.daily[key];
  const dates = d.daily.dates;
  const total = values.reduce((a, b) => a + b, 0);
  const top = ceiling(Math.max(...values));
  const ticks = [...new Set([top / 2, top])].filter(Number.isInteger);
  const h = p.hover;
  const labels = values.length <= 7 ? dates.map((_, i) => i) : [0, 0.25, 0.5, 0.75, 1].map((x) => Math.round(x * (dates.length - 1)));
  const at = (i) => ((i + 0.5) / values.length) * 100;
  return (
    <section className="Is-chart">
      <header>
        <nav>{series.map(([k, name]) => <button type="button" className={k === key ? 'is-on' : ''} aria-pressed={String(k === key)} onclick={() => { p.picked = k; p.hover = null; }}>{name}</button>)}</nav>
        <p>Bu dönemde <b>{num(total)}</b>, günde ortalama {num(total / values.length, 1)}</p>
      </header>
      <div className={'Is-bars' + (values.length > 40 ? ' is-dense' : '')} onmouseleave={() => (p.hover = null)}>
        {ticks.map((t) => <u style={{ bottom: (t / top) * 100 + '%' }}><em>{num(t)}</em></u>)}
        {values.map((v, i) => (
          <button type="button" aria-label={`${day(dates[i], true)}: ${num(v)} ${UNIT[key]}`} className={h === i ? 'is-on' : ''} onmouseenter={() => (p.hover = i)} onfocus={() => (p.hover = i)} onblur={() => (p.hover = null)}><i style={{ height: (v / top) * 100 + '%' }}></i></button>
        ))}
        {!total ? <p>Bu dönemde veri yok.</p> : null}
        {h !== null && values[h] !== undefined ? <div className={'Is-tip' + (at(h) > 70 ? ' is-left' : '')} style={{ left: at(h) + '%' }}><b>{num(values[h])} {UNIT[key]}</b><span>{day(dates[h], true)}</span></div> : null}
      </div>
      <div className="Is-axis" aria-hidden="true">{labels.map((i) => <span style={{ left: at(i) + '%' }}>{day(dates[i])}</span>)}</div>
    </section>
  );
}

const ROWS = 5;
const ALL = <small>Bütün zamanlar</small>;

/** Yan yana beş fotoğraf. Dönemde beşten az konu görüntülendiyse genel sıralamayla açılır; seçim değiştirilebilir */
function topics(p, d) {
  const { Thumb } = kit();
  const all = d.topViewedAllTime || [];
  const canPick = all.length > 0 && d.topViewed.length > 0;
  const showAll = all.length > 0 && (p.scope ? p.scope === 'all' || !d.topViewed.length : d.topViewed.length < ROWS);
  const list = (showAll ? all : d.topViewed).slice(0, ROWS);
  if (!list.length) return null;
  return (
    <section className="Is-topics">
      <header><h2>En çok görüntülenen konular</h2>{canPick ? <Pick value={showAll ? 'all' : 'days'} options={[['days', `Son ${d.days} gün`], ['all', 'Bütün zamanlar']]} onchange={(k) => (p.scope = k)} /> : showAll ? ALL : null}</header>
      <div>
        {list.map((t) => (
          <Link key={t.id} href={t.url} title={t.title}>
            <Thumb kind="discussions" id={topicId(t.url)} empty={<span className="Is-noPhoto"><i className="far fa-comment" aria-hidden="true"></i></span>} />
            <b>{t.title}</b><span>{num(t.count)} görüntülenme, {num(Math.max(0, t.comments - 1))} yanıt</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** Eşit sütunlarda beşer satırlık listeler; verisi olmayan sütun hiç çıkmaz, kalanlar genişliği paylaşır */
function lists(d) {
  const posters = d.topPosters.length ? d.topPosters : d.postersAllTime || [];
  const tags = d.topMainTags || [];
  const most = Math.max(1, ...tags.map((t) => t.count));
  const parts = [
    d.topPosts.length ? (
      <section>
        <header><h2>En çok okunan mesajlar</h2></header>
        {d.topPosts.slice(0, ROWS).map((t) => <Link className="Is-row" href={t.url}><Face name={t.author} src={t.authorAvatar} /><span><b>{t.title}</b><small>{t.author ? `${t.author}, ` : ''}{t.number}. mesaj</small></span><strong>{num(t.count)}</strong></Link>)}
      </section>
    ) : null,
    posters.length ? (
      <section>
        <header><h2>En çok yazanlar</h2>{d.topPosters.length ? null : ALL}</header>
        {posters.slice(0, ROWS).map((u) => <Link className="Is-row" href={u.url}><Face name={u.displayName} src={u.avatarUrl} /><span><b>{u.displayName}</b></span><em>{num(u.count)} mesaj</em></Link>)}
      </section>
    ) : null,
    tags.length ? (
      <section>
        <header><h2>En hareketli kategoriler</h2>{d.mainTagsAllTime ? ALL : null}</header>
        {tags.slice(0, ROWS).map((t) => <Link className="Is-row" href={t.url} title={t.name}><span>{t.name}<i><u style={{ width: (t.count / most) * 100 + '%' }}></u></i></span><strong>{num(t.count)}</strong></Link>)}
      </section>
    ) : null,
  ].filter(Boolean);
  return parts.length ? <div className="Is-lists" style={{ '--n': parts.length }}>{parts}</div> : null;
}

export function statsPage(p) {
  const { Band } = kit();
  const d = p.data;
  const tab = (n) => <button type="button" className={p.days === n ? 'is-on' : ''} aria-pressed={String(p.days === n)} disabled={p.loading} onclick={() => { p.days = n; p.hover = null; p.load(); }}>Son {n} gün</button>;
  const body = () => {
    if (p.denied) return <p className="Tp-none">İstatistikleri görme izniniz yok.</p>;
    if (!d) return <p className="Tp-none">İstatistikler geliyor</p>;
    const s = d.summary || {};
    const v = d.visitors || {};
    const totals = [['posts', 'mesaj'], ['photos', 'fotoğraf'], ['discussions', 'konu'], ['users', 'üye']].filter(([k]) => s[k]);
    const reads = [[v.members, 'okuyan üye'], [v.guestVisits, 'misafir', 'Her günün ayrı misafirlerinin toplamı'], [v.discussionViews, 'konu görüntülenmesi'], [v.postViews, 'mesaj okunması']];
    return [
      <div className="Is-totals">
        {totals.map(([k, name]) => <p><b>{num(s[k].total)}</b>{name}{s[k].today > 0 ? <small>bugün {num(s[k].today)}</small> : null}</p>)}
        {s.online ? <p><b>{num(s.online.now)}</b>çevrimiçi{app.forum.attribute('canViewOnlineUsersWidget') ? <Link href={app.route('framio.online')}>Kimler var</Link> : null}</p> : null}
      </div>,
      chart(p, d),
      <div className="Is-reads">{reads.map(([n, name, note]) => <p title={note}><b>{num(n)}</b>{name}</p>)}</div>,
      topics(p, d),
      lists(d),
    ];
  };
  const dates = d && d.daily.dates;
  return (
    <div className="Tp-page Is-page">
      <Band title="İstatistikler" tabs={p.denied ? null : [7, 30, 90].map(tab)} end={dates ? <span>{day(dates[0], true)} ile {day(dates[dates.length - 1], true)} arası</span> : null} />
      <main>{body()}</main>
    </div>
  );
}
