import Modal from 'flarum/common/components/Modal';
import app from 'flarum/forum/app';
import { isModern } from '../../../modern/util';
import { storyViewer } from '../../../modern/StoryViews';

const STORY_DURATION_MS = 6000;
const REACTIONS = ['🔥', '👏', '❤️', '😍', '🚌', '✈️'];

export default class StoryViewerModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    this.modern = isModern();
    this.groups = this.attrs.groups || [];
    this.groupIndex = this.attrs.startGroupIndex || 0;
    this.storyIndex = 0;
    this.paused = false;
    this.imageLoaded = false;
    this.progress = 0;
    this.timer = null;
    this.lastTick = Date.now();
    this.reactToast = '';
  }

  className() {
    return this.modern ? 'ShareDesk is-story' : 'FramioStoryViewerModal';
  }

  view() {
    return this.modern ? storyViewer(this, REACTIONS) : super.view();
  }

  title() {
    return null;
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.markCurrentViewed();
    this.startTimer();
    this.boundKeydown = (e) => {
      if (e.key === 'ArrowRight') this.nextStory();
      else if (e.key === 'ArrowLeft') this.prevStory();
      else if (e.key === ' ') {
        e.preventDefault();
        this.togglePause();
      } else if (e.key === 'Escape') {
        this.closeViewer();
      }
    };
    document.addEventListener('keydown', this.boundKeydown);
  }

  onremove(vnode) {
    super.onremove(vnode);
    this.stopTimer();
    if (this.boundKeydown) {
      document.removeEventListener('keydown', this.boundKeydown);
    }
  }

  closeViewer() {
    this.hide();
    if (this.attrs.onChanged) this.attrs.onChanged();
  }

  togglePause() {
    this.paused = !this.paused;
    this.stopped = this.paused; // düğme ve boşluk tuşuyla durdurulan, basılı tutmayı bırakınca sürmez
    this.lastTick = Date.now();
    m.redraw();
  }

  currentGroup() {
    return this.groups[this.groupIndex] || null;
  }

  currentStory() {
    const g = this.currentGroup();
    if (!g || !g.stories) return null;
    return g.stories[this.storyIndex] || null;
  }

  startTimer() {
    this.stopTimer();
    this.lastTick = Date.now();
    this.timer = setInterval(() => {
      // Görsel yüklenene kadar veya duraklatıldığında süreyi sarma
      if (this.paused || !this.imageLoaded) {
        this.lastTick = Date.now();
        return;
      }
      const now = Date.now();
      const dt = now - this.lastTick;
      this.lastTick = now;
      this.progress += (dt / STORY_DURATION_MS) * 100;
      if (this.progress >= 100) {
        this.nextStory();
      } else {
        m.redraw();
      }
    }, 50);
  }

  stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  markCurrentViewed(reaction = undefined) {
    const story = this.currentStory();
    if (!story || !app.session.user) return;
    if (story.viewedByMe && reaction === undefined) return;

    const body = reaction !== undefined ? { reaction } : {};
    app
      .request({
        method: 'POST',
        url: app.forum.attribute('apiUrl') + '/framio/stories/' + story.id + '/view',
        body,
      })
      .then((res) => {
        story.viewedByMe = true;
        if (res && typeof res.viewCount === 'number') {
          story.viewCount = res.viewCount;
        }
        if (reaction !== undefined) {
          story.myReaction = res.reaction;
          this.reactToast = reaction;
          setTimeout(() => {
            this.reactToast = '';
            m.redraw();
          }, 1200);
        }
        m.redraw();
      })
      .catch(() => {});
  }

  switchTo(newGroupIdx, newStoryIdx = 0) {
    this.stopped = false;
    this.paused = false;
    this.groupIndex = newGroupIdx;
    this.storyIndex = newStoryIdx;
    this.progress = 0;
    this.imageLoaded = false;
    this.lastTick = Date.now();
    this.markCurrentViewed();
    m.redraw();
  }

  nextStory() {
    const g = this.currentGroup();
    if (!g) {
      this.closeViewer();
      return;
    }
    if (this.storyIndex + 1 < g.stories.length) {
      this.switchTo(this.groupIndex, this.storyIndex + 1);
    } else if (this.groupIndex + 1 < this.groups.length) {
      this.switchTo(this.groupIndex + 1, 0);
    } else {
      this.closeViewer();
    }
  }

  prevStory() {
    if (this.storyIndex > 0) {
      this.switchTo(this.groupIndex, this.storyIndex - 1);
    } else if (this.groupIndex > 0) {
      const prevG = this.groups[this.groupIndex - 1];
      this.switchTo(this.groupIndex - 1, prevG ? Math.max(0, prevG.stories.length - 1) : 0);
    }
  }

  deleteCurrent() {
    const story = this.currentStory();
    if (!story) return;
    if (!window.confirm(app.translator.trans('framio-stories.forum.delete_confirm'))) return;

    this.paused = true;
    app
      .request({
        method: 'DELETE',
        url: app.forum.attribute('apiUrl') + '/framio/stories/' + story.id,
      })
      .then(() => {
        this.closeViewer();
      })
      .catch(() => {
        this.paused = false;
      });
  }

  goToDiscussion(slug) {
    this.hide();
    m.route.set('/d/' + slug);
  }

  renderSideCard(idx) {
    const g = this.groups[idx];
    if (!g || !g.stories || !g.stories[0]) return <div className="FramioStoryStage-sidePlaceholder" />;
    const first = g.stories[0];

    return (
      <button
        type="button"
        className="FramioStoryStage-sideCard"
        onclick={(e) => {
          e.stopPropagation();
          this.switchTo(idx, 0);
        }}
      >
        <img src={first.imageUrl} alt="" className="FramioStoryStage-sideBg" />
        <div className="FramioStoryStage-sideOverlay">
          <div className={'FramioStoriesBar-ring ' + (g.hasUnviewed ? 'is-unread' : 'is-viewed')}>
            <div className="FramioStoriesBar-avatarWrap">
              {g.user.avatarUrl ? (
                <img src={g.user.avatarUrl} alt="" className="FramioStoriesBar-avatar" />
              ) : (
                <span className="FramioStoriesBar-initials">
                  {(g.user.displayName || 'U').slice(0, 2).toUpperCase()}
                </span>
              )}
            </div>
          </div>
          <span className="FramioStoryStage-sideName">{g.user.displayName}</span>
        </div>
      </button>
    );
  }

  content() {
    const group = this.currentGroup();
    const story = this.currentStory();
    if (!group || !story) return null;

    const hasPrev = this.storyIndex > 0 || this.groupIndex > 0;
    const hasNext = this.storyIndex + 1 < group.stories.length || this.groupIndex + 1 < this.groups.length;
    const forumTitle = app.forum.attribute('title') || 'Hikayeler';

    return (
      <div
        className="FramioStoryStage"
        onclick={(e) => {
          if (e.target === e.currentTarget) this.closeViewer();
        }}
      >
        {/* Üst Sol Marka & Üst Sağ Kapat */}
        <div className="FramioStoryStage-brand">{forumTitle}</div>
        <button
          type="button"
          className="FramioStoryStage-close"
          title="Kapat"
          onclick={() => this.closeViewer()}
        >
          <i className="fas fa-times" />
        </button>

        {/* Orta Sahne: Sol Önizleme + Aktif 9:16 Kart + Sağ Önizlemeler */}
        <div className="FramioStoryStage-row">
          <div className="FramioStoryStage-sideCol is-left">
            {this.groupIndex > 0 && this.renderSideCard(this.groupIndex - 1)}
          </div>

          {hasPrev && (
            <button
              type="button"
              className="FramioStoryStage-navBtn is-prev"
              onclick={(e) => {
                e.stopPropagation();
                this.prevStory();
              }}
            >
              <i className="fas fa-chevron-left" />
            </button>
          )}

          {/* Aktif 9:16 Hikaye Kartı */}
          <div
            className="FramioStoryViewer"
            onmousedown={() => {
              this.paused = true;
            }}
            onmouseup={() => {
              this.paused = false;
              this.lastTick = Date.now();
            }}
            ontouchstart={() => {
              this.paused = true;
            }}
            ontouchend={() => {
              this.paused = false;
              this.lastTick = Date.now();
            }}
          >
            <img
              src={story.imageUrl}
              alt={story.caption || ''}
              className={'FramioStoryViewer-img ' + (this.imageLoaded ? 'is-loaded' : '')}
              onload={() => {
                this.imageLoaded = true;
                this.lastTick = Date.now();
                m.redraw();
              }}
              onerror={() => {
                this.imageLoaded = true;
                this.lastTick = Date.now();
                m.redraw();
              }}
            />

            {!this.imageLoaded && (
              <div className="FramioStoryViewer-loader">
                <i className="fas fa-spinner fa-spin" />
              </div>
            )}

            {/* Üst İlerleme Çubukları + Kullanıcı Bilgisi */}
            <div className="FramioStoryViewer-top">
              <div className="FramioStoryViewer-bars">
                {group.stories.map((s, i) => {
                  let width = '0%';
                  if (i < this.storyIndex) width = '100%';
                  else if (i === this.storyIndex) width = Math.min(100, this.progress) + '%';
                  return (
                    <div className="FramioStoryViewer-bar" key={s.id}>
                      <div className="FramioStoryViewer-barFill" style={{ width }} />
                    </div>
                  );
                })}
              </div>

              <div className="FramioStoryViewer-header">
                <div className="FramioStoryViewer-user">
                  {group.user.avatarUrl ? (
                    <img src={group.user.avatarUrl} alt="" className="FramioStoryViewer-avatar" />
                  ) : (
                    <span className="FramioStoryViewer-initials">
                      {(group.user.displayName || 'U').slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <div className="FramioStoryViewer-userMeta">
                    <strong>{group.user.displayName}</strong>
                  </div>
                </div>

                <div className="FramioStoryViewer-actions">
                  <button
                    type="button"
                    className="FramioStoryViewer-iconBtn"
                    title={this.paused ? 'Devam Et' : 'Duraklat'}
                    onclick={(e) => {
                      e.stopPropagation();
                      this.togglePause();
                    }}
                  >
                    <i className={this.paused ? 'fas fa-play' : 'fas fa-pause'} />
                  </button>
                  {story.canDelete && (
                    <button
                      type="button"
                      className="FramioStoryViewer-iconBtn"
                      title="Sil"
                      onclick={(e) => {
                        e.stopPropagation();
                        this.deleteCurrent();
                      }}
                    >
                      <i className="fas fa-trash" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Sol / Sağ Dokunma Geçiş Alanları */}
            <div
              className="FramioStoryViewer-tapLeft"
              onclick={(e) => {
                e.stopPropagation();
                this.prevStory();
              }}
            />
            <div
              className="FramioStoryViewer-tapRight"
              onclick={(e) => {
                e.stopPropagation();
                this.nextStory();
              }}
            />

            {this.reactToast && <div className="FramioStoryViewer-toast">{this.reactToast}</div>}

            {/* Alt Alan: Konuya Git + Tepkiler + İzlenme */}
            <div className="FramioStoryViewer-bottom">
              {story.discussionSlug && (
                <button
                  type="button"
                  className="FramioStoryViewer-linkBtn"
                  onclick={(e) => {
                    e.stopPropagation();
                    this.goToDiscussion(story.discussionSlug);
                  }}
                >
                  <i className="fas fa-link" />{' '}
                  <span>
                    {app.translator.trans('framio-stories.forum.go_to_discussion')}: {story.discussionTitle}
                  </span>
                </button>
              )}

              <div className="FramioStoryViewer-footerRow">
                <div className="FramioStoryViewer-reactions">
                  {app.session.user &&
                    REACTIONS.map((emoji) => (
                      <button
                        type="button"
                        key={emoji}
                        className={'FramioStoryViewer-reactBtn ' + (story.myReaction === emoji ? 'is-active' : '')}
                        onclick={(e) => {
                          e.stopPropagation();
                          this.markCurrentViewed(emoji);
                        }}
                      >
                        {emoji}
                      </button>
                    ))}
                </div>
                <span className="FramioStoryViewer-views">
                  <i className="fas fa-eye" /> {story.viewCount || 0}
                </span>
              </div>
            </div>
          </div>

          {hasNext && (
            <button
              type="button"
              className="FramioStoryStage-navBtn is-next"
              onclick={(e) => {
                e.stopPropagation();
                this.nextStory();
              }}
            >
              <i className="fas fa-chevron-right" />
            </button>
          )}

          <div className="FramioStoryStage-sideCol is-right">
            {this.groupIndex + 1 < this.groups.length && this.renderSideCard(this.groupIndex + 1)}
            {this.groupIndex + 2 < this.groups.length && this.renderSideCard(this.groupIndex + 2)}
          </div>
        </div>
      </div>
    );
  }
}
