import app from 'flarum/forum/app';
import { extend } from 'flarum/common/extend';
import IndexPage from 'flarum/forum/components/IndexPage';
import PostControls from 'flarum/forum/utils/PostControls';
import Button from 'flarum/common/components/Button';
import StoriesBar from './components/StoriesBar';
import StoryStudioModal from './components/StoryStudioModal';

function extractFirstImageFromPost(post) {
  const html = post.contentHtml && post.contentHtml();
  if (!html) return null;
  const match = html.match(/<img[^>]+src="([^"]+)"/i);
  return match ? match[1] : null;
}

app.initializers.add('framio-stories', () => {
  // 1. Ana sayfa tartışma listesinin üstüne Hikaye Şeridini ekle
  extend(IndexPage.prototype, 'view', function (vdom) {
    if (!vdom || !vdom.children) return;
    // IndexPage container içindeki IndexPage-results alanının hemen üstüne yerleştir
    const injectBar = (node) => {
      if (!node || typeof node !== 'object') return false;
      const cls = node.attrs && node.attrs.className ? String(node.attrs.className) : '';
      if (cls.includes('IndexPage-results')) {
        if (!Array.isArray(node.children)) node.children = [node.children];
        node.children.unshift(m(StoriesBar));
        return true;
      }
      if (Array.isArray(node.children)) {
        for (const child of node.children) {
          if (injectBar(child)) return true;
        }
      }
      return false;
    };
    injectBar(vdom);
  });

  // 2. Görsel içeren gönderilerin menüsüne "Hikayede Paylaş" butonu ekle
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
            });
          },
        },
        app.translator.trans('framio-stories.forum.share_as_story')
      )
    );
  });
});
