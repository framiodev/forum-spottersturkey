import app from 'flarum/forum/app';
import { extend } from 'flarum/common/extend';
import PageStructure from 'flarum/forum/components/PageStructure';
import PostControls from 'flarum/forum/utils/PostControls';
import UserCard from 'flarum/forum/components/UserCard';
import PostUser from 'flarum/forum/components/PostUser';
import Button from 'flarum/common/components/Button';
import StoriesBar from './components/StoriesBar';
import StoryStudioModal from './components/StoryStudioModal';
import storiesState from './storiesState';

function extractFirstImageFromPost(post) {
  const html = post.contentHtml && post.contentHtml();
  if (!html) return null;
  const match = html.match(/<img[^>]+src="([^"]+)"/i);
  return match ? match[1] : null;
}

function isHomePage() {
  const path = (m.route.get() || '/').split('?')[0];
  return path === '/' || path === '';
}

function isFeedPage() {
  const routeName = app.current && app.current.get ? app.current.get('routeName') : '';
  const path = (m.route.get() || '').split('?')[0];
  return routeName === 'index' || routeName === 'following' || path === '/all' || path.startsWith('/all/');
}

function attachAvatarRing(vdom, user) {
  if (!vdom || !user || typeof user.id !== 'function') return;
  const info = storiesState.getUserStoryInfo(user.id());
  if (!info) return;

  const ringClass = info.hasUnviewed ? 'FramioStoryAvatarRing is-unread' : 'FramioStoryAvatarRing is-viewed';

  const walk = (node) => {
    if (!node || typeof node !== 'object') return false;
    const cls = node.attrs && node.attrs.className ? String(node.attrs.className) : '';
    if (cls.includes('Avatar') && !cls.includes('FramioStoryAvatarRing')) {
      node.attrs.className = cls + ' ' + ringClass;
      node.attrs.title = 'Hikayeyi Görüntüle';
      const origClick = node.attrs.onclick;
      node.attrs.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!storiesState.openForUser(user.id()) && typeof origClick === 'function') {
          origClick(e);
        }
      };
      return true;
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        if (walk(child)) return true;
      }
    }
    return false;
  };
  walk(vdom);
}

app.initializers.add('framio-stories', () => {
  // Uygulama açılışında aktif hikayeleri yükle (avatar halkaları ve şerit için)
  setTimeout(() => storiesState.load(), 150);

  // 1. Ana Sayfada "Son Gönderilen Mesajlar" (priority 20) ile kategori etiketleri (priority 10) arasında hikaye varsa göster
  //    Akış (/all) sayfasında da en üstte göster
  extend(PageStructure.prototype, 'mainItems', function (items) {
    if (isHomePage()) {
      items.add(
        'framioStoriesHomeBar',
        <div className="container">
          <StoriesBar hideIfEmpty={true} />
        </div>,
        15
      );
    } else if (isFeedPage()) {
      items.add(
        'framioStoriesFeedBar',
        <div className="container">
          <StoriesBar hideIfEmpty={false} />
        </div>,
        15
      );
    }
  });

  // 2. Profil kartındaki (UserCard) avatar etrafında Instagram tarzı hikaye halkası
  extend(UserCard.prototype, 'view', function (vdom) {
    const user = this.attrs && this.attrs.user;
    attachAvatarRing(vdom, user);
  });

  // 3. Gönderi yazarının (PostUser) avatarı etrafında Instagram tarzı hikaye halkası
  extend(PostUser.prototype, 'view', function (vdom) {
    const post = this.attrs && this.attrs.post;
    const user = post && typeof post.user === 'function' ? post.user() : null;
    attachAvatarRing(vdom, user);
  });

  // 4. Görsel içeren gönderilerin menüsüne "Hikayede Paylaş" butonu ekle
  extend(PostControls, 'moderationControls', function (items, post) {
    if (!app.session.user) return;
    const imgUrl = extractFirstImageFromPost(post);
    if (!imgUrl) return;

    const discussion = post.discussion && post.discussion();
    items.add(
      'share-as-story',
      Button.component(
        {
          icon: 'fas fa-circle-play',
          onclick: () => {
            if (window.FramioSocialStoryModal) {
              app.modal.show(window.FramioSocialStoryModal, {
                post: post,
                images: [imgUrl],
                canGoBack: false,
                forumStoryMode: true,
                onForumStoryPublished: () => storiesState.load(true),
              });
              return;
            }
            app.modal.show(StoryStudioModal, {
              initialPost: {
                postId: post.id(),
                discussionId: discussion ? discussion.id() : null,
                discussionTitle: discussion ? discussion.title() : '',
                imageUrl: imgUrl,
              },
              onPublished: () => storiesState.load(true),
            });
          },
        },
        app.translator.trans('framio-stories.forum.share_as_story')
      )
    );
  });
});
