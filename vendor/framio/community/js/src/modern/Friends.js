import app from 'flarum/forum/app';
import Avatar from 'flarum/common/components/Avatar';
import Link from 'flarum/common/components/Link';
import RequestsModal from '../friendship/forum/components/RequestsModal';
import HistoryModal from '../friendship/forum/components/HistoryModal';
import RemoveFriendConfirmModal from '../friendship/forum/components/RemoveFriendConfirmModal';
import { Pick, icon, latest, people } from './util';

/**
 * Profildeki Arkadaşlar sekmesi (yeni tasarım). p: FriendsPage.
 * İstekler ayrı pencerede değil burada; veri ve işlemler RequestsModal'ın kendi işlevleriyle yapılır.
 */
export function requests(p, onchange) {
  const r = Object.assign(new RequestsModal(), { attrs: { user: p.user, onChange: onchange } });
  r.load('incoming');
  r.load('outgoing');
  return r;
}

function requestList(p, r) {
  const out = p.direction === 'outgoing';
  const s = r.state[out ? 'outgoing' : 'incoming'];
  const sent = r.state.outgoing.total;
  if (s.loading && !r.state.incoming.total && !sent) return null;
  if (!r.state.incoming.total && !sent) return null;
  return (
    <section className="Tp-requests">
      <header>
        <h2>{out ? 'Gönderdiğiniz istekler' : 'Arkadaşlık istekleri'}</h2><span>{s.total}</span>
        <button type="button" onclick={() => (p.direction = out ? 'incoming' : 'outgoing')}>{out ? 'Gelen istekler' : `Gönderdikleriniz${sent ? ` (${sent})` : ''}`}</button>
        <button type="button" onclick={() => app.modal.show(HistoryModal, { user: p.user })}>Geçmiş</button>
      </header>
      {s.items.map((q) => {
        const user = out ? q.recipient() : q.sender();
        if (!user) return null;
        const busy = r.busyId === q.id();
        return (
          <div key={q.id()} className="Tp-request">
            <Link href={app.route.user(user)}><Avatar user={user} /></Link>
            <div><Link href={app.route.user(user)}>{user.displayName()}</Link><small>{dayjs(q.createdAt()).fromNow()}</small></div>
            {out ? <button type="button" className="Tp-btn" disabled={busy} onclick={() => r.cancel(q)}>İsteği geri al</button> : [
              <button type="button" className="Tp-btn is-main" disabled={busy} onclick={() => r.accept(q)}>Kabul et</button>,
              <button type="button" className="Tp-btn" disabled={busy} onclick={() => r.decline(q)}>Reddet</button>,
            ]}
          </div>
        );
      })}
      {!s.items.length ? <p className="Tp-none">{out ? 'Bekleyen isteğiniz yok.' : 'Yeni istek yok.'}</p> : null}
      {s.hasMore ? <button type="button" className="Tp-loadMore" disabled={s.loadingMore} onclick={() => r.load(out ? 'outgoing' : 'incoming', true)}>Daha fazla</button> : null}
    </section>
  );
}

export function friendsTab(p) {
  if (p.friendsHidden) return <p className="Tp-none">Bu üyenin arkadaşları gizli.</p>;
  const own = !!p.user && app.session.user && app.session.user.id() === p.user.id();
  const moderate = app.forum.attribute('canModerateFriendships') === true;
  const mayRequest = own ? app.forum.attribute('canAddFriends') === true : moderate;
  if (mayRequest && !p.requests) p.requests = requests(p, () => p.loadFriends());
  const friends = p.friends.map((f) => [f, f.friend()]).filter(([, u]) => u);
  const photos = latest('users', friends.map(([, u]) => u.id()));
  const { monthYearSince } = people();
  return (
    <div className="Tp-friends">
      {p.requests ? requestList(p, p.requests) : null}
      <header>
        <h2>{own ? 'Arkadaşlarınız' : 'Arkadaşları'}</h2>{p.totalCount ? <span>{p.totalCount}</span> : null}
        {p.totalCount > 8 || p.search ? <label className="Tp-search">{icon('search')}<input type="search" placeholder="Arkadaş ara" value={p.search} oninput={(e) => p.onsearch(e.target.value)} /></label> : null}
      </header>
      {friends.length ? (
        <div className="Tp-cards">
          {friends.map(([f, u]) => {
            const x = photos(u.id()).photos[0];
            const remove = own || moderate;
            return (
              <article key={f.id()}>
                <Link href={app.route.user(u)} tabindex="-1" aria-hidden="true">{x ? <img src={x.src} alt="" loading="lazy" style={x.ratio ? { aspectRatio: String(x.ratio) } : {}} /> : <span className="Tp-nophoto">Henüz fotoğrafı yok</span>}</Link>
                <footer>
                  <Link href={app.route.user(u)} tabindex="-1" aria-hidden="true"><Avatar user={u} /></Link>
                  <div><Link href={app.route.user(u)}>{u.displayName()}</Link><small>{monthYearSince(new Date(f.createdAt()))} {own ? 'arkadaşsınız' : 'arkadaşı'}</small></div>
                  {remove ? <Pick className="is-right is-dots" label="" options={[['remove', 'Arkadaşlıktan çıkar']]} onchange={() => app.modal.show(RemoveFriendConfirmModal, { user: u, friendship: f, onRemoved: () => p.loadFriends() })} /> : null}
                </footer>
              </article>
            );
          })}
        </div>
      ) : <p className="Tp-none">{p.loading ? 'Arkadaşlar geliyor' : p.search ? 'Bu adla arkadaş bulunamadı.' : own ? 'Henüz arkadaşınız yok. Bir üyenin profilinden “Arkadaş ekle” ile istek gönderebilirsiniz.' : 'Henüz arkadaşı yok.'}</p>}
      {p.hasMore ? <button type="button" className="Tp-loadMore" disabled={p.loadingMore} onclick={() => p.loadFriends(true)}>{p.loadingMore ? 'Yükleniyor' : 'Daha fazla'}</button> : null}
    </div>
  );
}
