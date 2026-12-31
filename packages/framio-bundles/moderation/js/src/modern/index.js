import app from 'flarum/forum/app';
import { extend } from 'flarum/common/extend';
import UserControls from 'flarum/forum/utils/UserControls';
import { queuePage, start } from './Queue';
import installPostStrip from './PostStrip';
import { openAct } from './ActModal';
import { isModern } from './util';

/** Moderasyon ekranlarının yeni tasarımı (768px ve üstü). İnceleme sayfasını custom-homepage/pages.js çizer. */
app.initializers.add(
  'framio-moderation-modern',
  () => {
    if ('flarum-flags' in flarum.extensions) {
      window.FramioModeration = { queuePage, start };
      installPostStrip();
    }
    // Çekirdeğin "Uzaklaştır" penceresi yerine ortak pencere
    extend(UserControls, 'moderationControls', (items, user) => {
      if (isModern() && items.has('suspend')) items.get('suspend').attrs.onclick = () => openAct({ user, tab: 'suspend' });
    });
  },
  // Bildirim, onay ve uzaklaştırma eklentilerinden sonra
  -100
);
