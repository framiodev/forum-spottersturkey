import app from 'flarum/forum/app';
import Link from 'flarum/common/components/Link';
import IndexSidebar from 'flarum/forum/components/IndexSidebar';
import CategoryTitle from './CategoryTitle';
import ShowcaseGallery from './ShowcaseGallery';
import { cachedCovers, loadCovers } from '../utils/covers';

const INTERVAL = 7000;

/**
 * Açık sayfanın karşılama alanı <html> üstünde işaretlenir (W-any, W-page, W-tag, W-profile, W-topic); stil dosyaları buna bakar.
 * Aynı şeyi :has(.Welcome) ile yazmak, sayfadaki her küçük değişiklikte tarayıcıya 0,1 saniyeden uzun iş çıkarıyordu.
 */
function markPage(el) {
  const html = document.documentElement.classList;
  html.toggle('W-any', !!el);
  ['page', 'tag', 'profile', 'topic'].forEach((k) => html.toggle('W-' + k, !!el && el.classList.contains('is-' + k)));
}

/**
 * Ana sayfanın karşılama alanı: alçak bir bant. Günün en çok görüntülenen fotoğrafı bandı tepeden tabana doldurur
 * (kendi oranında, kesilmeden); yanlarını aynı fotoğrafın biraz büyütülmüş, flu hali doldurur. Solda karşılama metni, arama, "Konu aç".
 * Ana sayfada başlık ve metin Yönetim → Temel ayarlarından gelir. Akış, Galeri ve kategoriler aynı alanı kendi adıyla, daha alçak kullanır:
 * attrs.page = { title, text, start, slug, parent }; start: kaçıncı fotoğraftan başlasın (sayfalar aynı fotoğrafla açılmasın),
 * slug: kategorinin ('@brand/man' ise araç sayfasının, '@topic/12' konunun, '@user/1' üyenin) kendi fotoğrafları, parent: { title, href } üst kategori,
 * category: ad, kategori menüsünü açar, fallback: slug'ın fotoğrafı yoksa denenecek kapsam (false: düz zemin), card: başlık ve arama yerine hazır içerik (profil kartı, konu başlığı),
 * cover: fotoğraflar yerine tek kapak (üyenin seçtiği profil kapağı) { url, x, y, zoom }, className
 */
export default class HomeWelcome extends ShowcaseGallery {
  initGalleryLoad() {
    super.initGalleryLoad();
    this.playing = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const page = this.attrs.page || {};
    if (!page.cover) this.covers(page.slug || '', page.fallback === undefined ? '' : page.fallback);
  }

  covers(slug, fallback = '') {
    const use = (d) => {
      // Fotoğrafı olmayan kategori boş kalmasın: forumun günlük seçkisi
      if (!d.groups.length && slug && fallback !== false) return this.covers(fallback);
      this.data = d;
      this.index = this.first();
    };
    const ready = cachedCovers(slug);
    if (ready) use(ready);
    else
      loadCovers(slug, this).then((d) => {
        use(d);
        m.redraw();
      });
  }

  first() {
    const n = this.data ? this.data.groups.length : 0;
    return n && this.attrs.page ? (this.attrs.page.start || 0) % n : 0;
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.schedule();
    markPage(this.element);
  }

  onupdate(vnode) {
    super.onupdate(vnode);
    markPage(this.element);
  }

