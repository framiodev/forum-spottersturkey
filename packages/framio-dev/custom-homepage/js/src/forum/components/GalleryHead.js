import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';
import { shortTagName } from '../utils/newDesign';
import FilterMenu from './FilterMenu';
import { FILTERS, galleryFilter, gallerySource, galleryView, getFeed, setGalleryFilter } from '../utils/photoFeed';

const VIEWS = { recent: 'En yeniler', viewed: 'En çok görüntülenenler' };

const LABELS = { brand: ['Marka', 'Tüm markalar'], city: ['Şehir', 'Tüm şehirler'], year: ['Yıl', 'Tüm yıllar'], camera: ['Kamera', 'Tüm kameralar'], lens: ['Lens', 'Tüm lensler'] };

/** Filtre seçenekleri, seçime göre: 'brand=man' → { brand, city, year } */
const facets = new Map();

/** Galeri sayfasının başlığı: solda görünüm, sağda kategoriler; altında marka, şehir ve yıl filtreleri */
export default class GalleryHead extends Component {
  /** Seçime uyan seçenekler; yenisi gelene kadar öncekiler görünür */
  options(filter) {
    const key = new URLSearchParams(filter).toString();
    if (!facets.has(key)) {
      facets.set(key, null);
      app
        .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/explore', params: { section: 'gallery-filters', ...filter } })
        .then((doc) => facets.set(key, doc.meta.explore['gallery-filters']))
        .catch(() => facets.delete(key))
        .finally(() => m.redraw());
    }
    return (this.shown = facets.get(key) || this.shown);
  }

  filters() {
    const filter = galleryFilter();
    const options = this.options(filter);
    if (!options) return null;
    // Kamera ve lens menüsü yalnız Keşfet'teki ekipmandan gelince görünür
    const menus = Object.keys(FILTERS).filter((key) => options[key].length || filter[key]);
    if (!menus.length) return null;

    const active = Object.keys(filter).length > 0;
    const total = active ? getFeed(gallerySource()).total : undefined;
    return (
      <div className="GalleryFilters">
        {menus.map((key) => (
          <FilterMenu
            label={LABELS[key][0]}
            all={LABELS[key][1]}
            value={filter[key]}
            options={options[key]}
            onselect={(slug) => setGalleryFilter({ ...filter, [key]: slug })}
          />
        ))}
        {active ? (
          <button type="button" className="GalleryFilters-clear" onclick={() => setGalleryFilter({})}>
            Filtreleri temizle
          </button>
        ) : null}
        {total ? (
          <span className="GalleryFilters-total" role="status">
            {total.toLocaleString('tr-TR')} paylaşım
          </span>
        ) : null}
      </div>
    );
  }

  view() {
    const roots = app.store
      .all('tags')
      .filter((t) => !t.parent() && t.position() !== null)
      .sort((a, b) => a.position() - b.position());

    return (
      <div className="GalleryHead">
        <div className="Home-asideHead">
          {Object.keys(VIEWS).map((key) => (
            <button
              type="button"
              className={galleryView.of() === key ? 'is-active' : ''}
              aria-pressed={galleryView.of() === key ? 'true' : 'false'}
              onclick={() => galleryView.set('', key)}
            >
              {VIEWS[key]}
            </button>
          ))}
        </div>
        <nav aria-label="Kategoriler">
          {roots.map((t) => (
            <Link href={app.route('tag', { tags: t.slug() })} title={t.name()}>
              {shortTagName(t)}
            </Link>
          ))}
        </nav>
        {this.filters()}
      </div>
    );
  }
}
