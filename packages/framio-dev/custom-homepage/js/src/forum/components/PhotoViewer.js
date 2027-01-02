import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import ExifCard from './ExifCard';
import coverUrl from '../../common/coverUrl';
import { hasTrivia, splitPost } from '../utils/kunye';
import { shareText } from '../texts';
import { isArchive, isFullViewer } from '../utils/newDesign';

const icon = (name) => <i className={'icon ' + name} aria-hidden="true"></i>;
const MAX_ZOOM = 6;

/** Künyedeki adların araç sayfaları, benzer fotoğraflar ve araç türü (mesaj başına bir kez) */
const details = {};
const NONE = { items: [], similar: [], truck: false };
function detailsOf(postId) {
  if (!postId) return NONE;
  if (!details[postId]) {
    details[postId] = NONE;
    app
      .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/explore', params: { section: 'kunye', post: postId }, errorHandler: () => {} })
      .then((doc) => {
        details[postId] = { ...NONE, ...doc.meta.explore.kunye };
        m.redraw();
      })
      .catch(() => {});
  }
  return details[postId];
}

/** Dosyası silinmiş görseller: benzer fotoğraflarda yerini sıradaki alır */
const broken = new Set();

/** Bilgi paneli "i" ile kapatılabilir; tercih sayfa yenilenene kadar sürer */
let panelOpen = true;

/**
 * Sitenin tek büyük fotoğraf penceresi (yeni tasarım, 768px ve üstü): siyah zeminde solda fotoğraf, sağda bitişik tek panel.
 * Panelde mesajın içindekiyle aynı künye ve çekim bilgileri, altında benzer fotoğraflar. Trivia burada yazmaz, konuya götürür.
 * Ana sayfa, Galeri, kategori, Keşfet, profil (CustomHomepage), araç sayfaları (HubLightbox) ve konu/Akış
 * (ExifLightboxModal) kendi verisini buraya verir; hangi fotoğrafın açık olduğu onlarda durur.
 *
 * attrs:
 *   title, author: { name, href, avatar }, topic: { title, href }, topics: [{ title, href }] (aynı fotoğrafın diğer konuları)
 *   html (mesajın içeriği; künye buradan okunur), postId
 *   exif: { camera, lens, exposure, aperture, iso, focal, date, lat, lon }
 *   photos: [{ id, src, thumb, large (yakınlaşınca inen tam boyut; yoksa src'nin boyutsuz hali), original }], index, onphoto(i), onstep(±1), onclose, shareUrl
 */
