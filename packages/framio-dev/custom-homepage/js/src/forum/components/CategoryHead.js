import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';
import { galleryView } from '../utils/photoFeed';

/** Kategoride açık görünüm: 'gallery' | 'feed' | konu sıralaması. Adreste yoksa panelde seçilen varsayılan. */
export const categorySort = () => m.route.param('sort') || Object.keys(app.discussions.sortMap())[0];

/** Kategori sayfasının görünüm sekmeleri. attrs.slug: kategori kısa adı */
export default class CategoryHead extends Component {
  view() {
    const { slug } = this.attrs;
    const sorts = Object.keys(app.discussions.sortMap());
    const sort = categorySort();
    const viewed = galleryView.of(slug) === 'viewed';
    const topics = sorts.find((s) => s !== 'gallery' && s !== 'feed');

    const tabs = [
      ['gallery', 'Fotoğraflar', sort === 'gallery' && !viewed, 'recent'],
      ['gallery', 'En çok görüntülenenler', sort === 'gallery' && viewed, 'viewed'],
      ['feed', 'Akış', sort === 'feed'],
      [topics, 'Konular', sort !== 'gallery' && sort !== 'feed'],
    ].filter(([key]) => sorts.includes(key));

    return (
      <nav className="Home-asideHead CategoryHead" aria-label="Görünüm">
        {tabs.map(([key, label, active, view]) => (
          <Link
            className={active ? 'is-active' : ''}
            aria-current={active ? 'page' : undefined}
            // Varsayılan görünümün adresi sade kalır
            href={app.route('tag', key === sorts[0] ? { tags: slug } : { tags: slug, sort: key })}
            onclick={() => view && galleryView.set(slug, view)}
          >
            {label}
          </Link>
        ))}
      </nav>
    );
  }
}
