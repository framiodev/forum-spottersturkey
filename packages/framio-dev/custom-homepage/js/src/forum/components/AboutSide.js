import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Avatar from 'flarum/common/components/Avatar';
import Link from 'flarum/common/components/Link';
import UserCard from 'flarum/forum/components/UserCard';
import { count, linkInfo } from '../utils/people';

/** Profilin "Hakkında" sekmesindeki yan sütun: bağlantılar, konum, rozetler, arkadaşlar. attrs: user */
export default class AboutSide extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.badges = [];
    this.friends = [];
    const { user } = this.attrs;
    const own = app.session.user && app.session.user.id() === user.id();
    const quiet = { errorHandler: () => {} };
    if (app.forum.attribute('canViewUserBadges') && user.attribute('badgeCount')) {
      app.store.find('user-badges', { filter: { user: user.id() }, include: 'badge', sort: '-earnedAt', page: { limit: 6 } }, undefined, quiet).then((list) => { this.badges = list; m.redraw(); }).catch(() => {});
    }
    if (user.attribute('friendCount') && (own || app.forum.attribute('canViewOthersFriends') || app.forum.attribute('canModerateFriendships'))) {
      app.store.find('friendships', { filter: { user: user.id() }, include: 'friend', sort: '-createdAt', page: { limit: 7 } }, undefined, quiet).then((list) => { this.friends = list; m.redraw(); }).catch(() => {});
    }
  }

  view() {
    const { user } = this.attrs;
    const links = user.socialButtons && (!user.canViewSocialProfile || user.canViewSocialProfile()) ? (user.socialButtons() || []).filter((l) => l && /^https?:\/\//i.test(l.url || '')) : [];
    // Bağlantı içeren kısa yazı profil başlığında değil burada, tıklanabilir
    const bio = user.attribute('bio') || '';
    const text = /https?:/.test(bio) ? bio.split(/(https?:\/\/[^\s<>"]+)/).map((t, i) => (i % 2 ? <a href={t} target="_blank" rel="noopener noreferrer nofollow">{t.replace(/^https?:\/\/(www\.)?/, '')}</a> : t)) : null;
    const place = user.attribute('location');
    // Yönetimden tanımlanan profil soruları
    const fields = UserCard.prototype.infoItems.call({ attrs: { user } }).toArray().filter((i) => /^masquerade-bio-/.test(i.itemName || ''));
    const badges = this.badges.map((b) => b.badge && b.badge()).filter(Boolean);
    const friends = this.friends.map((f) => f.friend && f.friend()).filter(Boolean);
    if (!text && !links.length && !place && !fields.length && !badges.length && !friends.length) return null;
    return (
      <aside className="Pf-side">
        {text ? <section><p className="is-text">{text}</p></section> : null}
        {links.length ? (
          <section>
            <h3>Bağlantılar</h3>
            {links.map((l) => { const i = linkInfo(l.url); return <a href={l.url} target="_blank" rel="noopener noreferrer nofollow"><i className={i.icon} aria-hidden="true"></i><span>{i.text}</span></a>; })}
          </section>
        ) : null}
        {place || fields.length ? <section><h3>Bilgiler</h3>{place ? <p><i className="fas fa-location-dot" aria-hidden="true"></i><span>{place}</span></p> : null}{fields}</section> : null}
        {badges.length ? (
          <section>
            <h3>Rozetler <small>{count(user.attribute('badgeCount'))}</small></h3>
            {badges.map((b) => <Link href={app.route('user.badges', { username: user.username() })}><i className={b.icon()} aria-hidden="true"></i><span>{b.name()}</span></Link>)}
          </section>
        ) : null}
        {friends.length ? (
          <section>
            <h3>Arkadaşlar <small>{count(user.attribute('friendCount'))}</small></h3>
            <div className="Pf-faces">{friends.map((f) => <Link href={app.route.user(f)} title={f.displayName()} aria-label={f.displayName()}><Avatar user={f} /></Link>)}</div>
          </section>
        ) : null}
      </aside>
    );
  }
}