export default class PhotoViewer extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.zoom = { s: 1, x: 0, y: 0 };
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.returnTo = document.activeElement;
    this.element.focus({ preventScroll: true });
    this.outside = (e) => {
      if (this.sharing && !e.target.closest('.Viewer-share')) {
        this.sharing = false;
        m.redraw();
      }
    };
    document.addEventListener('click', this.outside, true);
  }

  onremove(vnode) {
    super.onremove(vnode);
    document.removeEventListener('click', this.outside, true);
    if (this.returnTo && this.returnTo.focus) this.returnTo.focus({ preventScroll: true });
  }

  // ── Yakınlaştırma: fotoğraf çerçevesinin içinde, imlecin altındaki nokta yerinde kalır ──

  /** @param at çerçevenin ortasına göre nokta */
  zoomTo(s, at = { x: 0, y: 0 }) {
    const z = this.zoom;
    const next = Math.min(MAX_ZOOM, Math.max(1, s));
    const k = next / z.s;
    this.zoom = next === 1 ? { s: 1, x: 0, y: 0 } : { s: next, x: at.x - (at.x - z.x) * k, y: at.y - (at.y - z.y) * k };
    this.applyZoom();
  }

  applyZoom() {
    const frame = this.element && this.element.querySelector('.Viewer-stage');
    const layer = frame && frame.querySelector('.Viewer-photo');
    if (!layer) return;
    const z = this.zoom;
    const maxX = (frame.clientWidth * (z.s - 1)) / 2;
    const maxY = (frame.clientHeight * (z.s - 1)) / 2;
    z.x = Math.min(maxX, Math.max(-maxX, z.x));
    z.y = Math.min(maxY, Math.max(-maxY, z.y));
    layer.style.transform = z.s === 1 ? '' : 'translate(' + z.x + 'px,' + z.y + 'px) scale(' + z.s + ')';
    frame.classList.toggle('is-zoomed', z.s > 1);

    // Yakınlaşınca tam boyut dosya iner ve küçüğün üstüne oturur
    const photo = this.attrs.photos[this.attrs.index];
    const large = photo && (photo.large || photo.src).replace(/[?&]w=\d+$/, '');
    if (z.s > 1.4 && large && large !== photo.src && !layer.querySelector('.is-full')) {
      const full = new Image();
      full.className = 'is-full';
      full.alt = '';
      full.onload = () => full.classList.add('is-loaded');
      full.src = large;
      layer.appendChild(full);
    }
  }

  point(e) {
    const r = this.element.querySelector('.Viewer-stage').getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  }

  drag(e) {
    e.redraw = false;
    if (this.zoom.s === 1 || e.button || e.target.closest('button, a')) return;
    e.preventDefault();
    const start = { x: e.clientX - this.zoom.x, y: e.clientY - this.zoom.y };
    const stage = e.currentTarget;
    stage.setPointerCapture(e.pointerId);
    const move = (ev) => {
      this.zoom.x = ev.clientX - start.x;
      this.zoom.y = ev.clientY - start.y;
      this.applyZoom();
    };
    const end = () => {
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', end);
      stage.removeEventListener('pointercancel', end);
    };
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
  }

  // ── Bağlantılar ──

  /** Site içi bağlantı: önce pencere kapanır (adres eski haline döner), geri tuşu geldiği sayfaya çıkar */
  link(href, className, children, title) {
    return (
      <a
        className={className}
        href={href}
        title={title}
        onclick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || /^https?:/.test(href)) return;
          e.preventDefault();
          this.attrs.onclose();
          m.route.set(href);
        }}
      >
        {children}
      </a>
    );
  }

  copy(text) {
    const done = () => app.alerts.show({ type: 'success' }, 'Bağlantı kopyalandı.');
    if (navigator.clipboard) return navigator.clipboard.writeText(text).then(done);
    // Güvenli olmayan adreste (yerel site) pano arayüzü yok
    const area = document.createElement('textarea');
    area.value = text;
    this.element.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    done();
  }

  share(title) {
    const url = encodeURIComponent(this.attrs.shareUrl);
    const text = encodeURIComponent(title || shareText());
    const link = (name, label, href) => (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {icon(name)} {label}
      </a>
    );
    return (
      <div className="Viewer-share">
        <button type="button" className="Viewer-tool" title="Paylaş" aria-label="Paylaş" aria-expanded={this.sharing ? 'true' : 'false'} onclick={() => (this.sharing = !this.sharing)}>
          {icon('fas fa-share-alt')}
        </button>
        {this.sharing ? (
          <div className="Viewer-menu">
            <button type="button" onclick={() => { this.copy(this.attrs.shareUrl); this.sharing = false; }}>
              {icon('fas fa-link')} Bağlantıyı kopyala
            </button>
            {link('fab fa-whatsapp', 'WhatsApp', 'https://api.whatsapp.com/send?text=' + text + '%20' + url)}
            {link('fab fa-x-twitter', 'X', 'https://twitter.com/intent/tweet?url=' + url + '&text=' + text)}
            {link('fab fa-facebook', 'Facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + url)}
          </div>
        ) : null}
      </div>
    );
  }

  // ── Parçalar ──

  stage(photo, title) {
    const { photos, index, onphoto } = this.attrs;
    const next = photos[index + 1];
    return (
      <div
        className="Viewer-stage"
        onpointerdown={(e) => this.drag(e)}
        ondblclick={(e) => { e.redraw = false; if (!e.target.closest('button')) this.zoomTo(this.zoom.s > 1 ? 1 : 2.5, this.point(e)); }}
        onwheel={(e) => { e.redraw = false; e.preventDefault(); this.zoomTo(this.zoom.s * (e.deltaY < 0 ? 1.25 : 0.8), this.point(e)); }}
      >
        <div className="Viewer-blur" style={{ backgroundImage: 'url("' + (photo.thumb || photo.src) + '")' }}></div>
        {[
          // Küçük hali hemen görünür, büyüğü inince üstüne oturur
          <div className="Viewer-photo" key={photo.src} oncreate={() => { this.zoom = { s: 1, x: 0, y: 0 }; const s = this.element && this.element.querySelector('.Viewer-stage'); if (s) s.classList.remove('is-zoomed'); }}>
            {photo.thumb && photo.thumb !== photo.src ? <img src={photo.thumb} alt="" aria-hidden="true" draggable="false" /> : null}
            <img
              className="is-large"
              src={photo.src}
              alt={title}
              decoding="async"
              fetchpriority="high"
              draggable="false"
              onload={(e) => {
                e.redraw = false;
                e.target.classList.add('is-loaded');
                if (next) new Image().src = next.src;
              }}
            />
          </div>,
        ]}
        {photos.length > 1 ? (
          <div className="Viewer-thumbs">
            {photos.map((p, i) => (
              <button type="button" className={i === index ? 'is-active' : ''} aria-label={i + 1 + '. fotoğraf'} aria-current={i === index ? 'true' : undefined} onclick={() => onphoto(i)}>
                <img src={p.thumb || p.src} alt="" draggable="false" />
              </button>
            ))}
          </div>
        ) : null}
        <button type="button" className={'Viewer-info' + (panelOpen ? ' is-active' : '')} title={panelOpen ? 'Bilgileri gizle' : 'Bilgileri göster'} aria-label="Fotoğraf bilgileri" aria-pressed={panelOpen ? 'true' : 'false'} onclick={() => { panelOpen = !panelOpen; this.zoomTo(1); }}>
          {icon('fas fa-info')}
        </button>
      </div>
    );
  }

  /** Künyedeki ad; araç sayfası varsa bağlantı */
  name(field, value = field.value) {
    const types = { company: ['company'], plate: ['plate'], model: ['model'], place: ['place', 'city'] }[field.key] || [];
    const found = detailsOf(this.attrs.postId).items;
    const hit = types.map((t) => found.find((e) => e.type === t && (t !== 'model' || field.value.includes(e.name) || found.filter((x) => x.type === t).length === 1))).find(Boolean);
    if (!hit) return value;
    return this.link(hit.path, '', value, 'Tüm "' + hit.name + '" fotoğrafları' + (hit.count > 1 ? ' (' + hit.count + ' paylaşım)' : ''));
  }

  /** Mesajın içindeki künyeyle aynı düzen: solda firma | plaka ve model, sağda çekim yeri ve '26 biçiminde yıl */
  kunye(fields) {
    const of = (key) => fields.find((f) => f.key === key);
    const place = of('place');
    const dated = place && /^(.*?)\s*[/|]\s*(['’‘`]?\s?\d{2,4})$/.exec(place.value);
    const [company, plate] = [of('company'), of('plate')];
    const others = fields.filter((f) => f !== company && f !== plate && f !== place);
    const top = company || plate ? null : others.shift();

    return (
      <div className="Viewer-kunye">
        <span className="Viewer-icon">{icon(detailsOf(this.attrs.postId).truck ? 'fas fa-truck' : 'fas fa-bus')}</span>
        <div>
          <p className="Viewer-line">
            {company || top ? <strong>{this.name(company || top)}</strong> : null}
            {plate ? <span className={company ? 'is-second' : 'is-only'}>{this.name(plate)}</span> : null}
          </p>
          {others.map((f) => <p>{this.name(f)}</p>)}
        </div>
        {place ? (
          <div className="Viewer-place">
            <p className="Viewer-line">{this.name(place, dated ? dated[1] : place.value)}</p>
            {dated ? <p>{dated[2]}</p> : null}
          </div>
        ) : null}
      </div>
    );
  }

  similar() {
    const usable = detailsOf(this.attrs.postId).similar.filter((p) => !broken.has(p.image));
    if (usable.length < 3) return null;
    // Yarım sıra kalmasın: altı ya da üç
    const list = usable.slice(0, usable.length >= 6 ? 6 : 3);
    return (
      <section className="Viewer-similar">
        <h3>{isArchive() || isFullViewer() ? 'Benzer fotoğraflar' : 'BENZER FOTOĞRAFLAR'}</h3>
        <div>
          {list.map((p) => {
            const url = coverUrl(p.image, 320);
            const src = /[?&]w=/.test(url) ? url : url + (url.includes('?') ? '&' : '?') + 'w=320';
            return this.link(app.route('discussion.near', { id: p.discussion, near: p.number }), '', <img src={src} alt={p.title} onerror={() => broken.add(p.image)} />, p.title);
          })}
        </div>
      </section>
    );
  }

  /** Panelin altındaki düğme: Trivia varsa ona, yoksa konuya. Mesaj arkadaki sayfadaysa pencere kapanıp oraya kayar. */
  goButton(html) {
    const { topic, postId } = this.attrs;
    const trivia = hasTrivia(html);
    const here = postId && document.querySelector('.DiscussionPage .Post-body[data-post-id="' + postId + '"]');
    if (here) {
      if (!trivia) return null;
      return (
        <button
          type="button"
          className="Viewer-go"
          onclick={() => {
            this.attrs.onclose();
            const quote = here.querySelector('.Trivia') || here;
            quote.classList.remove('is-folded');
            const more = quote.querySelector('.Trivia-more');
            if (more) more.setAttribute('aria-label', 'Daralt');
            this.returnTo = null;
            setTimeout(() => quote.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250);
          }}
        >
          {icon('far fa-lightbulb')} Trivia’yı konuda oku
        </button>
      );
    }
    if (!topic) return null;
    return this.link(topic.href, 'Viewer-go', trivia ? [icon('far fa-lightbulb'), ' Trivia’yı konuda oku'] : 'Konuya git');
  }

  view() {
    const { author, topic, topics = [], html, photos, index, onclose, onstep, exif } = this.attrs;
    const photo = photos[index] || photos[0];
    const Download = window.FramioDownloadChoice;

    const splitKey = photo.src + '|' + (html || '').length;
    if (this.splitKey !== splitKey) {
      this.splitKey = splitKey;
      this.split = splitPost(html, [photo.thumb, photo.src, photo.original]);
    }
    const { fields } = this.split;
    const value = (key) => (fields.find((f) => f.key === key) || {}).value;
    const title = [value('company'), value('model')].filter(Boolean).join(' & ') || this.attrs.title;
    const arrow = (dir, label, name) => (
      <button type="button" className={'Viewer-arrow is-' + name} aria-label={label} onclick={(e) => { e.stopPropagation(); onstep(dir); }}>
        {icon('fas fa-chevron-' + (dir < 0 ? 'left' : 'right'))}
      </button>
    );

    return (
      <div
        className="Viewer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabindex="-1"
        onclick={(e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget) onclose();
        }}
      >
        {onstep ? arrow(-1, 'Önceki fotoğraf', 'prev') : null}
        <button type="button" className="Viewer-close" title="Kapat" aria-label="Kapat" onclick={onclose}>
          {icon('fas fa-times')}
        </button>
        <div className={'Viewer-box' + (panelOpen ? '' : ' is-alone')}>
          {this.stage(photo, title)}

          {panelOpen ? (
            <aside className="Viewer-side">
              <header className="Viewer-head">
                {author && author.name ? this.link(author.href, 'Viewer-author', author.avatar ? <img className="Avatar" src={author.avatar} alt="" /> : <span className="Avatar">{author.name.charAt(0).toLocaleUpperCase('tr-TR')}</span>) : null}
                <div className="Viewer-by">
                  {author && author.name ? this.link(author.href, '', author.name) : null}
                  {topic ? this.link(topic.href, 'is-topic', topic.title || 'Konuya git', [topic.title, ...topics.map((t) => t.title)].filter(Boolean).join(', ')) : null}
                </div>
                <div className="Viewer-tools">
                  {this.share(title)}
                  {Download && /^\d+$/.test(String(photo.id)) ? <div className="Viewer-download">{[<Download key={photo.id} imageId={photo.id} className="Viewer-tool" tooltip="Fotoğrafı indir" />]}</div> : null}
                  {photo.original ? (
                    <a className="Viewer-tool" href={photo.original} target="_blank" rel="noopener noreferrer" title="Tam boyutta aç" aria-label="Tam boyutta aç">
                      {icon('fas fa-expand')}
                    </a>
                  ) : null}
                </div>
              </header>

              <div className="Viewer-scroll">
                {fields.length ? (
                  <section>
                    {isFullViewer() ? null : <h3>{isArchive() ? 'Mesaj künyesi' : 'MESAJ KÜNYESİ'}</h3>}
                    {this.kunye(fields)}
                  </section>
                ) : <section><h2>{title}</h2></section>}
                <section className="Viewer-exif">
                  {isFullViewer() ? null : <h3>{isArchive() ? 'Çekim bilgileri' : 'FOTOĞRAF BİLGİLERİ (EXIF)'}</h3>}
                  <ExifCard exif={exif} />
                </section>
                {this.similar()}
              </div>
              {this.goButton(html)}
            </aside>
          ) : null}
        </div>
        {onstep ? arrow(1, 'Sonraki fotoğraf', 'next') : null}
      </div>
    );
  }
}