  onremove(vnode) {
    super.onremove(vnode);
    // Yerine yeni sayfanın karşılama alanı geldiyse işaret onundur
    markPage(Array.from(document.querySelectorAll('.Welcome')).find((el) => el !== this.element));
    clearTimeout(this.timer);
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const n = this.data ? this.data.groups.length : 0;
      // Ekranda değilken dönmez: her geçiş bütün sayfayı yeniden çizdirir
      const seen = this.element.getBoundingClientRect().bottom > 0;
      const idle = seen && this.playing && !this.hover && !this.lightboxOpen && !document.hidden;
      // Sıradaki fotoğraf inmeden geçilmez: alan boş kalmasın
      const next = n > 1 && this.element.querySelector('.Welcome-slide:nth-child(' + (((this.index + 1) % n) + 1) + ') img');
      if (idle && next && next.complete && next.naturalWidth) this.go(this.index + 1);
      else this.schedule();
    }, INTERVAL);
  }

  go(i) {
    const n = this.data.groups.length;
    this.index = (i + n) % n;
    this.schedule();
    m.redraw();
  }

  hold(on) {
    return (e) => {
      e.redraw = false;
      this.hover = on;
    };
  }

  photos() {
    const { groups, ratios } = this.data;
    const n = groups.length;
    // Yalnızca görünen, önceki ve sıradaki fotoğraf yüklenir
    const near = (i) => i === this.index || i === (this.index + 1) % n || i === (this.index - 1 + n) % n;

    return groups.map((g, i) => {
      const active = i === this.index;
      return (
        <div key={g.group_id} className={'Welcome-slide' + (active ? ' is-active' : '')} aria-hidden={active ? undefined : 'true'} style={{ '--ratio': ratios[i] }}>
          <div className="Welcome-blur" style={near(i) ? { backgroundImage: 'url("' + this.getSizedUrl(g.images[0], 320) + '")' } : {}}><span></span></div>
          <div className="Welcome-scene">
            <a className="Welcome-photo" href={this.hrefOf(g)} tabindex={active ? undefined : -1} onclick={(e) => this.open(e, groups, i)}>
              {near(i) ? (
                <img
                  src={this.getSizedUrl(g.images[0], 1024)}
                  alt={this.titleOf(g)}
                  decoding="async"
                  onload={(e) => {
                    // Ölçüsü kayıtlı olmayan eski görselde gerçek oran yüklenince öğrenilir
                    const real = e.target.naturalWidth / e.target.naturalHeight;
                    if (real && Math.abs(real - ratios[i]) > 0.02) ratios[i] = real;
                    else e.redraw = false;
                  }}
                />
              ) : null}
            </a>
          </div>
        </div>
      );
    });
  }

  /** Üst menüdeki arama penceresini açar */
  search() {
    const button = document.querySelector('.item-search button, .item-search input, .Search button');
    if (button) button.click();
  }

  view() {
    const groups = (this.data && this.data.groups) || [];
    const g = groups[this.index];
    const page = this.attrs.page;
    const message = page ? page.text : m.trust(app.forum.attribute('welcomeMessage') || '');
    const button = (icon, label, onclick) => (
      <button type="button" aria-label={label} onclick={onclick}>
        <i className={'icon fas fa-' + icon} aria-hidden="true"></i>
      </button>
    );

    return (
      <section className={'Welcome' + (page ? ' is-page' : '') + (page && !page.card && (page.slug || page.parent) ? ' is-tag' : '') + (page && page.className ? ' ' + page.className : '')} style={{ '--wide': Math.min(1.78, Math.max(1.5, ...((this.data && this.data.ratios) || []))) }}>
        <div className="Welcome-slides" onmouseenter={this.hold(true)} onmouseleave={this.hold(false)}>
          {g ? this.photos() : []}
          {page && page.cover ? (
            <div
              className="Welcome-cover"
              style={{ backgroundImage: 'url("' + page.cover.url + '")', backgroundPosition: page.cover.x + '% ' + page.cover.y + '%', transform: 'scale(' + page.cover.zoom + ')', transformOrigin: page.cover.x + '% ' + page.cover.y + '%' }}
            ></div>
          ) : null}
        </div>
        <div className="Welcome-inner">
          <div className="Welcome-text">
            {page && page.parent ? (
              <Link className="Welcome-parent" href={page.parent.href}>
                {page.parent.title}
              </Link>
            ) : null}
            {page && page.card ? page.card : null}
            {page && page.card ? null : page && page.category ? <CategoryTitle slug={page.slug} title={page.title} /> : <h1>{page ? page.title : app.forum.attribute('welcomeTitle') || app.forum.attribute('title')}</h1>}
            {message ? <div className="Welcome-message">{message}</div> : null}
            {page && page.card ? null : <div className="Welcome-actions">
              <button type="button" className="Welcome-search" onclick={() => this.search()}>
                <i className="icon fas fa-search" aria-hidden="true"></i> Araç, firma ya da plaka ara
              </button>
              <button type="button" className="Welcome-new" onclick={() => IndexSidebar.prototype.newDiscussionAction.call(this).catch(() => {})}>
                Konu aç
              </button>
            </div>}
            {g ? (
              <div className="Welcome-credit">
                <a href={this.hrefOf(g)} onclick={(e) => this.open(e, groups, this.index)}>
                  <strong>{this.titleOf(g)}</strong>
                  <span>Fotoğraf: {g.username}</span>
                </a>
                {groups.length > 1 ? (
                  <div className="Welcome-nav">
                    {button('chevron-left', 'Önceki fotoğraf', () => this.go(this.index - 1))}
                    {button(this.playing ? 'pause' : 'play', this.playing ? 'Geçişi durdur' : 'Geçişi başlat', () => (this.playing = !this.playing))}
                    {button('chevron-right', 'Sonraki fotoğraf', () => this.go(this.index + 1))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
        {this.lightboxOpen ? this.renderLightbox() : null}
      </section>
    );
  }
}
