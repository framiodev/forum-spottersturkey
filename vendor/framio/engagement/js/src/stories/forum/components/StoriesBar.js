import Component from 'flarum/common/Component';
import app from 'flarum/forum/app';
import StoryStudioModal from './StoryStudioModal';
import storiesState from '../storiesState';
import { isModern } from '../../../modern/util';
import { storiesBar } from '../../../modern/StoryViews';

export default class StoriesBar extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    storiesState.load();
  }

  openStudio() {
    if (window.FramioSocialStoryModal) {
      const dummyPost = {
        id: () => null,
        contentHtml: () => '',
        user: () => app.session.user,
        discussion: () => ({
          id: () => null,
          title: () => '',
          slug: () => '',
        }),
      };
      app.modal.show(window.FramioSocialStoryModal, {
        post: dummyPost,
        images: [],
        canGoBack: false,
        forumStoryMode: true,
        onForumStoryPublished: () => storiesState.load(true),
      });
      return;
    }
    app.modal.show(StoryStudioModal, {
      onPublished: () => storiesState.load(true),
    });
  }

  view() {
    if (isModern()) return storiesBar(this, storiesState);
    const user = app.session.user;
    const groups = storiesState.groups || [];
    const hideIfEmpty = !!(this.attrs && this.attrs.hideIfEmpty);

    if (hideIfEmpty && groups.length === 0) {
      return null;
    }

    if (!storiesState.loading && !user && groups.length === 0) {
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

          {groups.map((group, idx) => (
            <button
              type="button"
              key={group.user.id}
              className="FramioStoriesBar-item"
              onclick={() => storiesState.openViewerAt(idx)}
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
