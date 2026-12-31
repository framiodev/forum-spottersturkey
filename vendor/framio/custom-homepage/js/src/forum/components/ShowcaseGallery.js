import app from 'flarum/forum/app';
import CustomHomepage from './CustomHomepage';

export const BLOCK = 9; // 1 büyük + 8 küçük kare: 4 sütunda 3, 3 sütunda 4 tam satır

/** Yeni tasarımın ortak kart ve fotoğraf duvarı. Lightbox ve görsel eşleştirme CustomHomepage'den gelir. */
export default class ShowcaseGallery extends CustomHomepage {
  initGalleryLoad() {
    this.loadingGallery = false;
  }

  /** Galeri belgesi (data/included/meta) → kart grupları */
  toGroups(doc) {
    const maps = { users: new Map(), discussions: new Map() };
    (doc.included || []).forEach((i) => maps[i.type] && maps[i.type].set(String(i.id), i.attributes || {}));
    return this.buildGroups(doc.data || [], (doc.meta && doc.meta.spotterExifMap) || {}, [], maps);
  }

  titleOf(group) {
    const a = group.images[0].attributes || group.images[0];
    return this.getAestheticTitle(group, a.title || group.discussionTitle || a.filename || '');
  }

  hrefOf(group) {
    return app.route('discussion', { id: group.discussion_id }) + '/' + group.post_number;
  }

  /** Lightbox; ileri/geri tıklanan bölümün fotoğrafları arasında gezer */
  open(e, list, index) {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return; // yeni sekmede aç
    // Kapanınca dönülecek adres: konu ve Akış sayfasında adres kaydırdıkça değişir
    this.originalUrl = window.location.href;
    this.galleryPosts = list;
    this.handlePostClick(e, index);
  }

  card(group, list, index, size = 480, className = '') {
    const title = this.titleOf(group);
    return (
      <a className={'Showcase-Card ' + className} key={group.group_id} title={title} href={this.hrefOf(group)} onclick={(e) => this.open(e, list, index)}>
        <img
          src={this.getSizedUrl(group.images[0], size)}
          alt={title}
          loading="lazy"
          decoding="async"
          onload={(e) => {
            // Kare 3:2; başka orandaki fotoğraf kesilmesin, içine sığsın
            e.redraw = false;
            const ratio = e.target.naturalWidth / e.target.naturalHeight;
            e.target.classList.toggle('is-fit', Math.abs(ratio - 1.5) > 0.06);
          }}
        />
        {group.images.length > 1 ? (
          <span className="Showcase-Count" title={group.images.length + ' fotoğraf'}>
            <i className="icon fas fa-clone" aria-hidden="true"></i> {group.images.length}
          </span>
        ) : null}
        <span className="Showcase-Caption">
          <strong>{title}</strong>
          <span>{group.username}</span>
        </span>
      </a>
    );
  }

  /** Dokuz karelik bloklar; büyük kare sırayla solda ve sağda. complete=false iken yarım blok gösterilmez. */
  wall(list, complete) {
    const shown = complete || list.length < BLOCK ? list : list.slice(0, Math.floor(list.length / BLOCK) * BLOCK);
    return (
      <div className="Showcase-Grid">
        {shown.map((g, i) => {
          const lead = i % BLOCK === 0 && shown.length - i >= BLOCK;
          const right = Math.floor(i / BLOCK) % 2 === 1;
          return this.card(g, shown, i, lead ? 1000 : 480, lead ? 'is-lead' + (right ? ' is-right' : '') : '');
        })}
      </div>
    );
  }

  wallSkeleton() {
    return <div className="Showcase-Grid">{Array.from({ length: BLOCK }, (_, i) => <div className={'Showcase-Skel' + (i ? '' : ' is-lead')} key={i}></div>)}</div>;
  }
}
