import app from 'flarum/forum/app';
import { override } from 'flarum/common/extend';
import UserControls from 'flarum/forum/utils/UserControls';
import Avatar from 'flarum/common/components/Avatar';
import Dropdown from 'flarum/common/components/Dropdown';
import Link from 'flarum/common/components/Link';
import listItems from 'flarum/common/helpers/listItems';
import humanTime from 'flarum/common/utils/humanTime';
import username from 'flarum/common/helpers/username';
import { isShowcase } from './utils/newDesign';

/** Çekirdek kartı yarım saniye bekletir, sonra bütün sayfayı yeniden çizer. Kısa bir bekleme yine gerekir: fare üstünden
 * geçerken kartlar açılıp kapanmasın. */
const OPEN_MS = 110;
/** Profil fotoğrafından karta geçerken kapanmasın */
const CLOSE_MS = 220;
const FADE_MS = 120;
const HOVER = '.PostUser-name a, .Post-avatar';
const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

const joined = (date) => MONTHS[date.getMonth()] + ' ' + date.getFullYear();

function presence(user) {
  if (user.isOnline()) {
    const a = user.attribute('framioActivity');
    if (!a || !a.text) return <strong>Çevrimiçi</strong>;
    const subject = a.subject || a.text;
    return [<strong>Çevrimiçi</strong>, ', ', a.href ? <Link href={a.href}>{subject}</Link> : subject, a.subject ? ' ' + a.text : ''];
  }
  const seen = user.lastSeenAt();
  return seen ? ['Son görülme: ', <strong>{humanTime(seen)}</strong>] : null;
}

/** Mesajdaki profil fotoğrafının ya da adın üstüne gelince açılan kart (yeni tasarım) */
function memberCard(user) {
  const context = { attrs: { user } };
  const roles = user.badges().toArray();
  const now = presence(user);
  const bio = user.attribute('bio');
  const controls = UserControls.controls(user, context);
  // "Mesaj gönder" kartta düğme olarak durur, üç noktada yinelenmez
  const own = UserControls.userControls(user, context);
  const message = own.has('direct-message') ? own.get('direct-message').attrs.onclick : null;
  if (controls.has('direct-message')) controls.remove('direct-message');
  const more = controls.toArray();
  const number = (n) => (n || 0).toLocaleString('tr-TR');

  return (
    <div className="UserCard UserCard--popover MemberCard">
      <div className="MemberCard-head">
        <Link href={app.route.user(user)} className={'MemberCard-avatar' + (user.isOnline() ? ' is-online' : '')} tabindex="-1" aria-hidden="true">
          <Avatar user={user} loading="eager" />
        </Link>
        <div>
          <Link href={app.route.user(user)} className="MemberCard-name">
            {username(user)}
          </Link>
          {roles.length ? <ul className="MemberCard-roles badges">{listItems(roles)}</ul> : null}
        </div>
      </div>
      {now || bio ? (
        <div className="MemberCard-about">
          {now ? <p>{now}</p> : null}
          {bio ? <p className="MemberCard-bio">{bio}</p> : null}
        </div>
      ) : null}
      <dl>
        <div>
          <dd>{number(user.commentCount())}</dd>
          <dt>mesaj</dt>
        </div>
        <div>
          <dd>{number(user.discussionCount())}</dd>
          <dt>konu</dt>
        </div>
        {user.joinTime() ? (
          <div>
            <dd>{joined(user.joinTime())}</dd>
            <dt>katıldı</dt>
          </div>
        ) : null}
      </dl>
      <footer>
        <Link href={app.route.user(user)}>
          <i className="icon fas fa-user" aria-hidden="true"></i> Profili gör
        </Link>
        {message ? (
          <button type="button" onclick={() => {
              close();
              message();
            }}>
            <i className="icon fas fa-paper-plane" aria-hidden="true"></i> Mesaj gönder
          </button>
        ) : null}
        {more.length ? (
          <Dropdown className="MemberCard-more" buttonClassName="Button" menuClassName="Dropdown-menu--right" icon="fas fa-ellipsis-h" label="" accessibleToggleLabel="Diğer işlemler">
            {more}
          </Dropdown>
        ) : null}
      </footer>
    </div>
  );
}

/**
 * Tek kart, sayfanın dışında kendi başına çizilir: açılıp kapanırken yalnız kart değişir, mesajlar yeniden çizilmez.
 * open: { anchor, user } ya da null
 */
let root = null;
let open = null;
let timer = 0;

function close() {
  clearTimeout(timer);
  open = null;
  if (root) m.mount(root, null);
}

function hide() {
  const card = root && root.firstElementChild;
  if (!card) return close();
  card.classList.remove('in');
  timer = setTimeout(close, FADE_MS);
}

function show(anchor, user) {
  if (!anchor.isConnected) return;
  if (!root) {
    root = document.createElement('div');
    root.className = 'MemberCard-root';
    root.addEventListener('mouseenter', () => {
      clearTimeout(timer);
      if (root.firstElementChild) root.firstElementChild.classList.add('in');
    });
    root.addEventListener('mouseleave', () => later(hide, CLOSE_MS));
    document.body.appendChild(root);
  }
  if (!open || open.anchor !== anchor) {
    open = { anchor, user };
    // Sayfa değişirse (mesaj artık yoksa) kart da kalkar
    m.mount(root, { view: () => (open && open.anchor.isConnected ? memberCard(open.user) : null) });
  }
  const card = root.firstElementChild;
  if (!card) return;

  // Profil fotoğrafının (adın) altında açılır; ekranın altına sığmıyorsa üstünde
  const a = anchor.getBoundingClientRect();
  const height = card.offsetHeight;
  const up = a.bottom + 10 + height > window.innerHeight && a.top - 10 - height > 60;
  root.style.left = Math.min(a.left, document.documentElement.clientWidth - card.offsetWidth - 10) + window.scrollX + 'px';
  root.style.top = (up ? a.top - 10 - height : a.bottom + 10) + window.scrollY + 'px';
  card.getBoundingClientRect();
  card.classList.add('in');
}

function later(fn, ms) {
  clearTimeout(timer);
  timer = setTimeout(fn, ms);
}

/** Mesaj bileşeni gecikmeli yüklenir: çekirdeğin kart dinleyicisi yeni tasarımda bununla değişir */
export default function installMemberCard() {
  override('flarum/forum/components/CommentPost', 'listenForCard', function (original) {
    if (!isShowcase()) return original();
    this.$()
      .on('mouseover', HOVER, (e) => {
        const user = this.attrs.post.user();
        const anchor = e.currentTarget;
        if (user && !this.attrs.post.isHidden()) later(() => show(anchor, user), OPEN_MS);
      })
      .on('mouseout', HOVER, () => later(hide, CLOSE_MS));
  });
}
