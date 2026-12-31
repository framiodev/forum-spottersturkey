import app from 'flarum/forum/app';
import Link from 'flarum/common/components/Link';
import ShowcaseGallery, { BLOCK } from './ShowcaseGallery';
import { getFeed, loadFeed } from '../utils/photoFeed';
import { emptyText } from '../texts';

const STEP = BLOCK * 2;

/**
 * Kategori / Galeri fotoğraf duvarı (yeni tasarım, tam genişlik).
 * attrs: tagSlug (boşsa bütün forum), compact (diğer sekmelerde tek satır), feed (hazır liste adı, bkz. photoFeed), empty (boşken yazı)
 */
export default class PhotoWall extends ShowcaseGallery {
  initGalleryLoad() {
    super.initGalleryLoad();
    this.slug = this.attrs.feed || this.attrs.tagSlug || '';
    this.limit = STEP;
    loadFeed(this.slug, this);
  }

  more(list) {
    this.limit += STEP;
    if (list.length < this.limit && getFeed(this.slug).hasMore) loadFeed(this.slug, this, true);
  }

  view() {
    const feed = getFeed(this.slug);
    const list = feed.groups;

    if (this.attrs.compact) {
      if (list.length < 4) return null;
      const row = list.slice(0, 4);
      return (
        <div className="Showcase PhotoWall is-compact">
          <header className="Home-head">
            <h2>Son fotoğraflar</h2>
            <Link href={app.route('tag', { tags: this.slug, sort: 'gallery' })}>Bütün fotoğraflar</Link>
          </header>
          <div className="Showcase-Grid is-row">{row.map((g, i) => this.card(g, row, i))}</div>
          {this.lightboxOpen ? this.renderLightbox() : null}
        </div>
      );
    }

    const atEnd = !feed.hasMore && this.limit >= list.length;
    let body;
    if (feed.loading) body = this.wallSkeleton();
    else if (list.length) body = this.wall(list.slice(0, this.limit), atEnd);
    else if (feed.failed) body = <p className="Showcase-Empty">Fotoğraflar yüklenemedi. Sayfayı yenileyip tekrar deneyin.</p>;
    else body = <p className="Showcase-Empty">{this.attrs.empty || emptyText()}</p>;

    return (
      <div className="Showcase PhotoWall">
        {body}
        {!feed.loading && list.length && !atEnd ? (
          <div className="Showcase-More">
            <button type="button" className="Home-more" disabled={feed.busy} onclick={() => this.more(list)}>
              {feed.busy ? 'Yükleniyor…' : 'Daha fazla fotoğraf'}
            </button>
          </div>
        ) : null}
        {this.lightboxOpen ? this.renderLightbox() : null}
      </div>
    );
  }
}
