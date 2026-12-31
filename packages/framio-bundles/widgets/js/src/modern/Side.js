import app from 'flarum/common/app';
import Link from 'flarum/common/components/Link';
import { live, activityText, onlinePageUrl } from '../online-users-widget/common/onlineLive';
import { membersPageUrl } from '../forum-statistics-widget/common/components/NewMembersWidget';
import { Face, isModern, kit } from './util';

/** Alt bölümler (geniş sayfalarda yan yana) ve sağ sütun (yeni tasarım): forum özeti, çevrimiçiler ile yeni üyeler, ayın fotoğrafçıları, en çok yazanlar, sosyal hesaplar */

const member = (username) => app.route('user', { username });
const box = (title, more, body) => <section className="Yp-side"><header><h3>{title}</h3>{more}</header>{body}</section>;

/** Çevrimiçi kartı; yenileme OnlineUsersWidget'tadır */
export function onlineSide(widget) {
  const all = <Link href={onlinePageUrl()}>Tümü</Link>;
  if (!widget.activityMode()) {
    // Ne yaptıklarını görme izni olmayan yalnız yüzleri görür
    const users = (app.forum.onlineUsers() || []).filter(Boolean);
    return box('Şu an çevrimiçi', all, users.length ? <div className="Yp-faces">{users.slice(0, 12).map((u) => <Link href={member(u.slug())} title={u.displayName()} aria-label={u.displayName()}><Face name={u.displayName()} src={u.avatarUrl()} online={true} /></Link>)}</div> : <p>Şu an kimse yok.</p>);
  }
  const rows = live.rows || [];
  return box('Şu an çevrimiçi', all, [
    rows.slice(0, 4).map((r) => <Link className="Yp-person" href={r.activity && r.activity.href ? r.activity.href : member(r.username)}><Face name={r.displayName} src={r.avatarUrl} online={true} /><span><b>{r.displayName}</b><small>{r.isMe ? 'Siz' : activityText(r.activity)}</small></span></Link>),
    live.total > 4 ? <p>{live.total - 4} üye daha</p> : null,
    !rows.length ? <p>{live.rows ? 'Şu an kimse yok.' : 'Üyeler geliyor'}</p> : null,
  ]);
}

/** Son 30 günün en çok paylaşan üç üyesi (GET /framio/photographers) ve ilkinin son fotoğrafı */
let top = null;
export function photographersSide() {
  if (!top) {
    top = { list: [] };
    app
      .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/photographers', errorHandler: () => {} })
      .then((res) => { top = res; m.redraw(); })
      .catch(() => {});
  }
  if (!top.list.length) return null;
  const first = top.list[0];
  const photo = kit().latestPhotos('users', [first.id])(first.id).photos[0];
  const more = membersPageUrl();
  return box(top.month ? 'Ayın fotoğrafçıları' : 'En çok paylaşanlar', more ? <Link href={more.split('?')[0]}>Üyeler</Link> : null, [
    photo ? <Link className="Yp-sidePhoto" href={app.route('discussion.near', { id: photo.discussion, near: photo.number })} aria-label={`${first.displayName}: son fotoğrafı`}><img src={photo.src} alt="" loading="lazy" style={photo.ratio ? { aspectRatio: String(photo.ratio) } : {}} /></Link> : null,
    top.list.map((u) => <Link className="Yp-person" href={member(u.username)}><Face name={u.displayName} src={u.avatarUrl} /><span><b>{u.displayName}</b></span><small>{u.photos.toLocaleString('tr-TR')} paylaşım</small></Link>),
  ]);
}

/** Bu ayın en çok yazanları (top-posters); veriyi TopPostersWidget yükler */
export function postersSide(title, users, counts) {
  if (!users.length) return null;
  return box(title, null, users.slice(0, 3).map((u) => <Link className="Yp-person" href={member(u.slug())}><Face name={u.displayName()} src={u.avatarUrl()} /><span><b>{u.displayName()}</b></span><small>{Number(counts[u.id()] || 0).toLocaleString('tr-TR')} mesaj</small></Link>));
}

export function membersSide() {
  const members = ((app.forum.attribute('framioStats') || {}).newMembers || []).slice(0, 6);
  if (!members.length) return null;
  const more = membersPageUrl();
  return box('Aramıza katılanlar', more ? <Link href={more}>Tümü</Link> : null, <div className="Yp-faces">{members.map((u) => <Link href={member(u.username)} title={u.displayName} aria-label={u.displayName}><Face name={u.displayName} src={u.avatar} /></Link>)}</div>);
}

/** Forumun sayıları; paneldeki istatistik ayarında kapatılan sayı burada da görünmez */
export function statsSide(stats, config, href) {
  const on = (key) => config.metrics.some((x) => x.key === key && x.enabled) && stats && stats[key];
  const shown = [['discussions', 'konu'], ['posts', 'mesaj'], ['photos', 'fotoğraf'], ['users', 'üye']].filter(([key]) => on(key));
  const today = ['posts', 'photos'].filter((k) => on(k) && stats[k].today > 0).map((k) => `${stats[k].today} ${k === 'posts' ? 'mesaj' : 'fotoğraf'}`);
  if (!shown.length) return null;
  return (
    <section className="Yp-side is-sum">
      <header><h3>Forumda</h3>{href ? <Link href={href}>İstatistikler</Link> : null}</header>
      <dl>{shown.map(([key, name]) => <div><dt>{name}</dt><dd>{Number(stats[key].total || 0).toLocaleString('tr-TR')}</dd></div>)}</dl>
      {config.showDelta && today.length ? <p>Bugün {today.join(', ')}</p> : null}
    </section>
  );
}

const SOCIAL = [['Facebook', 'fblink', 'facebook-f', 'Facebook'], ['Youtube', 'ytlink', 'youtube', 'YouTube'], ['Twitter', 'twlink', 'x-twitter', 'X'], ['Github', 'ghlink', 'github', 'GitHub']];
/** Sağ kenardaki yuvarlak düğmelerin (socialcards) yerine */
export function socialSide() {
  const links = SOCIAL.filter(([key, link]) => app.forum.attribute('Show' + key) === true && /^https?:\/\//i.test(app.forum.attribute(link) || ''));
  if (!links.length) return null;
  return <section className="Yp-side is-social">{links.map(([, link, icon, name]) => <a href={app.forum.attribute(link)} target="_blank" rel="noopener noreferrer" aria-label={name} title={name}><i className={'fab fa-' + icon} aria-hidden="true"></i></a>)}</section>;
}

const ORDER = { forumStatistics: 1, onlineUsers: 2, newMembers: 3 };
/** EndWidgetSection'ın içi; paneldeki yerleşimde kapatılan bölüm burada da çıkmaz, bilinmeyenler kendi görünümüyle */
export function sideColumn(widgets) {
  const parts = widgets.map((w) => [ORDER[w.key] || 5, w.component.component({ state: w.state })]);
  parts.push([4, photographersSide()], [6, socialSide()]);
  parts.sort((a, b) => a[0] - b[0]);
  const at = (from, to) => parts.filter(([n]) => n >= from && n <= to).map((p) => p[1]);
  const people = at(2, 3);
  // Forum özeti her zaman başta; çevrimiçiler ile yeni üyeler aynı sütunda
  return <div className="FofWidgets-sideNavAlt Yp-column">{at(1, 1)}{people.length ? <div className="Yp-pair">{people}</div> : null}{at(4, 6)}</div>;
}
export { isModern };
