import app from 'flarum/forum/app';
import Link from 'flarum/common/components/Link';
import humanTime from 'flarum/common/utils/humanTime';
import { live } from '../online-users-widget/common/onlineLive';
import { Face, kit, topicId } from './util';

/** "Şu an çevrimiçi" sayfası (yeni tasarım). p: OnlineUsersPage; 20 saniyelik yenileme ve ayırma ondadır */
export function onlinePage(p) {
  const { Band, Thumb } = kit();
  const allowed = app.forum.attribute('canViewOnlineUsersWidget');
  const rows = live.rows || [];
  const n = { all: live.total || rows.length, writing: 0, reading: 0, browsing: 0 };
  rows.forEach((r) => n[p.kind(r)]++);
  const list = p.filter === 'all' ? rows : rows.filter((r) => p.kind(r) === p.filter);
  const tab = ([key, name]) => <button type="button" className={p.filter === key ? 'is-on' : ''} aria-pressed={String(p.filter === key)} onclick={() => (p.filter = key)}>{name} ({n[key]})</button>;
  const tabs = !allowed ? null : (live.canViewActivity ? [['all', 'Hepsi'], ['writing', 'Yazanlar'], ['reading', 'Okuyanlar'], ['browsing', 'Gezenler']] : [['all', 'Hepsi']]).map(tab);
  return (
    <div className="Tp-page">
      <Band title="Şu an çevrimiçi" tabs={tabs} end={allowed ? <span>Kendiliğinden yenilenir</span> : null} />
      <main>
        {list.map((r) => {
          const a = r.activity;
          const topic = a && topicId(a.href);
          const since = a && a.since ? a.since : r.lastSeenAt;
          const me = app.route('user', { username: r.username });
          return (
            <article key={r.id} className="Yp-online">
              <Link href={me} tabindex="-1" aria-hidden="true"><Face name={r.displayName} src={r.avatarUrl} online={true} /></Link>
              <div><h2><Link href={me}>{r.displayName}</Link>{r.isMe ? <small>siz</small> : null}</h2>
                <p>{!a ? 'Çevrimiçi' : a.subject ? [a.href ? <Link href={a.href}>{a.subject}</Link> : <b>{a.subject}</b>, ' ', a.text] : a.href ? <Link href={a.href}>{a.text}</Link> : a.text}</p></div>
              <small>{since ? humanTime(new Date(since)) : ''}</small>
              <span>{topic ? <Link href={a.href} tabindex="-1" aria-hidden="true"><Thumb kind="discussions" id={topic} /></Link> : null}</span>
            </article>
          );
        })}
        {!list.length ? [<p key="none" className="Tp-none">{!allowed ? 'Çevrimiçi üyeleri görme izniniz yok.' : live.rows === null ? 'Üyeler geliyor' : 'Şu an burada kimse yok.'}</p>] : null}
        {live.total > rows.length && p.filter === 'all' ? [<p key="rest" className="Tp-none">İlk {rows.length} üye gösteriliyor.</p>] : null}
      </main>
    </div>
  );
}
