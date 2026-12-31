import app from 'flarum/forum/app';
import { extend, override } from 'flarum/common/extend';
import Navigation from 'flarum/common/components/Navigation';
import TopicPane from './components/TopicPane';
import { isShowcase } from './utils/newDesign';

/**
 * Konu sayfasında soldan açılan liste. Çekirdek bunu yalnızca daha önce bir konu listesi açıldıysa kuruyor;
 * yeni tasarımda her konuda kurulur, içeriğini TopicPane kendisi yükler. Açılma, kapanma ve sabitleme çekirdekte.
 */
export default function installTopicPane() {
  extend('flarum/forum/components/DiscussionPage', 'oninit', () => {
    if (!isShowcase() || !app.pane) return;
    app.pane.enable();
    app.pane.hide();
  });

  override('flarum/forum/components/DiscussionListPane', 'view', function (original) {
    if (!isShowcase()) return original();
    return <aside className="DiscussionListPane" aria-label="Kategorideki konular">{this.enoughSpace() ? <TopicPane /> : null}</aside>;
  });

  extend(Navigation.prototype, 'items', (items) => {
    if (!isShowcase() || !app.pane || !app.pane.active) return;
    // "Sabitle" listenin kendi başlığında
    if (items.has('pane')) items.remove('pane');
  });
}
