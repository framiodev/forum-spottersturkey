import app from 'flarum/forum/app';
import type Draft from '../models/Draft';
import { adjustDraftCount, setDraftCount } from '../utils/draftCount';
import ScheduleDraftModal from '../components/ScheduleDraftModal';

export default class DraftsListState {
  loading: boolean = false;
  cache: any[] = [];

  deleteDraft(draft: Draft) {
    if (!window.confirm(app.translator.trans('fof-drafts.forum.dropdown.alert') as string)) return;

    this.loading = true;

    draft.delete().then(() => {
      adjustDraftCount(-1);

      if (app.composer.body && app.composer.draft && app.composer.draft.id() === draft.id() && !app.composer.changed?.()) {
        app.composer.hide();
      }

      this.loading = false;
      m.redraw();
    });
  }

  scheduleDraft(draft: Draft) {
    const canSchedule = Boolean(
      app.forum.attribute('canScheduleDrafts') ||
      app.forum.attribute('canSaveDrafts') ||
      app.session?.user
    );

    if (!canSchedule) return;

    app.modal.show(ScheduleDraftModal as any, { draft });
  }

  showComposer(draft: Draft): Promise<any> | undefined {
    if (this.loading) return;

    return new Promise(async (resolve) => {
      let componentClass: any;

      switch (draft.type()) {
        case 'privateDiscussion':
          // Use lazy loading for byobu extension
          try {
            const byobuModule = await import('ext:fof/byobu/forum/pages/discussions/PrivateDiscussionComposer');
            componentClass = byobuModule.default;
          } catch (e) {
            console.error('Failed to load byobu composer:', e);
            return;
          }
          break;
        case 'reply':
          // Lazy load ReplyComposer
          const replyModule = await import('flarum/forum/components/ReplyComposer');
          componentClass = replyModule.default;
          break;
        default:
          // Lazy load DiscussionComposer
          const discussionModule = await import('flarum/forum/components/DiscussionComposer');
          componentClass = discussionModule.default;
      }

      const data = draft.compileData();

      // Load composer asynchronously
      await app.composer.load(componentClass, data);

      app.composer.show();

      Object.assign(app.composer.fields, data.fields);

      // Planlı taslak açılınca "Paylaş" onu hemen yayımlamasın: zamanı pencerede görünür
      const planned = draft.scheduledFor();
      if (planned && planned.getTime() > Date.now() && (app.composer.body?.attrs as any)?.draft === draft && app.composer.canPlan?.()) {
        app.composer.framioPlan = planned;
        m.redraw();
      }

      return resolve(app.composer);
    });
  }

  load(force: boolean = false, quiet: boolean = false) {
    if (app.cache.draftsLoaded && !force) {
      return;
    }

    this.loading = !quiet;
    m.redraw();

    app.store
      .find<Draft[]>('drafts')
      .then(
        (found) => {
          // Yayımlanan ya da başka sekmede silinen taslak listede kalmasın
          const ids = new Set((found || []).map((d) => d.id()));
          app.store.all<Draft>('drafts').forEach((d) => !ids.has(d.id()) && app.store.remove(d));
          app.cache.draftsLoaded = true;
          setDraftCount(app.store.all<Draft>('drafts').length);
        },
        () => {}
      )
      .then(() => {
        this.loading = false;
        m.redraw();
      });
  }
}
