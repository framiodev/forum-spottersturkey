import app from 'flarum/forum/app';
import { extend, override } from 'flarum/common/extend';
import DiscussionPage from 'flarum/forum/components/DiscussionPage';
import HomeWelcome from './components/HomeWelcome';
import TopicTimeline from './components/TopicTimeline';
import { isShowcase, isSidePost } from './utils/newDesign';

/**
 * Gönderiler küçük parçalar halinde, ekrana gelmeden çok önce (AHEAD) ve kaydırma durunca yüklenir: 20'sini birden eklemek
 * kaydırmayı yarım saniye durduruyordu. Hiç durmadan kaydırılırsa son anda (NEAR) beklemeden yüklenir.
 */
const PAGE = 6;
const AHEAD = 3000;
const NEAR = 1100;
const IDLE_MS = 140;

function loadPostsIfNeeded(original, top = window.scrollY) {
  if (!isSidePost()) return original(top);
  const { stream } = this;
  const load = (far) => {
    if (!this.element || !this.element.isConnected || stream.paused || stream.pagesLoading) return;
    const edge = (index) => this.element.querySelector('.PostStream-item[data-index="' + index + '"]');
    const first = stream.visibleStart > 0 && edge(stream.visibleStart);
    const last = stream.visibleEnd < stream.count() && edge(stream.visibleEnd - 1);
    if (last && last.getBoundingClientRect().bottom < window.innerHeight + far) stream.loadNext();
    else if (first && first.getBoundingClientRect().top > -far) stream.loadPrevious();
  };
  clearTimeout(this.idleLoad);
  this.idleLoad = setTimeout(() => load(AHEAD), IDLE_MS);
  load(NEAR);
}

/**
 * Tartışma sayfası (yeni tasarım): başlık alanı konunun kendi fotoğraflarıyla açılır, sağda işlemler ve zaman çizgisi.
 */
export default function installTopic() {
  override('flarum/forum/components/PostStream', 'loadPostsIfNeeded', loadPostsIfNeeded);
  override(DiscussionPage.prototype, 'hero', function (original) {
    const card = original();
    const discussion = this.discussion;
    if (!isShowcase() || !discussion) return card;

    const tags = (discussion.tags && discussion.tags()) || [];
    const tag = tags.filter(Boolean).find((t) => !t.isChild()) || tags.filter(Boolean)[0];
    return <HomeWelcome key={'topic-' + discussion.id()} page={{ className: 'is-topic', slug: '@topic/' + discussion.id(), fallback: tag ? tag.slug() : '', card }} />;
  });

}

/**
 * Tartışmanın sağ sütunu. Dosya düzeyinde kaydolur (başlatıcı içinden eklenen başlatıcı çalışmaz) ve en son sıradadır:
 * diğer eklentilerin düğmeleri de listede olur.
 */
export function registerTopicSidebar() {
  app.initializers.add('framio-topic-sidebar', () => {
    extend(DiscussionPage.prototype, 'sidebarItems', function (items) {
      if (!isShowcase() || !this.discussion) return;
      if (isSidePost() && this.stream) this.stream.constructor.loadCount = PAGE;
      if (items.has('scrubber')) items.setContent('scrubber', <TopicTimeline stream={this.stream} discussion={this.discussion} />);
      if (items.has('discussion-voice-room')) items.setContent('discussion-voice-room', voiceRoom(items.get('discussion-voice-room'), this.discussion));
    });
  }, -1000);
}

/** Sesli odadaki kişi sayısı, kategori başına: { count, at } */
const rooms = {};

/** Sesli oda düğmesi ne olduğunu söyler; kategoriye bağlı oda varsa içindeki kişi sayısı da yazar */
function voiceRoom(button, discussion) {
  const tag = ((discussion.tags && discussion.tags()) || []).filter(Boolean).find((t) => !t.parent || !t.parent());
  const attrs = button.attrs || {};
  const joined = /\bactive\b/.test(attrs.className || '');
  const known = tag && rooms[tag.id()];
  if (tag && (!known || Date.now() - known.at > 60000)) {
    rooms[tag.id()] = { count: known ? known.count : null, at: Date.now() };
    app
      .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/voice-rooms', params: { tag_slug: tag.slug() }, errorHandler: () => {} })
      .then((res) => {
        const room = (res.data || []).find((r) => r.attributes && String(r.attributes.tagId) === String(tag.id()));
        rooms[tag.id()].count = room ? (room.attributes.users || []).length : null;
        m.redraw();
      })
      .catch(() => {});
  }
  const count = known ? known.count : null;
  return (
    <button type="button" className={'TopicVoice' + (joined ? ' is-joined' : '')} title={tag ? tag.name() : ''} onclick={attrs.onclick}>
      <i className={'icon fas ' + (joined ? 'fa-volume-up' : 'fa-headset')} aria-hidden="true"></i>
      <span>{joined ? 'Sesli odadasınız' : 'Sesli oda'}</span>
      {count === null ? null : <small>{count ? count + ' kişi' : 'Boş'}</small>}
    </button>
  );
}
