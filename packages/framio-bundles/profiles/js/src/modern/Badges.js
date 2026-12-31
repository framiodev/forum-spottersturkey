import app from 'flarum/forum/app';
import Avatar from 'flarum/common/components/Avatar';
import Dropdown from 'flarum/common/components/Dropdown';
import Link from 'flarum/common/components/Link';
import getRarityInfo, { formatPercent } from '../badges/common/helpers/getRarityInfo';
import { people } from './util';

/** Rozetler sayfası ve profildeki Rozetler sekmesi (yeni tasarım) */

const day = (date) => new Date(date).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
/** Simge kutusuz, rozetin kendi renginde; beyaz simgeli rozetlerde zemin rengi kullanılır */
const pale = (c) => { const h = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c || ''); if (!h) return !c || /^white$/i.test(c); const x = h[1].length === 3 ? h[1].replace(/./g, '$&$&') : h[1]; return [0, 2, 4].every((i) => parseInt(x.slice(i, i + 2), 16) > 215); };
const mark = (badge) => <i className={'Bd-icon ' + badge.icon()} style={{ color: pale(badge.iconColor()) ? badge.backgroundColor() : badge.iconColor() }} aria-hidden="true"></i>;
/** Adresteki ?badge=, geri tuşu her seçimde takılmasın diye yerinde değişir */
const address = (id) => window.history.replaceState(window.history.state, '', app.route('badges') + (id ? '?badge=' + id : ''));

/** Sağda ayrıntısı duran rozet. p: BadgesPage */
export function selectBadge(p, badge) {
  if (p.selected === badge) return;
  p.selected = badge;
  p.owners = null;
  app.store
    .find('user-badges', { filter: { badge: String(badge.id()) }, include: 'user', sort: '-earnedAt', page: { limit: 20 } }, undefined, { errorHandler: () => {} })
    .then((list) => { if (p.selected === badge) p.owners = list; })
    .catch(() => { if (p.selected === badge) p.owners = []; })
    .then(() => m.redraw());
}

function detail(p) {
  const badge = p.selected;
  if (!badge) return null;
  const n = badge.earnedCount() || 0;
  const rarity = getRarityInfo(n, app.forum.attribute('userCount') || 1);
  const owners = (p.owners || []).filter((o) => o.user && o.user());
  return (
    <aside className="Bd-detail">
      <header>{mark(badge)}<div><h2>{badge.name()}</h2><small>{badge.isEarned() ? 'Bu rozet sizde var' : badge.category() ? badge.category().name() : ''}</small></div></header>
      {badge.description() ? <p>{badge.description()}</p> : null}
      <p className="is-muted">{n ? <>{rarity.label}: üyelerin %{formatPercent(rarity.percent).replace(/[%\s]/g, '')} kadarında var.</> : 'Henüz kimse kazanmadı.'}</p>
      {n ? <h3>Kimlerde var</h3> : null}
      {n && !p.owners ? <p className="is-muted">Üyeler geliyor</p> : null}
      {owners.map((o) => <Link key={o.id()} href={app.route.user(o.user())}><Avatar user={o.user()} /><span>{o.user().displayName()}</span><small>{day(o.earnedAt())}</small></Link>)}
      {n > owners.length && owners.length === 20 ? <p className="is-muted">Son kazanan 20 üye.</p> : null}
    </aside>
  );
}

