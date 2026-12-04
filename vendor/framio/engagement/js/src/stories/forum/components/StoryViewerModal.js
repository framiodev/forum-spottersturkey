import Modal from 'flarum/common/components/Modal';
import app from 'flarum/forum/app';

const STORY_DURATION_MS = 6000;
const REACTIONS = ['🔥', '👏', '❤️', '😍', '🚌', '✈️'];

export default class StoryViewerModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    this.groups = this.attrs.groups || [];
    this.groupIndex = this.attrs.startGroupIndex || 0;
    this.storyIndex = 0;
    this.paused = false;
    this.progress = 0;
    this.timer = null;
    this.lastTick = Date.now();
    this.reactToast = '';
  }

  className() {
    return 'FramioStoryViewerModal Modal--small';
  }

  title() {
    return null;
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.markCurrentViewed();
    this.startTimer();
  }

  onremove(vnode) {
    super.onremove(vnode);
    this.stopTimer();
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
      if (this.paused) {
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
    }, 60);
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

  nextStory() {
    const g = this.currentGroup();
    if (!g) {
      this.hide();
      return;
    }
    this.progress = 0;
    if (this.storyIndex + 1 < g.stories.length) {
      this.storyIndex++;
      this.markCurrentViewed();
    } else if (this.groupIndex + 1 < this.groups.length) {
      this.groupIndex++;
      this.storyIndex = 0;
      this.markCurrentViewed();
    } else {
      this.hide();
      if (this.attrs.onChanged) this.attrs.onChanged();
    }
    m.redraw();
  }

  prevStory() {
    this.progress = 0;
    if (this.storyIndex > 0) {
      this.storyIndex--;
      this.markCurrentViewed();
    } else if (this.groupIndex > 0) {
      this.groupIndex--;
      const prevG = this.currentGroup();
      this.storyIndex = prevG ? Math.max(0, prevG.stories.length - 1) : 0;
      this.markCurrentViewed();
    }
    m.redraw();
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
        this.hide();
        if (this.attrs.onChanged) this.attrs.onChanged();
      })
      .catch(() => {
        this.paused = false;
      });
  }

  goToDiscussion(slug) {
    this.hide();
    m.route.set('/d/' + slug);
  }

  content() {
    const group = this.currentGroup();
    const story = this.currentStory();
    if (!group || !story) return null;

    return (
      <div
        className="FramioStoryViewer"
        onmousedown={() => {
          this.paused = true;
        }}
        onmouseup={() => {
          this.paused = false;
        }}
        ontouchstart={() => {
          this.paused = true;
        }}
        ontouchend={() => {
          this.paused = false;
        }}
      >
        <img src={story.imageUrl} alt={story.caption || ''} className="FramioStoryViewer-img" />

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
              <button
                type="button"
                className="FramioStoryViewer-iconBtn"
                title="Kapat"
                onclick={(e) => {
                  e.stopPropagation();
                  this.hide();
                  if (this.attrs.onChanged) this.attrs.onChanged();
                }}
              >
                <i className="fas fa-times" />
              </button>
            </div>
          </div>
        </div>

        {/* Sol / Sağ Geçiş Alanları */}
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
    );
  }
}
