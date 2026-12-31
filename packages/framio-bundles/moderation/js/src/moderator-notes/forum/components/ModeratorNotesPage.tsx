import UserPage from 'flarum/forum/components/UserPage';
import ModeratorNotes from './ModeratorNotes';
import type Mithril from 'mithril';
import { recordTab } from '../../../modern/Record';
import { isModern } from '../../../modern/util';

export default class ModeratorNotesPage extends UserPage {
  oninit(vnode: Mithril.Vnode) {
    super.oninit(vnode);

    this.loadUser(m.route.param('username'));
  }

  content() {
    if (isModern()) return recordTab(this);

    return (
      <div className="DiscussionsUserPage">
        <ModeratorNotes user={this.user} sort="sort" />
      </div>
    );
  }
}
