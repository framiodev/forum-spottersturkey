import app from 'flarum/forum/app';
import { extend, override } from 'flarum/common/extend';
import { flagsPage, notificationsPage } from './components/NotificationsDesk';
import { notificationGrid, settingsPage } from './components/SettingsDesk';
import Band from './components/Band';
import PostList from 'flarum/forum/components/PostList';
import { isShowcase } from './utils/newDesign';

/** Çekirdeğin kalan sayfaları (yeni tasarım, 768px ve üstü): bildirimler, bildirilenler, ayarlar, güvenlik */
export default function installPages() {
  override('flarum/forum/components/NotificationsPage', 'view', (original, ...args) => (isShowcase() ? notificationsPage() : original(...args)));
  override('flarum/forum/components/SettingsPage', 'view', function (original, ...args) {
    return isShowcase() && this.user ? settingsPage(this) : original(...args);
  });
  override('flarum/forum/components/PostsPage', 'view', function (original, ...args) {
    if (!isShowcase()) return original(...args);
    const sorts = Object.keys(this.posts.sortMap());
    const sort = app.search.state.params().sort || sorts[0];
    const tab = (key) => <button type="button" className={key === sort ? 'is-on' : ''} aria-pressed={String(key === sort)} onclick={() => app.search.state.changeSort(key)}>{app.translator.trans(`core.forum.posts_sort.${key}_button`)}</button>;
    return (
      <div className="PostsPage Tp-page Yp-posts">
        <Band title="Bütün mesajlar" tabs={sorts.map(tab)} />
        <main><PostList state={this.posts} /></main>
      </div>
    );
  });
  override('flarum/forum/components/NotificationGrid', 'view', function (original, ...args) {
    return isShowcase() ? notificationGrid(this) : original(...args);
  });
  // Eski satır vurgusu jQuery ile tabloya bağlanır; yeni düzende tablo yok
  override('flarum/forum/components/NotificationGrid', 'oncreate', function (original, ...args) {
    if (!isShowcase()) return original(...args);
  });
  // Kendi güvenlik sayfan Ayarlar'ın içinde; yetkililer başkasınınkini eski yerinde görür
  extend('flarum/forum/components/UserSecurityPage', 'oninit', () => {
    if (isShowcase() && app.session.user && m.route.param('username') === app.session.user.slug()) m.route.set(app.route('settings') + '?bolum=hesap', null, { replace: true });
  });
  if ('flarum-flags' in flarum.extensions) {
    override('ext:flarum/flags/forum/components/FlagsPage', 'view', (original, ...args) => (isShowcase() ? (window.FramioModeration ? window.FramioModeration.queuePage() : flagsPage()) : original(...args)));
    extend('ext:flarum/flags/forum/components/FlagsPage', 'oninit', () => {
      if (!isShowcase() || !window.FramioModeration) return;
      app.setTitle('İnceleme');
      window.FramioModeration.start();
    });
  }
}
