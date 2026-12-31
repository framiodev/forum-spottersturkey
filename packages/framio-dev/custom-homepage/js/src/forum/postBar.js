import app from 'flarum/forum/app';
import { override } from 'flarum/common/extend';
import Link from 'flarum/common/components/Link';
import listItems from 'flarum/common/helpers/listItems';
import humanTime from 'flarum/common/utils/humanTime';
import ReactButton, { canReact, reactionImage, reactionsOf } from './components/ReactButton';
import PeopleModal from './components/PeopleModal';
import { isShowcase } from './utils/newDesign';

const POST = 'flarum/forum/components/CommentPost';

const icon = (name) => <i className={'icon ' + name} aria-hidden="true"></i>;

/** Beğenenler ve ifade bırakanlar, düğmelerin üstünde tek satır: "Sen, dorukkirbay ve 2 kişi" */
function reactedLine(post) {
  const r = reactionsOf(post);
  if (!r || !r.total) return null;
  const names = [];
  if (r.mine) names.push(<strong>Siz</strong>);
  r.names.slice(0, r.mine ? 1 : 2).forEach((p) => names.push(<Link href={app.route('user', { username: p.slug })}>{p.name}</Link>));
  const rest = r.total - names.length;
  const open = () => app.modal.show(PeopleModal, { post, heading: 'Beğenenler' });
  if (rest > 0) names.push(<button type="button" onclick={open}>{rest} kişi</button>);
  const line = [];
  names.forEach((n, i) => line.push(i ? (i === names.length - 1 ? ' ve ' : ', ') : '', n));

  return (
    <div className="PostBar-reacted">
      <button type="button" className="PostBar-faces" aria-label="Beğenenleri göster" onclick={open}>
        {r.counts.slice(0, 3).map(([id]) => reactionImage(id))}
      </button>
      <span>{line}</span>
    </div>
  );
}

/** Mesajı görenler: üç profil fotoğrafı ve sayı; tıklayınca liste */
function viewers(post) {
  const discussion = post.discussion();
  const all = (discussion && discussion.clarkwinkelmannWhoReaders && discussion.clarkwinkelmannWhoReaders()) || [];
  const readers = all
    .filter((r) => r && r.user() && (r.last_read_post_number() || 0) >= post.number())
    .sort((a, b) => new Date(b.last_read_at() || 0) - new Date(a.last_read_at() || 0));
  const views = post.attribute('framioViews');
  const count = typeof views === 'number' ? Math.max(views, readers.length) : readers.length;
  if (!count) return null;

  const ids = discussion.data.relationships && discussion.data.relationships.posts ? discussion.postIds() : [];
  const following = ids[ids.indexOf(post.id()) + 1];
  const next = following && app.store.getById('posts', following);
  const people = readers.map((r) => {
    const user = r.user();
    const stopped = next ? (r.last_read_post_number() || 0) < next.number() : false;
    return {
      name: user.displayName(),
      href: app.route.user(user),
      avatar: user.avatarUrl(),
      text: !following ? 'Konunun sonuna kadar okudu' : !next ? '' : stopped ? 'Bu mesajda kaldı' : 'Sonrasını da okudu',
      side: r.last_read_at() ? humanTime(r.last_read_at()) : '',
    };
  });
  const note = readers.length + ' üye' + (count > readers.length ? ', ' + count + ' görüntülenme' : '');

  return (
    <button
      type="button"
      className="PostBar-viewers"
      title={'Görüntüleyenler: ' + note}
      onclick={people.length ? () => app.modal.show(PeopleModal, { heading: 'Görüntüleyenler', note, people }) : null}
      disabled={!people.length}
    >
      {people.length ? (
        <span className="PostBar-avatars">
          {people.slice(0, 3).map((p) => (p.avatar ? <img className="Avatar" src={p.avatar} alt="" loading="lazy" /> : <span className="Avatar">{p.name.charAt(0).toLocaleUpperCase('tr-TR')}</span>))}
        </span>
      ) : (
        icon('far fa-eye')
      )}
      {count.toLocaleString('tr-TR')}
    </button>
  );
}

/** Üç nokta menüsünün grupları. Listede olmayan işlem geldiği bölümde kalır: üyenin işlemi ilk grupta, yöneticininki sonda. */
const SAVE = ['framio-unread', 'bookmark', 'bookmarkCollection', 'framio-social-hub', 'share-as-story', 'crosspost-post'];
const EDIT = ['edit', 'framio-media-customize', 'framio-media-edit-watermark', 'clarkwinkelmann-author-change', 'addPoll'];

