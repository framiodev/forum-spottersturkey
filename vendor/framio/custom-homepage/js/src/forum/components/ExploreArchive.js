import app from 'flarum/forum/app';
import Link from 'flarum/common/components/Link';
import ShowcaseGallery from './ShowcaseGallery';
import HomeWelcome from './HomeWelcome';
import { FILTERS } from '../utils/photoFeed';

const TABS = { model: 'Modeller', company: 'Firmalar', plate: 'Plakalar' };
const INDEX = { model: 'model', company: 'firma', plate: 'plaka' }; // /arac sayfasındaki sekme adları

/** Sayfalar arasında gidip gelince son veri hemen görünsün diye modülde tutulur */
const state = { data: null, byPost: {}, tab: 'model' };

/**
 * Keşfet (yeni tasarım): araç arşivi. Galeri fotoğrafa bakmak, burası belirli bir aracı, firmayı ya da yeri bulmak içindir.
 * Harita, koleksiyonlar, fotoğrafçılar, ekipman. Bölümler Yönetim → Keşfet Sayfası'ndan kapatılabilir.
 */
export default class ExploreArchive extends ShowcaseGallery {
  initGalleryLoad() {
    super.initGalleryLoad();
    app
      .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/explore', params: { section: 'archive' } })
      .then((doc) => {
        this.toGroups(doc).forEach((g) => g.real_post_id && (state.byPost[String(g.real_post_id)] = g));
        state.data = doc.meta.explore;
      })
      .catch(() => (this.failed = true))
      .finally(() => m.redraw());
  }

  map() {
    const PhotoMapView = window.FramioPhotoMapView;
    if (!PhotoMapView) return null;
    return (
      <section>
        <header className="Home-head">
          <h2>Harita</h2>
        </header>
        <PhotoMapView height="min(62vh, 560px)" />
      </section>
    );
  }

  collections() {
    const { archive } = state.data;
    const tabs = Object.keys(TABS).filter((key) => archive && archive[key] && archive[key].length);
    if (!tabs.length) return null;
    const current = tabs.includes(state.tab) ? state.tab : tabs[0];

    return (
      <section>
        <header className="Home-head">
          <div className="Home-asideHead">
            {tabs.map((key) => (
              <button type="button" className={key === current ? 'is-active' : ''} aria-pressed={key === current ? 'true' : 'false'} onclick={() => (state.tab = key)}>
                {TABS[key]}
              </button>
            ))}
          </div>
          <Link href={app.forum.attribute('basePath') + '/arac#' + INDEX[current]}>Bütün arşiv</Link>
        </header>
        <div className="Archive-grid">
          {archive[current].map((it) => (
            <Link key={it.slug} href={app.forum.attribute('basePath') + it.path} title={it.name}>
              {it.image ? <img src={it.image} alt="" loading="lazy" decoding="async" /> : null}
              <span>
                <strong>{it.name}</strong>
                {/* Plakaların çoğunda tek paylaşım var: sayı bir şey anlatmıyor */}
                {it.count > 1 ? <small>{it.count} paylaşım</small> : null}
              </span>
            </Link>
          ))}
        </div>
      </section>
    );
  }

  photographers() {
    const list = state.data.photographers || [];
    if (!list.length) return null;
    return (
      <section>
        <header className="Home-head">
          <h2>Fotoğrafçılar</h2>
        </header>
        <div className="Archive-people">
          {list.map((p) => {
            const photos = p.postIds.map((id) => state.byPost[String(id)]).filter(Boolean);
            return (
              <article key={p.id}>
                <Link href={app.route('user', { username: p.username })}>
                  {p.avatarUrl ? <img src={p.avatarUrl} alt="" loading="lazy" /> : <span aria-hidden="true">{(p.displayName || '?').charAt(0).toUpperCase()}</span>}
                  <strong>{p.displayName}</strong>
                  <small>{p.photos.toLocaleString('tr-TR')} paylaşım</small>
                </Link>
                <div>{photos.map((g, i) => this.card(g, photos, i, 320))}</div>
              </article>
            );
          })}
        </div>
      </section>
    );
  }

  equipment() {
    const eq = state.data.equipment || {};
    const list = (title, param, items) =>
      items && items.length ? (
        <div>
          <h3>{title}</h3>
          <ol>
            {items.map((it) => (
              <li key={it.name} style={{ '--share': it.count / items[0].count }}>
                <Link href={app.route('index', { sort: 'gallery', [param]: it.name })} title={it.name + ' ile çekilen fotoğraflar'}>
                  <span>{it.name}</span>
                  <small>{it.count.toLocaleString('tr-TR')} fotoğraf</small>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      ) : null;
    const blocks = [list('Kameralar', FILTERS.camera, eq.cameras), list('Lensler', FILTERS.lens, eq.lenses)].filter(Boolean);
    if (!blocks.length) return null;
    return (
      <section>
        <header className="Home-head">
          <h2>Ekipman</h2>
        </header>
        <div className="Archive-gear">{blocks}</div>
      </section>
    );
  }

  view() {
    return (
      <div className="Archive">
        <HomeWelcome
          page={{
            title: app.forum.attribute('framioExploreTitle') || 'Keşfet',
            text: app.forum.attribute('framioExploreSubtitle') || 'Bir aracı, firmayı ya da yeri haritada ve arşivde bulun.',
            start: 2,
          }}
        />
        <div className="Showcase Archive-body">
          {this.map()}
          {state.data ? (
            [this.collections(), this.photographers(), this.equipment()]
          ) : this.failed ? (
            <p className="Showcase-Empty">Arşiv yüklenemedi. Sayfayı yenileyip tekrar deneyin.</p>
          ) : (
            <div className="Archive-loading" aria-hidden="true"></div>
          )}
          {this.lightboxOpen ? this.renderLightbox() : null}
        </div>
      </div>
    );
  }
}
