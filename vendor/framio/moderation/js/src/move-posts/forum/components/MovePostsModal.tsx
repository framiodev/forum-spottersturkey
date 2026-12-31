import app from 'flarum/forum/app';
import Button from 'flarum/common/components/Button';
import FormModal from 'flarum/common/components/FormModal';
import LinkButton from 'flarum/common/components/LinkButton';
import Icon from 'flarum/common/components/Icon';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import Avatar from 'flarum/common/components/Avatar';
import username from 'flarum/common/helpers/username';
import humanTime from 'flarum/common/helpers/humanTime';
import classList from 'flarum/common/utils/classList';
import SearchState from 'flarum/common/states/SearchState';
import Stream from 'flarum/common/utils/Stream';
import type Discussion from 'flarum/common/models/Discussion';
import type Post from 'flarum/common/models/Post';
import type User from 'flarum/common/models/User';
import { type IInternalModalAttrs } from 'flarum/common/components/Modal';
import type Mithril from 'mithril';
import DiscussionSearch from '../../../merge-discussions/forum/components/DiscussionSearch';

import { moveDesk } from '../../../modern/MoveDesk';
import { isModern } from '../../../modern/util';

export interface MovePostsModalAttrs extends IInternalModalAttrs {
  discussion: Discussion;
  postIds: string[];
  onRemovePost?: (postId: string) => void;
  onMoved?: () => void;
}

export interface MovePostsResponse {
  status: string;
  copied?: boolean;
  postCount: number;
  firstMovedPostNumber: number;
  sourceDiscussionId: string;
  targetDiscussionId: string;
}

type MoveStatus = 'simple_move' | 'complex_move' | 'old_to_new_move' | null;
type ActionMode = 'move' | 'copy';

function tr(key: string, fallback: string, params?: Record<string, unknown>) {
  const translations = (app.translator as any)?.translations;
  if (translations && key in translations) {
    return app.translator.trans(key, params);
  }
  return fallback;
}

function extractPostSnippet(post: Post, maxLength = 180): { text: string; imageCount: number } {
  const html = post.contentHtml() || '';
  if (!html) return { text: '', imageCount: 0 };

  const container = document.createElement('div');
  container.innerHTML = html;

  const imageCount = container.querySelectorAll('img').length;
  // Remove blockquotes so the preview focuses on the post's own content
  container.querySelectorAll('blockquote').forEach((el) => el.remove());

  const rawText = (container.textContent || '').replace(/\s+/g, ' ').trim();
  const text = rawText.length > maxLength ? `${rawText.slice(0, maxLength).trim()}…` : rawText;

  return { text, imageCount };
}

export default class MovePostsModal extends FormModal<MovePostsModalAttrs> {
  postIds: string[] = [];
  collapsedPosts: Set<string> = new Set();
  isLoading: Stream<'check' | 'submit' | false> = Stream(false);
  actionMode: Stream<ActionMode> = Stream('move');
  newDiscussion: Stream<boolean> = Stream(false);
  newDiscussionTitle: Stream<string> = Stream('');
  targetDiscussion: Discussion | null = null;
  targetDiscussionId: Stream<string> = Stream('');
  search!: SearchState;
  checkStatus: MoveStatus = null;
  checkError: string | null = null;

  oninit(vnode: Mithril.Vnode<MovePostsModalAttrs, this>) {
    super.oninit(vnode);

    this.search = new SearchState();
    this.postIds = [...this.attrs.postIds].sort((a, b) => {
      const postA = app.store.getById<Post>('posts', a);
      const postB = app.store.getById<Post>('posts', b);
      const numA = postA?.number() ?? Number(a);
      const numB = postB?.number() ?? Number(b);
      return numA - numB;
    });
  }

  view() {
    return isModern() ? moveDesk(this) : super.view();
  }

  className() {
    return 'MovePostsModal Modal--large';
  }

  title() {
    return tr('fof-move-posts.forum.modal.move_or_copy_title', 'Gönderi Taşı / Kopyala');
  }

