import { extend } from 'flarum/common/extend';
import app from 'flarum/forum/app';
import Button from 'flarum/common/components/Button';
import Post from 'flarum/forum/components/Post';
import CommentPost from 'flarum/forum/components/CommentPost';
import DiscussionPage from 'flarum/forum/components/DiscussionPage';
import PostControls from 'flarum/forum/utils/PostControls';
import MovePostsModal from './components/MovePostsModal';
import type PostModel from 'flarum/common/models/Post';
import { isModern } from '../../modern/util';

export default function extendModeratorFeatures() {
  const selectedPosts = new Set<string>();
  let isDeleting = false;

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
        aria-pressed={String(isSelected)}
        title={isSelected ? 'Seçimi kaldır' : 'Mesajı seç'}
      >
        {isSelected
          ? tr('fof-move-posts.forum.post.selected_move_copy', 'Seçildi')
          : tr('fof-move-posts.forum.post.select_post', 'Gönderi Seç')}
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

  const canBulkDelete = () => {
    for (const id of selectedPosts) {
      const post = app.store.getById<PostModel>('posts', id);
      if (post && !post.isHidden() && post.canHide()) {
        return true;
      }
    }
    return false;
  };

  const bulkDeleteSelected = async () => {
    const deletable: PostModel[] = [];
    for (const id of selectedPosts) {
      const post = app.store.getById<PostModel>('posts', id);
      if (post && !post.isHidden() && post.canHide()) {
        deletable.push(post);
      }
    }

    if (deletable.length === 0) return;

    if (!confirm(`${deletable.length} gönderiyi silmek istediğinize emin misiniz?`)) {
      return;
    }

    isDeleting = true;
    m.redraw();

    let deletedCount = 0;
    for (const post of deletable) {
      try {
        await post.save({ isHidden: true });
        selectedPosts.delete(post.id() as string);
        deletedCount++;
      } catch {
        // continue with remaining posts
      }
    }

    isDeleting = false;
    m.redraw();

    if (deletedCount > 0) {
      app.alerts.show({ type: 'success' }, `${deletedCount} gönderi silindi.`);
    }
  };

  extend(DiscussionPage.prototype, 'sidebarItems', function (items) {
    // Yeni tasarımda işlemler yalnız alttaki çubukta
    if (selectedPosts.size > 0 && !isModern()) {
      items.add(
        'movePosts',
        <Button
          icon="fas fa-exchange-alt"
          className="Button Button--primary MovePosts-Button"
          disabled={isDeleting}
          onclick={() => openMoveModal(this.discussion)}
        >
          {tr('fof-move-posts.forum.discussion.move_or_copy', 'Taşı / Kopyala')}
          <span className="Bubble MovePosts-Button-count">{selectedPosts.size}</span>
        </Button>
      );

      if (canBulkDelete()) {
        items.add(
          'bulkDeletePosts',
          <Button
            icon="fas fa-trash-alt"
            className="Button Button--danger MovePosts-DeleteButton"
            loading={isDeleting}
            onclick={() => bulkDeleteSelected()}
          >
            {tr('fof-move-posts.forum.discussion.bulk_delete', 'Seçilenleri Sil')}
          </Button>
        );
      }

      items.add(
        'clearMovePosts',
        <Button
          icon="fas fa-times"
          className="Button MovePosts-ClearButton"
          disabled={isDeleting}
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

    const modernBar = () => (
      <div className="Md-bar" role="region" aria-label="Seçilen mesajlar">
        <div>
          <b>{selectedPosts.size} mesaj seçildi</b>
          <button type="button" disabled={isDeleting} onclick={() => selectedPosts.clear()}>Vazgeç</button>
          <span></span>
          {canBulkDelete() ? <button type="button" className="is-box" disabled={isDeleting} onclick={() => bulkDeleteSelected()}>{isDeleting ? 'Siliniyor' : 'Seçilenleri sil'}</button> : null}
          <button type="button" className="is-main" disabled={isDeleting} onclick={() => openMoveModal(this.discussion)}>Taşı ya da kopyala</button>
        </div>
      </div>
    );

    const bar = isModern() ? modernBar() : (
      <div className="MovePosts-FloatingBar">
        <div className="MovePosts-FloatingBar-inner">
          <div className="MovePosts-FloatingBar-info">
            <span className="MovePosts-FloatingBar-count">{selectedPosts.size}</span>
            <span className="MovePosts-FloatingBar-label">Gönderi Seçildi</span>
          </div>
          <div className="MovePosts-FloatingBar-actions">
            <Button
              className="Button"
              icon="fas fa-times"
              disabled={isDeleting}
              onclick={() => {
                selectedPosts.clear();
                m.redraw();
              }}
            >
              {tr('fof-move-posts.forum.discussion.clear_selection', 'Temizle')}
            </Button>
            {canBulkDelete() ? (
              <Button
                className="Button Button--danger MovePosts-DeleteButton"
                icon="fas fa-trash-alt"
                loading={isDeleting}
                onclick={() => bulkDeleteSelected()}
              >
                {tr('fof-move-posts.forum.discussion.bulk_delete', 'Sil')}
              </Button>
            ) : null}
            <Button
              className="Button Button--primary"
              icon="fas fa-exchange-alt"
              disabled={isDeleting}
              onclick={() => openMoveModal(this.discussion)}
            >
              {tr('fof-move-posts.forum.discussion.move_or_copy', 'Taşı / Kopyala')}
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
      icon={operation === 'move' ? 'far fa-check-square' : 'fas fa-check-square'}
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
        ? tr('fof-move-posts.forum.post.select_post', 'Gönderi Seç')
        : tr('fof-move-posts.forum.post.unselect_move_copy', 'Seçimi Kaldır')}
    </Button>
  );
});
}
