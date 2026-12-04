import app from 'flarum/forum/app';
import Component, { ComponentAttrs } from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import type Mithril from 'mithril';
import { BlogApi, BlogComment, formatTurkishDate } from '../api';

interface CommentsSectionAttrs extends ComponentAttrs {
  articleId: number;
  allowComments: boolean;
}

export default class CommentsSection extends Component<CommentsSectionAttrs> {
  comments: BlogComment[] = [];
  loading = true;
  newComment = '';
  replyToId: number | null = null;
  replyContent = '';
  submitting = false;

  oninit(vnode: Mithril.Vnode<CommentsSectionAttrs, this>) {
    super.oninit(vnode);
    this.loadComments(vnode.attrs.articleId);
  }

  loadComments(articleId: number) {
    this.loading = true;
    BlogApi.listComments(articleId)
      .then((res) => {
        this.comments = res.data || [];
      })
      .finally(() => {
        this.loading = false;
        m.redraw();
      });
  }

  submitComment(parentId: number | null = null) {
    const text = (parentId ? this.replyContent : this.newComment).trim();
    if (!text || this.submitting) return;

    this.submitting = true;
    BlogApi.createComment(this.attrs.articleId, text, parentId)
      .then((res) => {
        if (res.data) {
          this.comments.push(res.data);
        }
        if (parentId) {
          this.replyContent = '';
          this.replyToId = null;
        } else {
          this.newComment = '';
        }
      })
      .finally(() => {
        this.submitting = false;
        m.redraw();
      });
  }

  deleteComment(id: number) {
    if (!confirm('Bu yorumu silmek istediğinize emin misiniz?')) return;
    BlogApi.deleteComment(id).then(() => {
      this.comments = this.comments.filter((c) => c.id !== id && c.parentId !== id);
      m.redraw();
    });
  }

  approveComment(id: number) {
    BlogApi.updateComment(id, { status: 'published' }).then((res) => {
      this.comments = this.comments.map((c) => (c.id === id ? res.data : c));
      m.redraw();
    });
  }

  view() {
    const canComment = !!app.session.user && !!app.forum.attribute('canCommentBlog');
    const canModerate = !!app.forum.attribute('canModerateBlogComments');
    const currentUserId = app.session.user ? Number(app.session.user.id()) : 0;

    const roots = this.comments.filter((c) => !c.parentId);
    const repliesMap: Record<number, BlogComment[]> = {};
    this.comments
      .filter((c) => c.parentId)
      .forEach((c) => {
        const pid = c.parentId!;
        repliesMap[pid] = repliesMap[pid] || [];
        repliesMap[pid].push(c);
      });

    return (
      <section className="FramioBlog-comments">
        <h3 className="FramioBlog-sectionHeading">
          <i className="fas fa-comments" /> Yorumlar ({this.comments.length})
        </h3>

        {!this.attrs.allowComments ? (
          <div className="FramioBlog-emptyNote">Bu makale için yorumlar kapatılmıştır.</div>
        ) : canComment ? (
          <div className="FramioBlog-commentForm">
            <textarea
              className="FormControl"
              rows={3}
              placeholder="Görüşünüzü paylaşın..."
              value={this.newComment}
              oninput={(e: InputEvent) => {
                this.newComment = (e.target as HTMLTextAreaElement).value;
              }}
            />
            <div className="FramioBlog-commentFormActions">
              <Button
                className="Button Button--primary"
                loading={this.submitting}
                disabled={!this.newComment.trim()}
                onclick={() => this.submitComment(null)}
              >
                Yorum Gönder
              </Button>
            </div>
          </div>
        ) : (
          <div className="FramioBlog-emptyNote">Yorum yapabilmek için giriş yapmanız gerekir.</div>
        )}

        {this.loading ? (
          <div className="FramioBlog-loading">Yorumlar yükleniyor...</div>
        ) : roots.length === 0 ? (
          <div className="FramioBlog-emptyNote">Henüz yorum yapılmamış. İlk yorumu siz yazın!</div>
        ) : (
          <div className="FramioBlog-commentList">
            {roots.map((c) => this.renderComment(c, repliesMap[c.id] || [], canComment, canModerate, currentUserId))}
          </div>
        )}
      </section>
    );
  }

  renderComment(
    c: BlogComment,
    replies: BlogComment[],
    canComment: boolean,
    canModerate: boolean,
    currentUserId: number
  ) {
    const canDelete = canModerate || (currentUserId > 0 && c.userId === currentUserId);

    return (
      <div className={`FramioBlog-commentItem ${c.status === 'pending' ? 'is-pending' : ''}`} key={c.id}>
        <div className="FramioBlog-commentHeader">
          <div className="FramioBlog-commentAuthor">
            {c.user?.avatarUrl ? (
              <img src={c.user.avatarUrl} alt={c.user.displayName} className="FramioBlog-avatarSm" />
            ) : (
              <span className="FramioBlog-avatarFallback">{(c.user?.displayName || 'Ü')[0].toUpperCase()}</span>
            )}
            <strong>{c.user?.displayName || 'Üye'}</strong>
            <span className="FramioBlog-commentDate">{formatTurkishDate(c.createdAt)}</span>
            {c.status === 'pending' && <span className="FramioBlog-badge FramioBlog-badge--warn">Onay Bekliyor</span>}
          </div>
          <div className="FramioBlog-commentTools">
            {this.attrs.allowComments && canComment && !c.parentId && (
              <button
                type="button"
                className="Button Button--link"
                onclick={() => {
                  this.replyToId = this.replyToId === c.id ? null : c.id;
                  this.replyContent = '';
                }}
              >
                Yanıtla
              </button>
            )}
            {canModerate && c.status === 'pending' && (
              <button type="button" className="Button Button--link" onclick={() => this.approveComment(c.id)}>
                Onayla
              </button>
            )}
            {canDelete && (
              <button type="button" className="Button Button--link FramioBlog-dangerLink" onclick={() => this.deleteComment(c.id)}>
                Sil
              </button>
            )}
          </div>
        </div>
        <div className="FramioBlog-commentBody">{c.content}</div>

        {this.replyToId === c.id && (
          <div className="FramioBlog-replyForm">
            <textarea
              className="FormControl"
              rows={2}
              placeholder="Yanıtınızı yazın..."
              value={this.replyContent}
              oninput={(e: InputEvent) => {
                this.replyContent = (e.target as HTMLTextAreaElement).value;
              }}
            />
            <div className="FramioBlog-commentFormActions">
              <Button className="Button Button--primary" loading={this.submitting} onclick={() => this.submitComment(c.id)}>
                Yanıtla
              </Button>
              <Button className="Button" onclick={() => (this.replyToId = null)}>
                İptal
              </Button>
            </div>
          </div>
        )}

        {replies.length > 0 && (
          <div className="FramioBlog-commentReplies">
            {replies.map((r) => this.renderComment(r, [], canComment, canModerate, currentUserId))}
          </div>
        )}
      </div>
    );
  }
}