  setActionMode(mode: ActionMode) {
    if (this.actionMode() === mode) return;
    this.actionMode(mode);
    this.checkStatus = null;
    this.checkError = null;
    this.alertAttrs = null;
    m.redraw();

    if (mode === 'move' && !this.newDiscussion() && this.targetDiscussion && this.postIds.length > 0) {
      this.runCheck();
    }
  }

  selectTargetDiscussion(discussion: Discussion) {
    this.targetDiscussion = discussion;
    this.targetDiscussionId(discussion.id() || '');
    this.search.clear();
    this.checkStatus = null;
    this.checkError = null;
    this.alertAttrs = null;
    m.redraw();

    this.runCheck();
  }

  clearTargetDiscussion() {
    this.targetDiscussion = null;
    this.targetDiscussionId('');
    this.checkStatus = null;
    this.checkError = null;
    this.alertAttrs = null;
    m.redraw();
  }

  removePost(postId: string) {
    this.postIds = this.postIds.filter((id) => id !== postId);
    this.attrs.onRemovePost?.(postId);
    this.checkStatus = null;
    this.checkError = null;
    m.redraw();

    if (this.postIds.length > 0 && !this.newDiscussion() && this.targetDiscussion) {
      this.runCheck();
    }
  }

  setMode(isNew: boolean) {
    if (this.newDiscussion() === isNew) return;
    this.newDiscussion(isNew);
    this.checkStatus = null;
    this.checkError = null;
    this.alertAttrs = null;
    m.redraw();

    if (!isNew && this.targetDiscussion && this.postIds.length > 0) {
      this.runCheck();
    }
  }

  togglePostCollapse(postId: string) {
    if (this.collapsedPosts.has(postId)) {
      this.collapsedPosts.delete(postId);
    } else {
      this.collapsedPosts.add(postId);
    }
    m.redraw();
  }