function menu(controls) {
  const groups = { save: [], edit: [], manage: [], danger: [] };
  // Çekirdek bölümleri ayraçla ayırır: kullanıcı, yönetim, silme
  let section = controls.some((c) => c.itemName === 'userSeparator') ? 'save' : controls.some((c) => c.itemName === 'moderationSeparator') ? 'manage' : 'danger';
  controls.forEach((c) => {
    const name = c.itemName || '';
    if (name === 'userSeparator') section = controls.some((x) => x.itemName === 'moderationSeparator') ? 'manage' : 'danger';
    else if (name === 'moderationSeparator') section = 'danger';
    else if (name === 'destructiveSeparator') return;
    else groups[SAVE.includes(name) ? 'save' : EDIT.includes(name) ? 'edit' : section].push(c);
  });
  const by = (order) => (a, b) => (order.indexOf(a.itemName) + 1 || 99) - (order.indexOf(b.itemName) + 1 || 99);
  groups.save.sort(by(SAVE));
  groups.edit.sort(by(EDIT));
  groups.danger.forEach((c) => {
    if (c.itemName === 'hide') c.children = 'Mesajı sil';
  });
  const column = (title, items) => (items.length ? <section><h6>{title}</h6><ul>{listItems(items)}</ul></section> : null);

  return (
    <div className="PostMenu">
      <div className="PostMenu-groups">
        {column('Kaydet ve paylaş', groups.save)}
        {column('Mesaj', groups.edit)}
        {column('Yönetim', groups.manage)}
      </div>
      {groups.danger.length ? <ul className="PostMenu-danger">{listItems(groups.danger)}</ul> : null}
    </div>
  );
}

/** Gönderi altı (yeni tasarım): Beğen, Yorum, Yanıtla, Gönder; sağda görenler ve üç nokta */
export default function registerPostBar() {
  // En son sırada: düğmeleri ekleyen bütün eklentilerden sonra
  app.initializers.add(
    'framio-post-bar',
    () => {
      override(POST, 'footerItems', function (original) {
        const items = original();
        if (!isShowcase() || this.attrs.post.isHidden()) return items;
        this.showsViewers = items.has('who-read');
        // Okunmadı işareti çubuğa taşınır
        this.unreadButton = items.has('who-read-unread') ? items.get('who-read-unread') : null;
        ['who-read', 'who-read-unread'].forEach((k) => items.has(k) && items.remove(k));
        if (reactionsOf(this.attrs.post)) ['liked', 'reactionCounts'].forEach((k) => items.has(k) && items.remove(k));
        return items;
      });

      override(POST, 'actionItems', function (original) {
        const items = original();
        const { post } = this.attrs;
        if (!isShowcase() || post.isHidden()) return items;

        if (reactionsOf(post)) {
          ['like', 'react'].forEach((k) => items.has(k) && items.remove(k));
          const line = reactedLine(post);
          if (line) items.add('framio-reacted', line, 200);
          if (canReact(post) || !app.session.user) items.add('framio-react', <ReactButton post={post} />, 100);
        }
        const restyle = (key, name, label, priority, count) => {
          if (!items.has(key)) return;
          const { onclick } = items.get(key).attrs;
          items.setContent(key, <button type="button" className="PostBar-button" onclick={onclick}>{icon(name)}<span>{label}</span>{count ? <small>{count}</small> : null}</button>);
          items.setPriority(key, priority);
        };
        restyle('post-comments', 'far fa-comment', 'Yorum', 90, post.attribute('postCommentCount'));
        restyle('reply', 'fas fa-reply', 'Yanıtla', 80);
        restyle('shareAsMessage', 'far fa-paper-plane', 'Gönder', 70);

        const seen = this.showsViewers && viewers(post);
        if (seen) items.add('framio-viewers', seen, -50);
        return items;
      });

      override(POST, 'controls', function (original) {
        const controls = original();
        if (!isShowcase() || !controls.length) return controls;
        // Son mesajda "Okunmadı olarak işaretle" çubukta değil, menüde durur
        if (this.unreadButton) controls.unshift(Object.assign(this.unreadButton, { itemName: 'framio-unread' }));
        return [menu(controls)];
      });
    },
    -1000
  );
}