export function badgesPage(p) {
  const mine = p.mine;
  const shown = mine ? p.badges.filter((b) => b.isEarned()) : p.badges;
  const groups = p.categories.map((c) => [c.id(), c.name(), c.description(), shown.filter((b) => b.category() && b.category().id() === c.id())]);
  const known = groups.flatMap((g) => g[3]);
  groups.push(['other', groups.some((g) => g[3].length) ? 'Diğer rozetler' : 'Rozetler', null, shown.filter((b) => !known.includes(b))]);
  const got = p.badges.filter((b) => b.isEarned()).length;
  const tab = (on, name) => <button type="button" className={p.mine === on ? 'is-on' : ''} aria-pressed={String(p.mine === on)} onclick={() => (p.mine = on)}>{name}</button>;
  return (
    <div className="Tp-page">
      <header className="Tp-band"><div>
        <div className="Tp-title"><h1>Rozetler</h1></div>
        <nav>{tab(false, 'Bütün rozetler')}{app.session.user ? tab(true, `Sizin rozetleriniz${got ? ` (${got})` : ''}`) : null}
          {app.session.user && got && app.forum.attribute('canViewUserBadges') ? <span className="Tp-end"><Link href={app.route('user.badges', { username: app.session.user.slug() })}>Profilinizde göstereceklerinizi seçin</Link></span> : null}
        </nav>
      </div></header>
      <main className="Bd-main">
        <div>
          {groups.filter((g) => g[3].length).map(([id, name, note, list]) => (
            <section key={id}>
              <h2>{name}</h2>{note ? <p className="is-muted">{note}</p> : null}
              <div className="Bd-list">
                {list.map((b) => (
                  <button type="button" key={b.id()} className={(p.selected === b ? 'is-on' : '') + (app.session.user && !b.isEarned() ? ' is-locked' : '')} aria-pressed={String(p.selected === b)} onclick={() => { selectBadge(p, b); address(b.id()); }}>
                    {mark(b)}<span><b>{b.name()}</b>{b.description() ? <span>{b.description()}</span> : null}<small>{b.earnedCount() ? `${people().count(b.earnedCount())} üye` : 'Henüz kimse kazanmadı'}</small></span>
                  </button>
                ))}
              </div>
            </section>
          ))}
          {!shown.length ? [<p key="none" className="Tp-none">{p.loading ? 'Rozetler geliyor' : mine ? 'Henüz rozetiniz yok.' : 'Henüz rozet tanımlanmamış.'}</p>] : null}
        </div>
        {detail(p)}
      </main>
    </div>
  );
}

/** Profildeki sekme. p: UserBadgesPage */
export function userBadges(p) {
  if (p.loading) return <p className="Tp-none">Rozetler geliyor</p>;
  const moderate = app.forum.attribute('canGiveBadges') || app.forum.attribute('canModerateBadges');
  const own = app.session.user && p.user && app.session.user.id() === p.user.id();
  return (
    <div className="Tp-friends">
      <header>
        <h2>{own ? 'Rozetleriniz' : 'Rozetleri'}</h2>{p.totalBadgeCount ? <span>{p.totalBadgeCount}</span> : null}
        {moderate ? [<button type="button" onclick={() => p.showAssignModal()}>Rozet ver</button>, <button type="button" onclick={() => p.showRecalculateModal()}>Yeniden hesapla</button>] : null}
        <Link href={app.route('badges')}>Bütün rozetler</Link>
      </header>
      <div className="Bd-list">
        {p.userBadges.filter((u) => u.badge()).map((u) => {
          const b = u.badge();
          const revoke = moderate && u.grantedBy() === 'manual';
          const hidden = own && !u.showOnCard();
          return (
            <div key={u.id()} className={hidden ? 'is-locked' : ''}>
              {mark(b)}
              <span><b><Link href={app.route('badges') + '?badge=' + b.id()}>{b.name()}</Link></b>{b.description() ? <span>{b.description()}</span> : null}{u.reason() ? <span>{u.reason()}</span> : null}
                <small>{day(u.earnedAt())}{u.isPrimary() ? ', öne çıkan' : ''}{hidden ? ', profil kartında gizli' : ''}{p.isRecentBadge(u.earnedAt()) && app.forum.attribute('badgeNewHighlightEnabled') ? ', yeni' : ''}</small></span>
              {own || revoke ? (
                <Dropdown className="Tp-more" buttonClassName="Button" menuClassName="Dropdown-menu--right" icon="fas fa-ellipsis-h" label="" accessibleToggleLabel={`${b.name()}: işlemler`}>
                  {own ? <button type="button" className="Button" onclick={() => p.toggleFavorite(u)}>{u.isPrimary() ? 'Öne çıkarmayı bırak' : 'Öne çıkar'}</button> : null}
                  {own && !u.isPrimary() ? <button type="button" className="Button" onclick={() => p.toggleVisibility(u)}>{u.showOnCard() ? 'Profil kartında gizle' : 'Profil kartında göster'}</button> : null}
                  {revoke ? <button type="button" className="Button" onclick={() => p.revokeBadge(u, b.name())}>Rozeti geri al</button> : null}
                </Dropdown>
              ) : null}
            </div>
          );
        })}
      </div>
      {!p.userBadges.length ? <p className="Tp-none">{own ? 'Henüz rozetiniz yok.' : 'Henüz rozeti yok.'}</p> : null}
      {p.hasMoreBadges ? <button type="button" className="Tp-loadMore" disabled={p.loadingMore} onclick={() => p.loadUserBadges(true)}>{p.loadingMore ? 'Yükleniyor' : 'Daha fazla'}</button> : null}
    </div>
  );
}
