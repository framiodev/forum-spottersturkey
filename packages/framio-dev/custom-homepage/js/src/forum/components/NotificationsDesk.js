import app from 'flarum/forum/app';
import Avatar from 'flarum/common/components/Avatar';
import Link from 'flarum/common/components/Link';
import humanTime from 'flarum/common/utils/humanTime';
import Band from './Band';
import Thumb from './Thumb';

/** Bildirimler ve Bildirilenler sayfaları (yeni tasarım). Listeler çekirdeğin durumlarındadır (app.notifications, app.flags). */

const KINDS = {
  begeni: ['postLiked', 'postReacted'],
  yorum: ['postCommented', 'postCommentReplied', 'postMentioned', 'userMentioned', 'groupMentioned'],
  takip: ['newPost', 'newDiscussionInTag', 'newPostInTag', 'newDiscussionTag'],
};
const TABS = [['', 'Hepsi'], ['yeni', 'Okunmamış'], ['begeni', 'Beğeni ve ifadeler'], ['yorum', 'Yorum ve yanıtlar'], ['takip', 'Takip ettikleriniz']];
let tab = '';

const dayStart = () => new Date().setHours(0, 0, 0, 0);
function groupOf(date) {
  const from = dayStart();
  if (date >= from) return 'Bugün';
  if (date >= from - 6 * 86400000) return 'Bu hafta';
  return 'Daha eski';
}

function parts(n) {
  const subject = n.subject();
  const type = subject && subject.data.type;
  const discussion = type === 'discussions' ? subject : subject && typeof subject.discussion === 'function' ? subject.discussion() : null;
  return { discussion: discussion || null, post: type === 'posts' ? subject : null };
}

/** Sık bildirimlerin yazısı; burada olmayanlar kendi bileşeninin yazısıyla çıkar */
const TEXT = {
  postLiked: 'mesajınızı beğendi',
  postCommented: 'mesajınıza yorum yaptı',
  postCommentReplied: 'yorumunuza yanıt verdi',
  postMentioned: 'mesajınıza yanıt verdi',
  userMentioned: 'sizden bahsetti',
  newPost: 'takip ettiğiniz konuya yazdı',
  newDiscussionInTag: 'takip ettiğiniz kategoride konu açtı',
  newPostInTag: 'takip ettiğiniz kategoriye yazdı',
  friendshipRequested: 'size arkadaşlık isteği gönderdi',
  friendshipDeclined: 'arkadaşlık isteğinizi reddetti',
  friendshipRemoved: 'sizi arkadaşlıktan çıkardı',
};

function row(n) {
  const Type = app.notificationComponents[n.contentType()];
  if (!Type) return null;
  // Metin ve bağlantı bildirimin kendi bileşeninden: eklentilerin bildirimleri de çalışır
  const item = new Type();
  item.attrs = { notification: n };
  // Verisi eksik ya da bozuk tek bildirim sayfayı düşürmesin
  const read = (get, or) => { try { return get(); } catch (e) { return or; } };
  const from = n.fromUser();
  const content = from && TEXT[n.contentType()] ? [<strong>{from.displayName()}</strong>, ' ', TEXT[n.contentType()]] : read(() => item.content(), from ? [<strong>{from.displayName()}</strong>, ' bir işlem yaptı'] : 'Yeni bildirim');
  const href = read(() => item.href(), '');
  const excerpt = read(() => item.excerpt(), null);
  const { discussion, post } = read(() => parts(n), {});
  const about = discussion ? discussion.title() : excerpt;
  const inside = [
    <Avatar user={n.fromUser() || null} />,
    <div><p>{content}</p><small>{about ? [<span>{about}</span>, ', '] : null}{humanTime(n.createdAt())}</small></div>,
    post || discussion ? <Thumb kind={post ? 'posts' : 'discussions'} id={(post || discussion).id()} /> : <span></span>,
  ];
  const attrs = { className: 'Yp-note' + (n.isRead() ? '' : ' is-new'), onclick: () => item.markAsRead() };
  return <li key={n.id()}>{href ? <Link href={href} {...attrs} external={String(href).includes('://') && !String(href).startsWith(app.forum.attribute('baseUrl'))}>{inside}</Link> : <button type="button" {...attrs}>{inside}</button>}</li>;
}

