import app from 'flarum/forum/app';
import StoryViewerModal from './components/StoryViewerModal';

class StoriesState {
  constructor() {
    this.loading = false;
    this.loaded = false;
    this.groups = [];
    this.byUserId = {};
    this.canCreate = false;
  }

  load(force = false) {
    if (this.loading) return;
    if (this.loaded && !force) return;

    this.loading = true;
    app
      .request({
        method: 'GET',
        url: app.forum.attribute('apiUrl') + '/framio/stories',
      })
      .then((res) => {
        this.groups = (res && res.groups) || [];
        this.canCreate = !!(res && res.canCreate);
        this.byUserId = {};
        this.groups.forEach((group, idx) => {
          if (group && group.user && group.user.id) {
            this.byUserId[String(group.user.id)] = {
              group,
              groupIndex: idx,
              hasUnviewed: !!group.hasUnviewed,
            };
          }
        });
        this.loaded = true;
        this.loading = false;
        m.redraw();
      })
      .catch(() => {
        this.loading = false;
        m.redraw();
      });
  }

  getUserStoryInfo(userId) {
    if (!userId) return null;
    return this.byUserId[String(userId)] || null;
  }

  openViewerAt(groupIndex) {
    app.modal.show(StoryViewerModal, {
      groups: this.groups,
      startGroupIndex: groupIndex,
      onChanged: () => this.load(true),
    });
  }

  openForUser(userId) {
    const info = this.getUserStoryInfo(userId);
    if (!info) return false;
    this.openViewerAt(info.groupIndex);
    return true;
  }
}

const storiesState = new StoriesState();
export default storiesState;
