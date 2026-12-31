import UserPage, { IUserPageAttrs } from 'flarum/forum/components/UserPage';
import Mithril from 'mithril';
import app from 'flarum/forum/app';
import ListUserStories from '../components/ListUserStories';

export interface StoriesPageAttrs extends IUserPageAttrs {
  username: string;
}

export default class UserStories extends UserPage<StoriesPageAttrs> {
  oninit(vnode: Mithril.Vnode<IUserPageAttrs, this>) {
    super.oninit(vnode);
    this.loadUser(m.route.param('username'));
  }

  content(): Mithril.Children {
    const banner = app.forum.attribute('justoverclock-profile-stories.imagePreview');

    return (
      <div>
        {banner ? <img src={`${app.forum.attribute('assetsBaseUrl') || app.forum.attribute('baseUrl') + '/assets'}/${banner}`} alt="" style={{ display: 'block', width: '100%', marginBottom: '20px' }} /> : null}
        <ListUserStories userId={this.user!.id()} user={this.user} />
      </div>
    );
  }
}
