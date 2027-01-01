import app from 'flarum/forum/app';

import DraftsListState from './states/DraftsListState';
import addComposerIntegration from './addComposerIntegration';
import addDraftsDropdown from './addDraftsDropdown';
import addPreferences from './addPreferences';
import type Draft from './models/Draft';

export { default as extend } from './extend';

function startScheduleWatcher() {
  // Immediately load drafts on startup if logged in
  if (app.session?.user && app.drafts && !app.cache.draftsLoaded) {
    app.drafts.load();
  }

  setInterval(() => {
    if (!app.session?.user) return;

    // Check if there are any drafts in store
    const allDrafts = app.store.all<Draft>('drafts');
    const now = new Date().getTime();
    const hasDueScheduledDrafts = allDrafts.some((d) => {
      const s = d.scheduledFor();
      return s && s.getTime() <= now && !d.scheduledValidationError();
    });

    if (hasDueScheduledDrafts) {
      app
        .request({
          method: 'POST',
          url: app.forum.attribute('apiUrl') + '/drafts/publish-due',
          errorHandler: () => {}, // Don't show modal red alert
        })
        .then((res: any) => {
          // Taslağı sunucu kendi yayımlamış olabilir (published 0 döner): liste her durumda tazelenir
          app.drafts?.load(true, true);
          if (res && res.published > 0) {
            // Açık konuya yeni gönderi, sayfa yenilenmeden düşer (upload-exif live.js)
            window.dispatchEvent(new Event('framio:check-live'));
            app.alerts.show({ type: 'success' }, 'Planlanan içeriğiniz yayımlandı.');
          }
        })
        .catch(() => {});
    }
  }, 10000); // Check every 10 seconds
}

app.initializers.add('fof-drafts', () => {
  app.drafts = new DraftsListState();

  addComposerIntegration();
  addDraftsDropdown();
  addPreferences();
  startScheduleWatcher();
});
