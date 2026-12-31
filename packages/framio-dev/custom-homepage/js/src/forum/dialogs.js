import app from 'flarum/forum/app';
import { extend, override } from 'flarum/common/extend';
import ModalManagerState from 'flarum/common/states/ModalManagerState';
import SessionDropdown from 'flarum/forum/components/SessionDropdown';
import Notification from 'flarum/forum/components/Notification';
import NotificationType from 'flarum/forum/components/NotificationType';
import Avatar from 'flarum/common/components/Avatar';
import Link from 'flarum/common/components/Link';
import username from 'flarum/common/helpers/username';
import humanTime from 'flarum/common/utils/humanTime';
import ArchiveSearchModal from './components/ArchiveSearchModal';
import AuthPhoto, { hasAuthPhoto } from './components/AuthPhoto';
import { isShowcase } from './utils/newDesign';

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

/** Son bir hafta göreli, bu yıl "3 Tem", öncesi "4 Ara 2025" */
function shortDate(date) {
  const now = new Date();
  if (now - date < 7 * 86400000) return humanTime(date);
  const day = date.getDate() + ' ' + MONTHS[date.getMonth()];
  return date.getFullYear() === now.getFullYear() ? day : day + ' ' + date.getFullYear();
}

/** Bildirimin ait olduğu tartışma (doğrudan ya da mesaj üzerinden) */
function discussionOf(notification) {
  const subject = notification.subject();
  if (!subject) return null;
  if (subject.data.type === 'discussions') return subject;
  return typeof subject.discussion === 'function' ? subject.discussion() || null : null;
}

/** Yeni tasarımın ortak pencereleri (768px ve üstü): giriş, arama, hesap menüsü, bildirimler. Görünüm: less/dialogs.less */
export default function installDialogs() {
  // Arama düğmesi çekirdeğin penceresi yerine yenisini açar
  override(ModalManagerState.prototype, 'show', function (original, component, attrs, ...rest) {
    if (attrs && attrs.searchState && attrs.sources && isShowcase()) return original(ArchiveSearchModal, { searchState: attrs.searchState }, ...rest);
    return original(component, attrs, ...rest);
  });

  // Sunucu arama seçeneklerini (durum:okunmamış, yazar:…) düz yazı sanıp boş liste hazırlar: sayfa yenilenince de tarayıcı arasın
  app.beforeMount(() => {
    const q = new URLSearchParams(window.location.search).get('q');
    if (q && app.search.gambits.apply('discussions', { q }).q !== q) app.data.apiDocument = null;
  });

  // Giriş, kayıt ve şifre yenileme: solda fotoğraf, sağda form
  ['LogInModal', 'SignUpModal', 'ForgotPasswordModal'].forEach((name) => {
    const path = 'flarum/forum/components/' + name;
    const wide = () => isShowcase() && hasAuthPhoto() && window.innerWidth > 991;
    override(path, 'className', (original) => original() + (isShowcase() ? ' AuthModal' + (wide() ? ' AuthModal--photo' : '') : ''));
    extend(path, 'view', (vnode) => {
      if (wide()) vnode.children[0].children.push(<AuthPhoto />);
    });
  });

  // Kutunun adı içinde değil üstünde durur
  extend('flarum/forum/components/LogInModal', 'fields', (items) => {
    if (!isShowcase()) return;
    [
      ['identification', 'Kullanıcı adı ya da e-posta'],
      ['password', 'Şifre'],
    ].forEach(([key, label]) => {
      if (!items.has(key)) return;
      items.setContent(
        key,
        <div className="Form-group">
          <label className="label">{label}</label>
          {items.get(key).children}
        </div>
      );
    });
  });

  // Hesap menüsünün başında üye
  extend(SessionDropdown.prototype, 'items', (items) => {
    const user = app.session.user;
    if (!user || !isShowcase()) return;
    items.add(
      'framio-me',
      <Link className="SessionMe" href={app.route.user(user)}>
        <Avatar user={user} />
        <span>
          <strong>{username(user)}</strong>
          <small>{(user.commentCount() || 0).toLocaleString('tr-TR')} mesaj</small>
        </span>
      </Link>,
      200
    );
  });

  // Bildirimler: üstte kim ne yaptı, altta hangi tartışmada ve ne zaman (tartışma başlıklarıyla gruplanmaz)
  extend(Notification.prototype, 'view', function (vnode) {
    if (!isShowcase()) return;
    const n = this.attrs.notification;
    const discussion = discussionOf(n);
    const about = discussion ? discussion.title() : vnode.attrs.excerpt;
    const text = Array.isArray(about) ? about.some(Boolean) : about;
    vnode.attrs.excerpt = [text ? <span>{about}</span> : null, <time>{shortDate(n.createdAt())}</time>];
    vnode.attrs.datetime = undefined;
  });
  override('flarum/forum/components/NotificationList', 'content', function (original, state) {
    if (!isShowcase() || !state.hasItems()) return original(state);
    const rows = state
      .getPages()
      .flatMap((page) => page.items)
      .filter((n) => typeof n.subject() !== 'undefined');
    return (
      <ul className="HeaderListGroup-content">
        {rows.map((n) => (
          <li key={n.id()}>
            <NotificationType notification={n} />
          </li>
        ))}
      </ul>
    );
  });
  extend('flarum/forum/components/NotificationList', 'view', (vnode) => {
    if (!isShowcase() || app.current.get('routeName') === 'notifications') return;
    vnode.attrs.footer = () => <Link href={app.route('notifications')}>Bütün bildirimler</Link>;
  });

  // Kategori seçimi: kaç kategori seçildiği düğmenin yanında
  extend('ext:flarum/tags/common/components/TagSelectionModal', 'content', function (parts) {
    if (!isShowcase() || !Array.isArray(parts)) return;
    const n = this.selected.length;
    parts.push(<p className="TagSelectionModal-count">{n ? n + ' kategori seçildi' : 'Henüz kategori seçmediniz'}</p>);
  });
}
