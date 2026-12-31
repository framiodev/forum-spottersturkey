import app from 'flarum/forum/app';
import { override } from 'flarum/common/extend';
import UserPage from 'flarum/forum/components/UserPage';
import Dropdown from 'flarum/common/components/Dropdown';
import Link from 'flarum/common/components/Link';
import HomeWelcome from './components/HomeWelcome';
import PhotoWall from './components/PhotoWall';
import ProfileHead from './components/ProfileHead';
import { ownedFeed } from './utils/photoFeed';
import { isShowcase } from './utils/newDesign';

/** Sekme olarak görünenler; eklentilerin geri kalan sayfaları "Diğer" menüsünde */
const TABS = ['posts', 'photo-map', 'friendship', 'badges', 'customPageLink'];
const MAX_TABS = 6;

const onMain = () => ['user', 'user.posts'].includes(app.current.get('routeName'));
const onPosts = () => onMain() && m.route.param('sekme') === 'mesajlar';

/**
 * Üye profili (yeni tasarım): karşılama alanı üyenin kapağı ya da kendi fotoğraflarıyla açılır, altında sekmeler.
 * İlk sekme fotoğraf duvarı; mesajlar ?sekme=mesajlar adresinde.
 */
export default function installProfile() {
  override(UserPage.prototype, 'hero', function (original) {
    const user = this.user;
    if (!isShowcase() || !user) return original();
    const card = <ProfileHead user={user} />;

    const url = user.attribute('cover');
    const number = (key, or) => Number(user.attribute(key) ?? or);
    return (
      <HomeWelcome
        key={'user-' + user.id() + (url || '')}
        page={{
          className: 'is-profile',
          slug: '@user/' + user.id(),
          fallback: false,
          card,
          cover: url ? { url, x: number('cover_focal_x', 50), y: number('cover_focal_y', 50), zoom: Math.max(1, number('cover_zoom', 1)) } : null,
        }}
      />
    );
  });

  override(UserPage.prototype, 'sidebar', function (original) {
    if (!isShowcase() || !this.user) return original();

    const user = this.user;
    const all = this.navItems();
    // Sitenin hikâyeleri Akış'ta; aynı adlı eski bölüm (profile-stories) menüde ikinci kez durmaz
    if (all.has('profilestories')) all.remove('profilestories');
    // "Profilini düzenle" düğmesiyle karışmasın: bu sayfada yönetimin tanımladığı sorular yanıtlanır
    // Hiç soru yoksa boş sayfaya giden bağlantı da olmaz
    if (all.has('masquerade')) app.store.all('masquerade-fields').length ? (all.get('masquerade').children = 'Profil soruları') : all.remove('masquerade');
    // Güvenlik ve engellenenler Ayarlar'ın bölümleri
    if (app.session.user === user) ['security', 'ignored-users'].forEach((name) => all.has(name) && all.remove(name));
    // Uyarılar ve yetkili notları tek sekmede (moderation modern/Record.js)
    const me = app.session.user;
    const modItem = all.has('warnings') ? all.get('warnings') : all.has('notes') ? all.get('notes') : null;
    ['warnings', 'notes'].forEach((name) => all.has(name) && all.remove(name));
    const staff = me && ((me.canViewModeratorNotes && me.canViewModeratorNotes()) || (me.canManageWarnings && me.canManageWarnings()));
    const names = all.toArray().map((i) => i.itemName);
    const entries = all.toArray();
    const tabs = TABS.filter((name) => names.includes(name) && name !== 'posts').slice(0, MAX_TABS - 1);
    const rest = entries.filter((i) => i.itemName !== 'posts' && !tabs.includes(i.itemName));
    const base = app.route('user', { username: user.slug() });
    const own = (label, href, active, count) => (
      <li>
        <Link className={active ? 'active' : ''} href={href} aria-current={active ? 'page' : undefined}>
          {label}
          {count ? <span className="Button-badge">{count}</span> : null}
        </Link>
      </li>
    );
    const extra = this.sidebarItems();
    if (extra.has('nav')) extra.remove('nav');

    return (
      <nav className="ProfileTabs">
        <ul>
          {own('Fotoğraflar', base, onMain() && !onPosts())}
          {own('Mesajlar', base + '?sekme=mesajlar', onPosts(), user.commentCount())}
          {tabs.map((name) => {
            const item = all.get(name);
            const active = item.tag && item.tag.isActive && item.tag.isActive(item.attrs || {});
            const count = { friendship: 'friendCount', badges: 'badgeCount' }[name];
            if (name === 'photo-map' || count) return own(name === 'photo-map' ? 'Harita' : name === 'badges' ? 'Rozetler' : 'Arkadaşlar', item.attrs.href, active, count && user.attribute(count));
            return <li className={active ? 'active' : ''}>{item}</li>;
          })}
          {modItem ? own(staff ? 'Moderasyon' : 'Uyarılarınız', modItem.attrs.href, ['user.warnings', 'user.notes'].includes(app.current.get('routeName')), user.visibleWarningCount && user.visibleWarningCount()) : null}
          {rest.length ? (
            <li className="ProfileTabs-more">
              <Dropdown label="Diğer" buttonClassName="Button Button--text" menuClassName="Dropdown-menu--right">
                {rest}
              </Dropdown>
            </li>
          ) : null}
        </ul>
        {extra.toArray()}
      </nav>
    );
  });

  override('flarum/forum/components/PostsUserPage', 'content', function (original, ...args) {
    // Beğeniler gibi sayfalar da bu bileşenden türer: fotoğraf duvarı yalnız profilin ilk sekmesinde
    if (!isShowcase() || !onMain() || onPosts()) return original(...args);
    const feed = ownedFeed('user', this.user.id());
    return (
      <div className="ProfilePhotos">
        {[<PhotoWall key={feed} feed={feed} empty="Bu üye henüz fotoğraf paylaşmadı." />]}
      </div>
    );
  });
}
