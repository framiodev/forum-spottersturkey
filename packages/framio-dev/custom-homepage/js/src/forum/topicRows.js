import app from 'flarum/forum/app';
import { extend, override } from 'flarum/common/extend';
import DiscussionListItem from 'flarum/forum/components/DiscussionListItem';
import Avatar from 'flarum/common/components/Avatar';
import Link from 'flarum/common/components/Link';
import humanTime from 'flarum/common/utils/humanTime';
import latestPhotos from './utils/latestPhotos';
import { isShowcase } from './utils/newDesign';

/**
 * Konu listelerinin satırı (yeni tasarım): konunun son fotoğrafı, başlık ve kategori, son yazan, yanıt sayısı.
 * Rozetler, üç nokta menüsü, arama alıntısı ve "yazıyor" bilgisi çekirdekteki yerinde kalır.
 */
export default function installTopicRows() {
  const photoOf = (d) => latestPhotos('discussions', [d.id()])(d.id()).photos[0];

  extend(DiscussionListItem.prototype, 'oninit', function () {
    // Satır yalnız verisi değişince yeniden çizilir; sonradan gelen fotoğraf da sayılsın
    this.subtree.check(() => (isShowcase() ? (photoOf(this.attrs.discussion) || {}).src : null));
  });

  extend(DiscussionListItem.prototype, 'elementAttrs', (attrs) => {
    if (isShowcase()) attrs.className += ' is-topicRow';
  });

  extend(DiscussionListItem.prototype, 'authorItems', function (items) {
    if (!isShowcase()) return;
    const d = this.attrs.discussion;
    const photo = photoOf(d);
    items.setContent(
      'avatar',
      <Link className="TopicRow-photo" href={app.route.discussion(d)} tabindex="-1" aria-hidden="true">
        {photo ? <img src={photo.src} alt="" loading="lazy" style={photo.ratio ? { aspectRatio: String(photo.ratio) } : {}} /> : <i className="far fa-comment" aria-hidden="true"></i>}
      </Link>
    );
  });

  extend(DiscussionListItem.prototype, 'infoItems', function (items) {
    if (!isShowcase()) return;
    ['terminalPost', 'discussion-views'].forEach((name) => items.has(name) && items.remove(name));
  });

  extend(DiscussionListItem.prototype, 'contentItems', function (items) {
    if (!isShowcase()) return;
    const d = this.attrs.discussion;
    const first = this.showFirstPost();
    const user = first ? d.user() : d.lastPostedUser() || d.user();
    const at = first ? d.createdAt() : d.lastPostedAt() || d.createdAt();
    items.add(
      'last',
      <Link className="TopicRow-last" href={first ? app.route.discussion(d) : app.route.discussion(d, d.lastPostNumber())} title={first ? 'Konuyu açan' : 'Son yazan'}>
        <Avatar user={user || null} />
        <span>{user ? user.displayName() : 'Silinmiş üye'}<small>{at ? humanTime(at) : ''}</small></span>
      </Link>,
      75
    );
  });

  override(DiscussionListItem.prototype, 'replyCountItem', function (original) {
    if (!isShowcase()) return original();
    const d = this.attrs.discussion;
    const fresh = !this.showRepliesCount() && app.session.user && d.isUnread() ? d.unreadCount() : 0;
    const views = typeof d.views === 'function' ? d.views() : null;
    return (
      <button type="button" className={'TopicRow-count' + (fresh ? ' is-new' : '')} disabled={!fresh} title={(fresh ? 'Okundu say. ' : '') + (views ? `${views.toLocaleString('tr-TR')} görüntülenme` : '')} onclick={this.markAsRead.bind(this)}>
        <b>{(fresh || d.replyCount() || 0).toLocaleString('tr-TR')}</b>{fresh ? 'yeni' : 'yanıt'}
      </button>
    );
  });
}
