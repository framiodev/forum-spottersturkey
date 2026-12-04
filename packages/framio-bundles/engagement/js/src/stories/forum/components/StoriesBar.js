import Component from 'flarum/common/Component';
import app from 'flarum/forum/app';
import StoryViewerModal from './StoryViewerModal';
import StoryStudioModal from './StoryStudioModal';

export default class StoriesBar extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.loading = true;
    this.groups = [];
    this.canCreate = false;
    this.loadStories();
  }

  loadStories() {
    this.loading = true;
    app
      .request({
        method: 'GET',
        url: app.forum.attribute('apiUrl') + '/framio/stories',
      })
      .then((res) => {
        this.groups = res.groups || [];
        this.canCreate = !!res.canCreate;
        this.loading = false;
        m.redraw();
      })
      .catch(() => {
        this.loading = false;
        m.redraw();
      });
  }

  openStudio() {
    if (window.FramioSocialStoryModal) {
      app.modal.show(window.FramioSocialStoryModal, {
        post: null,
        images: [],
        canGoBack: false,
        forumStoryMode: true,
        onForumStoryPublished: () => this.loadStories(),
      });
      return;
    }
    app.modal.show(StoryStudioModal, {
      onPublished: () => this.loadStories(),
    });
  }

  openViewer(groupIndex) {
    app.modal.show(StoryViewerModal, {
      groups: this.groups,
      startGroupIndex: groupIndex,
      onChanged: () => this.loadStories(),
    });
  }

  view() {
    const user = app.session.user;

    if (!this.loading && !user && this.groups.length === 0) {
      return null;
    }

    return (
      <div className="FramioStoriesBar">
        <div className="FramioStoriesBar-track">
          {user && (
            <button
              type="button"
              className="FramioStoriesBar-item FramioStoriesBar-add"
              onclick={() => this.openStudio()}
            >
              <div className="FramioStoriesBar-ring is-add">
                <div className="FramioStoriesBar-avatarWrap">
                  {user.avatarUrl() ? (
                    <img src={user.avatarUrl()} alt={user.displayName()} className="FramioStoriesBar-avatar" />
                  ) : (
                    <span className="FramioStoriesBar-initials">
                      {(user.displayName() || 'U').slice(0, 2).toUpperCase()}
                    </span>
                  )}
                </div>
                <span className="FramioStoriesBar-plus">+</span>
              </div>
              <span className="FramioStoriesBar-name">
                {app.translator.trans('framio-stories.forum.add_story')}
              </span>
            </button>
          )}

          {this.groups.map((group, idx) => (
            <button
              type="button"
              key={group.user.id}
              className="FramioStoriesBar-item"
              onclick={() => this.openViewer(idx)}
            >
              <div className={'FramioStoriesBar-ring ' + (group.hasUnviewed ? 'is-unread' : 'is-viewed')}>
                <div className="FramioStoriesBar-avatarWrap">
                  {group.user.avatarUrl ? (
                    <img src={group.user.avatarUrl} alt={group.user.displayName} className="FramioStoriesBar-avatar" />
                  ) : (
                    <span className="FramioStoriesBar-initials">
                      {(group.user.displayName || 'U').slice(0, 2).toUpperCase()}
                    </span>
                  )}
                </div>
              </div>
              <span className="FramioStoriesBar-name">{group.user.displayName}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
}
