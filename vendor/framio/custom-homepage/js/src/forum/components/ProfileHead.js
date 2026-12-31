import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Avatar from 'flarum/common/components/Avatar';
import Dropdown from 'flarum/common/components/Dropdown';
import extractText from 'flarum/common/utils/extractText';
import UserControls from 'flarum/forum/utils/UserControls';
import latestPhotos from '../utils/latestPhotos';
import { roles, summary } from '../utils/people';
import ProfileEditor, { canEditProfile } from './ProfileEditor';

/** Üye profilinin başlığı (yeni tasarım): ad, unvanlar, kısa yazı, tek satır özet ve düğmeler */
export default class ProfileHead extends Component {
  view() {
    const { user } = this.attrs;
    const context = { attrs: { user } };
    const own = app.session.user && app.session.user.id() === user.id();
    const quick = UserControls.userControls(user, context);
    const more = UserControls.controls(user, context);
    const message = quick.has('direct-message') && quick.get('direct-message').attrs.onclick;
    const friendKey = ['addFriend', 'removeFriend'].find((k) => quick.has(k));
    const friend = friendKey && quick.get(friendKey);
    ['direct-message', 'addFriend', 'removeFriend'].forEach((k) => more.has(k) && more.remove(k));
    // Kapak da aynı pencerede düzenlenir
    if (more.has('cover')) own ? more.remove('cover') : (more.get('cover').attrs.onclick = () => app.modal.show(ProfileEditor, { user }));
    const items = more.toArray();
    const label = (item) => { const t = extractText(item.children || (item.attrs || {}).label || '').trim(); return t.charAt(0) + t.slice(1).toLocaleLowerCase('tr'); };
    const bio = user.attribute('bio');
    const stories = window.FramioStories && window.FramioStories.getUserStoryInfo(user.id());
    const face = <Avatar user={user} loading="eager" />;

    return (
      <div className="Pf-head">
        {stories ? (
          <button type="button" className={'Pf-face has-story' + (stories.hasUnviewed ? ' is-new' : '')} aria-label="Hikâyesini aç" title="Hikâyesini aç" onclick={() => window.FramioStories.openForUser(user.id())}>{face}</button>
        ) : <span className={'Pf-face' + (user.isOnline() ? ' is-online' : '')}>{face}</span>}
        <div>
          <h1>{user.displayName()}</h1>
          {roles(user, true)}
          <p>{summary(user, latestPhotos('users', [user.id()])(user.id()).count)}</p>
          {bio && !/https?:/.test(bio) ? <p className="Pf-bio">{bio}</p> : null}
          <div className="Pf-acts">
            {own && canEditProfile(user) ? <button type="button" onclick={() => app.modal.show(ProfileEditor, { user })}>Profili düzenle</button> : null}
            {message ? <button type="button" className="is-main" onclick={message}>Mesaj gönder</button> : null}
            {friend ? <button type="button" onclick={friend.attrs.onclick}>{label(friend)}</button> : null}
            {items.length ? (
              <Dropdown className="Pf-more" buttonClassName="Button" icon="fas fa-ellipsis-h" label="" accessibleToggleLabel="Diğer işlemler">{items}</Dropdown>
            ) : null}
          </div>
        </div>
      </div>
    );
  }
}