  renderSelectedPostsPreview() {
    const isMultiple = this.postIds.length > 1;

    return (
      <div className="MovePostsModal-section">
        <div className="MovePostsModal-sectionHeader">
          <span className="MovePostsModal-sectionTitle">
            <Icon name="fas fa-list-ul" />{' '}
            {app.translator.trans('fof-move-posts.forum.modal.selected_posts', { count: this.postIds.length })}
          </span>
          <span className="MovePostsModal-sourceBadge">
            {tr('fof-move-posts.forum.modal.source_discussion', 'Kaynak')}:{' '}
            <strong>{this.attrs.discussion.title()}</strong>
          </span>
        </div>

        {this.postIds.length === 0 ? (
          <div className="MovePostsModal-empty">
            {tr('fof-move-posts.forum.modal.no_posts_selected', 'Seçili gönderi kalmadı.')}
          </div>
        ) : (
          <div className={classList('MovePostsModal-postList', { 'MovePostsModal-postList--multi': isMultiple })}>
            {this.postIds.map((postId) => {
              const post = app.store.getById<Post>('posts', postId);
              const user = post?.user() as User | false | undefined;
              const postNumber = post?.number();
              const createdAt = post?.createdAt();
              const html = post?.contentHtml() || '';
              const { imageCount } = post ? extractPostSnippet(post) : { text: '', imageCount: 0 };
              const isCollapsed = isMultiple && this.collapsedPosts.has(postId);

              return (
                <div className={classList('MovePostsModal-postCard', { 'is-collapsed': isCollapsed })} key={postId}>
                  <div className="MovePostsModal-postCardHeader">
                    <div className="MovePostsModal-postAvatar">
                      {user ? <Avatar user={user} className="Avatar--small" /> : <span className="Avatar Avatar--small">?</span>}
                    </div>
                    <div className="MovePostsModal-postMeta">
                      <span className="MovePostsModal-postAuthor">{user ? username(user) : `#${postId}`}</span>
                      {postNumber ? <span className="MovePostsModal-postNumber">#{postNumber}</span> : null}
                      {createdAt ? <span className="MovePostsModal-postTime">{humanTime(createdAt)}</span> : null}
                      {imageCount > 0 ? (
                        <span className="MovePostsModal-postMediaBadge">
                          <Icon name="fas fa-image" /> {imageCount}
                        </span>
                      ) : null}
                    </div>
                    <div className="MovePostsModal-postCardActions">
                      {isMultiple ? (
                        <Button
                          className="Button Button--icon Button--link MovePostsModal-postToggle"
                          icon={isCollapsed ? 'fas fa-chevron-down' : 'fas fa-chevron-up'}
                          onclick={() => this.togglePostCollapse(postId)}
                        />
                      ) : null}
                      <Button
                        className="Button Button--icon Button--link MovePostsModal-postRemove"
                        icon="fas fa-times"
                        title={app.translator.trans('fof-move-posts.forum.post.unmove')}
                        onclick={() => this.removePost(postId)}
                      />
                    </div>
                  </div>
                  {!isCollapsed ? (
                    <div className="MovePostsModal-postPreview Post-body">
                      {html ? m.trust(html) : <span className="MovePostsModal-postSnippet">#{postId}</span>}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  renderDestinationSection() {
    const isNew = this.newDiscussion();
    const isCopy = this.actionMode() === 'copy';

    return (
      <div className="MovePostsModal-section">
        <div className="MovePostsModal-modeTabs">
          <button
            type="button"
            className={classList('MovePostsModal-modeTab', { active: !isNew })}
            onclick={() => this.setMode(false)}
          >
            <Icon name="fas fa-folder-open" />{' '}
            {isCopy
              ? tr('fof-move-posts.forum.modal.destination_copy', 'Mevcut Tartışmaya Kopyala')
              : app.translator.trans('fof-move-posts.forum.modal.destination')}
          </button>
          <button
            type="button"
            className={classList('MovePostsModal-modeTab', { active: isNew })}
            onclick={() => this.setMode(true)}
          >
            <Icon name="fas fa-plus-circle" />{' '}
            {app.translator.trans('fof-move-posts.forum.modal.new_discussion')}
          </button>
        </div>

        {isNew ? (
          <div className="Form-group MovePostsModal-newDiscussionGroup">
            <label>{app.translator.trans('fof-move-posts.forum.modal.discussion_name')}</label>
            <input
              className="FormControl"
              type="text"
              bidi={this.newDiscussionTitle}
              placeholder={app.translator.trans('fof-move-posts.forum.modal.discussion_name') as string}
              required
            />
            <p className="helpText">{app.translator.trans('fof-move-posts.forum.modal.discussion_help')}</p>
          </div>
        ) : (
          <div className="Form-group MovePostsModal-destinationGroup">
            {this.targetDiscussion ? (
              <div className="MovePostsModal-targetCard">
                <div className="MovePostsModal-targetCardInfo">
                  <div className="MovePostsModal-targetCardTitle">
                    <span className="MovePostsModal-targetId">#{this.targetDiscussion.id()}</span>
                    <span>{this.targetDiscussion.title()}</span>
                  </div>
                  <div className="MovePostsModal-targetCardMeta">
                    <span>
                      <Icon name="far fa-comment" /> {this.targetDiscussion.commentCount()}
                    </span>
                    {this.targetDiscussion.createdAt() ? (
                      <span>
                        <Icon name="far fa-clock" /> {humanTime(this.targetDiscussion.createdAt())}
                      </span>
                    ) : null}
                    <a
                      href={app.route.discussion(this.targetDiscussion)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="MovePostsModal-targetLink"
                    >
                      <Icon name="fas fa-external-link-alt" />
                    </a>
                  </div>
                </div>
                <Button
                  className="Button Button--small"
                  icon="fas fa-times"
                  onclick={() => this.clearTargetDiscussion()}
                >
                  {tr('fof-move-posts.forum.modal.change_target', 'Değiştir')}
                </Button>
              </div>
            ) : (
              <div className="MovePostsModal-searchWrapper">
                <DiscussionSearch
                  state={this.search}
                  ignore={this.attrs.discussion.id() || ''}
                  onSelect={(discussion: Discussion) => this.selectTargetDiscussion(discussion)}
                />
                <p className="helpText">
                  {tr(
                    'fof-move-posts.forum.modal.search_help',
                    'Hedef tartışmayı başlığıyla (en az 3 karakter) veya tartışma ID numarasıyla arayabilirsiniz.'
                  )}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  renderActionModeSection() {
    const isCopy = this.actionMode() === 'copy';

    return (
      <div className="MovePostsModal-section">
        <div className="MovePostsModal-actionTabs">
          <button
            type="button"
            className={classList('MovePostsModal-actionTab', { active: !isCopy })}
            onclick={() => this.setActionMode('move')}
          >
            <Icon name="fas fa-exchange-alt" />
            <span>{tr('fof-move-posts.forum.modal.action_move', 'Taşı')}</span>
          </button>
          <button
            type="button"
            className={classList('MovePostsModal-actionTab', { active: isCopy })}
            onclick={() => this.setActionMode('copy')}
          >
            <Icon name="fas fa-copy" />
            <span>{tr('fof-move-posts.forum.modal.action_copy', 'Kopyala')}</span>
          </button>
        </div>
      </div>
    );
  }

  renderStatusPreview() {
    if (this.postIds.length === 0) {
      return null;
    }

    if (this.actionMode() === 'copy') {
      return (
        <div className="MovePostsModal-status MovePostsModal-status--info">
          <Icon name="fas fa-copy" />
          <span>
            {tr(
              'fof-move-posts.forum.modal.status.copy_info',
              'Kopyalama: Seçili gönderiler kaynak tartışmada kalacak, birer kopyası hedef tartışmanın sonuna eklenecektir.'
            )}
          </span>
        </div>
      );
    }

    if (this.newDiscussion() || !this.targetDiscussion) {
      return null;
    }

    if (this.isLoading() === 'check') {
      return (
        <div className="MovePostsModal-status MovePostsModal-status--loading">
          <LoadingIndicator size="small" display="inline" />
          <span>{tr('fof-move-posts.forum.modal.checking_status', 'Taşıma işlemi kontrol ediliyor...')}</span>
        </div>
      );
    }

    if (this.checkError) {
      return (
        <div className="MovePostsModal-status MovePostsModal-status--error">
          <Icon name="fas fa-exclamation-circle" />
          <span>{this.checkError}</span>
        </div>
      );
    }

    if (!this.checkStatus) return null;

    const statusType =
      this.checkStatus === 'simple_move'
        ? 'success'
        : this.checkStatus === 'complex_move'
          ? 'warning'
          : 'error';

    const statusIcon =
      this.checkStatus === 'simple_move'
        ? 'fas fa-check-circle'
        : this.checkStatus === 'complex_move'
          ? 'fas fa-exclamation-triangle'
          : 'fas fa-ban';

    return (
      <div className={`MovePostsModal-status MovePostsModal-status--${statusType}`}>
        <Icon name={statusIcon} />
        <span>{app.translator.trans(`fof-move-posts.forum.modal.status.${this.checkStatus}`)}</span>
      </div>
    );
  }

  content() {
    const isCopy = this.actionMode() === 'copy';

    return (
      <div className="Modal-body Form">
        {this.renderSelectedPostsPreview()}
        {this.renderActionModeSection()}
        {this.renderDestinationSection()}
        {this.renderStatusPreview()}

        <div className="Form-group Form-controls MovePostsModal-controls">
          <Button
            className="Button Button--primary"
            type="submit"
            icon={isCopy ? 'fas fa-copy' : 'fas fa-exchange-alt'}
            loading={this.isLoading() === 'submit'}
            disabled={this.isLoading() === 'check' || !this.canSubmit()}
          >
            {isCopy
              ? tr('fof-move-posts.forum.modal.submit_copy', 'Gönderileri Kopyala')
              : app.translator.trans('fof-move-posts.forum.modal.submit')}
          </Button>
          <Button className="Button" onclick={() => this.hide()} disabled={this.isLoading() === 'submit'}>
            {tr('fof-move-posts.forum.modal.cancel', 'İptal')}
          </Button>
        </div>
      </div>
    );
  }

  canSubmit(): boolean {
    if (this.postIds.length === 0) return false;
    if (this.actionMode() === 'move' && this.checkStatus === 'old_to_new_move') return false;

    if (this.newDiscussion()) {
      return this.newDiscussionTitle().trim().length > 0;
    }

    return this.targetDiscussionId().length > 0;
  }

  data() {
    const data: Record<string, unknown> = {
      sourceDiscussionId: this.attrs.discussion.id(),
      postIds: this.postIds,
      copy: this.actionMode() === 'copy',
    };

    if (this.newDiscussion()) {
      data.newDiscussion = true;
      data.newDiscussionTitle = this.newDiscussionTitle().trim();
    } else {
      data.targetDiscussionId = this.targetDiscussionId();
    }

    return data;
  }

  runCheck() {
    if (this.actionMode() === 'copy') return;
    if (!this.targetDiscussionId() || this.postIds.length === 0) return;

    this.onsubmit(null, true).then((response: any) => {
      if (!response) return;

      if (['simple_move', 'complex_move', 'old_to_new_move'].includes(response.status)) {
        this.checkStatus = response.status as MoveStatus;
        this.checkError = null;
      }

      m.redraw();
    });
  }

  override async onsubmit(event: SubmitEvent | null, emulate: boolean = false) {
    event?.preventDefault();

    if (this.postIds.length === 0) return;

    // Warn before moving the entire discussion into a new one
    if (
      !emulate &&
      this.actionMode() === 'move' &&
      this.newDiscussion() &&
      this.attrs.discussion.commentCount() === this.postIds.length &&
      !confirm(app.translator.trans('fof-move-posts.forum.modal.confirm_move_all_to_new_discussion') as string)
    ) {
      return;
    }

    this.isLoading(emulate ? 'check' : 'submit');
    m.redraw();

    const response = await app.request<MovePostsResponse>({
      method: 'POST',
      url: `${app.forum.attribute('baseUrl')}/api/posts/move${emulate ? '/check' : ''}`,
      body: { data: this.data() },
      errorHandler: (e: any) => {
        this.isLoading(false);
        if (!e?.response?.errors?.[0]?.code) {
          throw e;
        }

        const errorCode = e.response.errors[0].code;

        if (!['move_old_post_to_newer_discussion', 'move_posts_to_same_discussion'].includes(errorCode)) {
          throw e;
        }

        const errorMessage = app.translator.trans(`fof-move-posts.forum.error.${errorCode}`);
        if (emulate) {
          this.checkError = String(errorMessage);
        } else {
          this.alertAttrs = {
            type: 'error',
            content: errorMessage,
          };
        }

        m.redraw();
      },
    });
    this.isLoading(false);

    if (emulate || !response) {
      m.redraw();
      return response;
    }

    this.attrs.onMoved?.();

    const targetDiscussion =
      app.store.getById<Discussion>('discussions', response.targetDiscussionId) ??
      (await app.store.find<Discussion>('discussions', response.targetDiscussionId));

    app.alerts.show(
      { type: 'success' },
      response.copied
        ? tr(
            'fof-move-posts.forum.alerts.posts_copied_to',
            `${response.postCount} gönderi "${targetDiscussion.title()}" tartışmasına kopyalandı.`,
            {
              count: response.postCount,
              target_discussion: (
                <LinkButton href={app.route.discussion(targetDiscussion, response.firstMovedPostNumber)}>
                  {targetDiscussion.title()}
                </LinkButton>
              ),
            }
          )
        : app.translator.trans('fof-move-posts.forum.alerts.posts_moved_to', {
            count: response.postCount,
            target_discussion: (
              <LinkButton href={app.route.discussion(targetDiscussion, response.firstMovedPostNumber)}>
                {targetDiscussion.title()}
              </LinkButton>
            ),
          })
    );

    m.route.set(app.route.discussion(targetDiscussion, response.firstMovedPostNumber));

    this.hide();

    return response;
  }
}
