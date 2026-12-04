import { extend } from 'flarum/common/extend';
import app from 'flarum/forum/app';
import Button from 'flarum/common/components/Button';
import Post from 'flarum/forum/components/Post';
import CommentPost from 'flarum/forum/components/CommentPost';
import DiscussionPage from 'flarum/forum/components/DiscussionPage';
import PostControls from 'flarum/forum/utils/PostControls';
import MovePostsModal from './components/MovePostsModal';

export default function extendModeratorFeatures() {
  const selectedPosts = new Set<string>();

  const tr = (key: string, fallback: string, params?: Record<string, unknown>) => {
    const translations = (app.translator as any)?.translations;
    if (translations && key in translations) {
      return app.translator.trans(key, params);
    }
    return fallback;
  };

  extend(CommentPost.prototype, 'oninit', function () {
    this.subtree.check(() => selectedPosts.has(this.attrs.post.id() as string));
    this.subtree.check(() => selectedPosts.size > 0);
  });

extend(Post.prototype, 'classes', function (classes: string[]) {
  if (this.attrs.post.contentType() === 'comment' && selectedPosts.has(this.attrs.post.id())) {
    classes.push('Post--moving');
  }
});

extend(CommentPost.prototype, 'headerItems', function (items) {
  const postId = this.attrs.post.id();

  if (postId && selectedPosts.size > 0) {
    const isSelected = selectedPosts.has(postId);

    items.add(
      'moving',
      <Button
        className="Button Button--link PostMoving"
        onclick={() => {
          if (isSelected) {
            selectedPosts.delete(postId);
          } else {
            selectedPosts.add(postId);
          }
          m.redraw();
        }}
        icon={isSelected ? 'fas fa-check-square' : 'far fa-square'}
      >
        {isSelected
          ? tr('fof-move-posts.forum.post.selected_move_copy', 'Seçildi')
          : tr('fof-move-posts.forum.post.select_move_copy', 'Taşı / Kopyala için seç')}
      </Button>
    );
  }
});

  extend(DiscussionPage.prototype, 'oncreate', () => {
    selectedPosts.clear();
  });

  const openMoveModal = (discussion: any) => {
    if (!discussion || selectedPosts.size === 0) return;

    app.modal.show(MovePostsModal, {
      postIds: Array.from(selectedPosts),
      discussion,
      onRemovePost: (postId: string) => {
        selectedPosts.delete(postId);
        m.redraw();
      },
      onMoved: () => {
        selectedPosts.clear();
        m.redraw();
      },
    });
  };

  extend(DiscussionPage.prototype, 'sidebarItems', function (items) {
    if (selectedPosts.size > 0) {
      items.add(
        'movePosts',
        <Button
          icon="fas fa-exchange-alt"
          className="Button Button--primary MovePosts-Button"
          onclick={() => openMoveModal(this.discussion)}
        >
          {tr('fof-move-posts.forum.discussion.move_or_copy', 'Gönderi Taşı / Kopyala')}
          <span className="Bubble MovePosts-Button-count">{selectedPosts.size}</span>
        </Button>
      );

      items.add(
        'clearMovePosts',
        <Button
          icon="fas fa-times"
          className="Button MovePosts-ClearButton"
          onclick={() => {
            selectedPosts.clear();
            m.redraw();
          }}
        >
          {tr('fof-move-posts.forum.discussion.clear_selection', 'Seçimi Temizle')}
        </Button>
      );
    }
  });

  extend(DiscussionPage.prototype, 'view', function (vdom: any) {
    if (selectedPosts.size === 0 || !this.discussion) return;

    const bar = (
      <div className="MovePosts-FloatingBar">
        <div className="MovePosts-FloatingBar-inner">
          <div className="MovePosts-FloatingBar-info">
            <span className="MovePosts-FloatingBar-count">{selectedPosts.size}</span>
            <span className="MovePosts-FloatingBar-label">
              {selectedPosts.size === 1 ? 'Gönderi Seçildi' : 'Gönderi Seçildi'}
            </span>
          </div>
          <div className="MovePosts-FloatingBar-actions">
            <Button
              className="Button"
              icon="fas fa-times"
              onclick={() => {
                selectedPosts.clear();
                m.redraw();
              }}
            >
              {tr('fof-move-posts.forum.discussion.clear_selection', 'Seçimi Temizle')}
            </Button>
            <Button
              className="Button Button--primary"
              icon="fas fa-exchange-alt"
              onclick={() => openMoveModal(this.discussion)}
            >
              {tr('fof-move-posts.forum.discussion.move_or_copy', 'Gönderi Taşı / Kopyala')}
            </Button>
          </div>
        </div>
      </div>
    );

    if (vdom && Array.isArray(vdom.children)) {
      vdom.children.push(bar);
    }
  });

extend(PostControls, 'moderationControls', function (items, post) {
  if (post.contentType() !== 'comment') return;

  const postId = post.id();
  if (!postId) return;

  const operation = selectedPosts.has(postId) ? 'unmove' : 'move';

  items.add(
    'movePost',
    <Button
      icon="fas fa-arrow-right"
      onclick={() => {
        if (operation === 'move') {
          selectedPosts.add(postId);
        } else {
          selectedPosts.delete(postId);
        }

        m.redraw();
      }}
    >
      {operation === 'move'
        ? tr('fof-move-posts.forum.post.select_move_copy', 'Taşı / Kopyala için seç')
        : tr('fof-move-posts.forum.post.unselect_move_copy', 'Seçimi kaldır')}
    </Button>
  );
});
}