export function notificationsPage() {
  const state = app.notifications;
  const all = state.getPages().flatMap((p) => p.items).filter((n) => n.subject() !== undefined);
  const list = all.filter((n) => (!tab ? true : tab === 'yeni' ? !n.isRead() : KINDS[tab].includes(n.contentType())));
  const unread = app.session.user ? app.session.user.unreadNotificationCount() || 0 : 0;
  const groups = [];
  list.forEach((n) => {
    const name = groupOf(n.createdAt());
    if (!groups.length || groups[groups.length - 1][0] !== name) groups.push([name, []]);
    groups[groups.length - 1][1].push(n);
  });
  const loading = state.isLoading();
  return (
    <div className="Tp-page Yp-notes">
      <Band
        title="Bildirimler"
        tabs={TABS.map(([key, name]) => <button type="button" className={tab === key ? 'is-on' : ''} aria-pressed={String(tab === key)} onclick={() => (tab = key)}>{name}{key === 'yeni' && unread ? ` (${unread})` : ''}</button>)}
        end={[
          unread ? <button type="button" onclick={() => state.markAllAsRead()}>Hepsini okundu say</button> : null,
          all.length ? <button type="button" onclick={() => { if (window.confirm('Bütün bildirimleriniz silinsin mi? Bu geri alınamaz.')) state.deleteAll(); }}>Hepsini sil</button> : null,
          <Link href={app.route('settings') + '?bolum=bildirimler'}>Bildirim ayarları</Link>,
        ]}
      />
      <main>
        {groups.map(([name, items]) => <section><h2>{name}</h2><ul>{items.map(row).filter(Boolean)}</ul></section>)}
        {!list.length ? <p className="Tp-none">{loading ? 'Bildirimler geliyor' : tab === 'yeni' ? 'Okunmamış bildiriminiz yok.' : tab ? 'Bu türde bildirim yok.' : 'Henüz bildiriminiz yok.'}</p> : null}
        {state.hasNext() ? <button type="button" className="Tp-loadMore" disabled={loading || state.isLoadingNext()} onclick={() => state.loadNext()}>{state.isLoadingNext() ? 'Yükleniyor' : 'Daha eski bildirimler'}</button> : null}
      </main>
    </div>
  );
}

const REASONS = { off_topic: 'Konu dışı', inappropriate: 'Uygunsuz', spam: 'İstenmeyen içerik', other: 'Diğer' };

export function flagsPage() {
  const state = app.flags;
  const flags = state.getPages().flatMap((p) => p.items).filter((f) => f.post());
  return (
    <div className="Tp-page Yp-notes">
      <Band title="Bildirilen mesajlar" tabs={[<span className="is-on">Bekleyenler{flags.length ? ` (${flags.length}${state.hasNext() ? '+' : ''})` : ''}</span>]} />
      <main>
        <ul>
          {flags.map((f) => {
            const post = f.post();
            const who = post.user();
            const by = f.user();
            const why = f.type() === 'approval' ? 'onay bekliyor' : f.type() === 'user' ? 'bildirildi' : 'incelenmeyi bekliyor';
            const reason = [REASONS[f.reason()] || f.reason(), f.reasonDetail()].filter(Boolean).join(': ');
            return (
              <li key={f.id()}>
                <Link className="Yp-note" href={app.route.post(post)}>
                  <Avatar user={who || null} />
                  <div><p><strong>{who ? who.displayName() : 'Silinmiş üye'}</strong> üyesinin mesajı {why}{reason ? <>: {reason}</> : null}</p><small><span>{post.discussion() ? post.discussion().title() : ''}</span>, {humanTime(f.createdAt())}{by ? `, bildiren ${by.displayName()}` : ''}</small></div>
                  <Thumb kind="posts" id={post.id()} empty={<span></span>} />
                </Link>
              </li>
            );
          })}
        </ul>
        {!flags.length ? <p className="Tp-none">{state.isLoading() ? 'Mesajlar geliyor' : 'Bekleyen bildirim yok.'}</p> : null}
        {state.hasNext() ? <button type="button" className="Tp-loadMore" disabled={state.isLoadingNext()} onclick={() => state.loadNext()}>Daha fazla</button> : null}
      </main>
    </div>
  );
}
