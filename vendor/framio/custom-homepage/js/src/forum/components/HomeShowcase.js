import app from 'flarum/forum/app';
import Link from 'flarum/common/components/Link';
import ShowcaseGallery, { BLOCK } from './ShowcaseGallery';
import TagCarousel from './TagCarousel';
import HomeMessages from './HomeMessages';
import HomeAside from './HomeAside';
import CategoryPanorama from './arsiv/CategoryPanorama';
import { isPanorama } from '../utils/newDesign';
import InstagramFeed, { hasInstagram } from './InstagramFeed';

const PAGE = 24; // sunucunun bir seferde verdiği "son eklenenler" sayısı

/** Sayfalar arasında gidip gelince son veri hemen görünsün diye modülde tutulur. */
const state = { loading: true, meta: {}, byPost: {}, recent: [], offset: 0, done: false, busy: false };

const pick = (ids) => (ids || []).map((id) => state.byPost[String(id)]).filter(Boolean);

/** Ana sayfa gövdesi: kategoriler, son mesajlar, geçmişte bugün, son eklenenler (üstteki karşılama alanı: HomeWelcome) */
export default class HomeShowcase extends ShowcaseGallery {
  initGalleryLoad() {
    super.initGalleryLoad();
    this.limit = BLOCK;
    this.load();
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.onNewPhoto = () => {
      clearTimeout(this.reloadTimer);
      this.reloadTimer = setTimeout(() => this.load(), 800);
    };
    window.addEventListener('framio:posted', this.onNewPhoto);
    window.addEventListener('framio:new-posts', this.onNewPhoto);
  }

  onremove(vnode) {
    super.onremove(vnode);
    clearTimeout(this.reloadTimer);
    window.removeEventListener('framio:posted', this.onNewPhoto);
    window.removeEventListener('framio:new-posts', this.onNewPhoto);
  }

  request(params) {
    return app.request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/explore', params });
  }

  absorb(doc) {
    this.toGroups(doc).forEach((g) => {
      if (g.real_post_id) state.byPost[String(g.real_post_id)] = g;
    });
    return (doc.meta && doc.meta.explore) || {};
  }

  load() {
    this.request({ section: 'home' })
      .then((doc) => {
        state.meta = this.absorb(doc);
        const ids = (state.meta.recent && state.meta.recent.ids) || [];
        state.recent = pick(ids);
        state.offset = 0;
        state.done = ids.length < PAGE;
      })
      .catch(() => {})
      .finally(() => {
        state.loading = false;
        m.redraw();
      });
  }

  loadMore() {
    if (state.busy) return;
    state.busy = true;
    const offset = state.offset + PAGE;
    this.request({ section: 'recent', offset })
      .then((doc) => {
        const ids = this.absorb(doc).recent.ids;
        const seen = new Set(state.recent.map((g) => g.group_id));
        state.recent = state.recent.concat(pick(ids).filter((g) => !seen.has(g.group_id)));
        state.offset = offset;
        state.done = ids.length < PAGE;
      })
      .catch(() => app.alerts.show({ type: 'error' }, 'Fotoğraflar yüklenemedi. Tekrar deneyin.'))
      .finally(() => {
        state.busy = false;
        m.redraw();
      });
  }

  recent() {
    const complete = state.done && this.limit >= state.recent.length;
    return (
      <section className="Home-gallery">
        <header className="Home-head">
          <h2>Son eklenenler</h2>
          <Link href={app.route('index', { sort: 'gallery' })}>Galeriye git</Link>
        </header>
        {state.loading ? (
          this.wallSkeleton()
        ) : state.recent.length ? (
          this.wall(state.recent.slice(0, this.limit), complete)
        ) : (
          <p className="Showcase-Empty">Henüz fotoğraf bulunmuyor.</p>
        )}
        {!state.loading && !complete ? (
          <button type="button" className="Home-more" disabled={state.busy} onclick={() => this.more()}>
            {state.busy ? 'Yükleniyor…' : 'Daha fazla fotoğraf'}
          </button>
        ) : null}
      </section>
    );
  }

  more() {
    this.limit += BLOCK;
    if (this.limit > state.recent.length && !state.done) this.loadMore();
  }

  /** Geçmiş yıllarda tam bugün paylaşılanlar; o gün paylaşım yoksa bölüm hiç çıkmaz */
  onThisDay() {
    const past = state.meta.onThisDay;
    const list = past ? pick(past.ids).slice(0, 4) : [];
    if (!list.length) return null;
    const day = new Date().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
    return {
      name: 'past',
      label: 'Geçmişte bugün',
      view: () => [
        <p>{day}, önceki yıllarda paylaşılanlar</p>,
        <div className="Home-pastGrid">{list.map((g, i) => this.card(g, list, i, 480))}</div>,
      ],
    };
  }

  view() {
    const image = (postId, width) => {
      const g = state.byPost[String(postId)];
      return g ? this.getSizedUrl(g.images[0], width) : null;
    };
    const panels = state.loading
      ? []
      : [this.onThisDay(), hasInstagram() ? { name: 'instagram', label: 'Instagram', view: (opened, current) => <InstagramFeed opened={opened} current={current} /> } : null].filter(Boolean);

    return (
      <div className="Showcase Home">
        {/* Canlı sitenin kategori kartları, beşi yan yana; kapaklar Yönetim → Kategori Kartları'ndan */}
        <header className="Home-head">
          <h2>Kategoriler</h2>
        </header>
        {isPanorama() ? <CategoryPanorama /> : <TagCarousel fit />}
        <div className={'Home-forum' + (panels.length ? '' : ' is-single')}>
          <HomeMessages thumb={(id) => image(id, 320)} />
          {panels.length ? <HomeAside panels={panels} /> : null}
        </div>
        {window.FramioAds && window.FramioAds.renderSlot('homepage_before_gallery')}
        {this.recent()}
        {this.lightboxOpen ? this.renderLightbox() : null}
      </div>
    );
  }
}
