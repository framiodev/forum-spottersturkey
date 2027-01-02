import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import ScrollListener from 'flarum/common/utils/ScrollListener';
import { isSidePost } from '../utils/newDesign';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
/** Bu sayıya kadar gönderide ay listesi gereksiz: yalnız sayaç ve ilk/son gönderi */
const SHORT = 5;
const ROW = 28;
const MIN_ROW = 21;
/** Önizleme: aynı anda inen fotoğraf, konuya yayılmış ilk küme, tam fotoğraf inene kadar yerine geçebilecek en uzak komşu */
const PARALLEL = 6;
const SPREAD = 24;
const NEAR = 8;
/** Nokta bu kadar durursa tam o gönderinin fotoğrafı sıra beklemeden istenir */
const SETTLE_MS = 90;

const name = (key) => MONTHS[Number(key.slice(5)) - 1] + ' ' + key.slice(0, 4);

/**
 * Yazıyı yalnız değiştiyse ve var olan metin düğümünde değiştirir. textContent düğümü yeniden kurar; stillerdeki :has()
 * kuralları yüzünden bu, kaydırmanın her karesinde bütün sayfanın stilini yeniden hesaplatıyordu (kare başına ~50 ms).
 */
function write(el, text) {
  const value = String(text);
  const node = el.firstChild;
  if (node && node.nodeType === 3 && !node.nextSibling) {
    if (node.nodeValue !== value) node.nodeValue = value;
  } else if (el.textContent !== value) {
    el.textContent = value;
  }
}

/**
 * Tartışmanın zaman çizgisi (yeni tasarım; çekirdeğin kaydırma çubuğunun yerine geçer). Video ilerleme çubuğu gibi çalışır:
 * dururken ince çizgi, gelinen yere kadar kırmızı; her ay bir bölüm. Üstüne gelince kalınlaşır, noktası çıkar ve farenin
 * olduğu gönderinin fotoğrafı, künyesi ve ayı görünür. Neresine basılırsa oraya gider, basılı tutunca sürüklenir.
 *
 * Künye fotoğrafın yanındayken (isSidePost) ekranın altında yatay durur, öbür düzende yan sütunda dikey.
 * Kaydırma sırasında yalnız konum değişir: sayfanın tamamı yeniden çizilmez, sayılar doğrudan yazılır (place).
 * attrs: stream (PostStreamState), discussion
 */
export default class TopicTimeline extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.flat = isSidePost();
    this.months = [];
    this.photos = [];
    this.images = {};
    this.loading = 0;
    this.room = 0;
    this.scroll = new ScrollListener(() => {
      if (!this.dragging) this.place();
    });
    this.load();
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.resize = () => {
      if (this.measure()) m.redraw();
    };
    window.addEventListener('resize', this.resize);
    this.resize();
    setTimeout(() => this.scroll.start());
    this.attrs.stream.loadPromise.then(() => this.place());
  }

  onupdate(vnode) {
    super.onupdate(vnode);
    // Çubuk, aylar indikten sonra çizilir: genişliği o zaman ölçülür
    if (this.flat && !this.room && this.measure()) m.redraw();
    // Yeni gönderi geldi ya da silindi
    if (this.loadedFor !== this.attrs.stream.count()) this.load();
    this.attrs.stream.loadPromise.then(() => this.element && this.place());
  }

  onremove(vnode) {
    super.onremove(vnode);
    this.scroll.stop();
    window.removeEventListener('resize', this.resize);
    clearTimeout(this.settling);
    this.warming = false;
  }

  load() {
    const { stream, discussion } = this.attrs;
    this.loadedFor = stream.count();
    if (this.loadedFor <= (this.flat ? 1 : SHORT)) return;
    app
      .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/topic-months/' + discussion.id(), errorHandler: () => {} })
      .then((res) => {
        this.months = res.months || [];
        this.photos = res.photos || [];
        this.images = {};
        this.loading = 0;
        m.redraw();
      })
      .catch(() => {});
  }

  /** Ekranda kalan yer: satırlar önce sıkışır, yine sığmazsa komşu aylar birleşir. @returns değişti mi */
  measure() {
    const list = this.element && this.element.querySelector('.Timeline-list');
    const box = this.element && this.element.closest('ul');
    if (!list || !box) return false;
    if (this.flat) {
      if (Math.abs(list.clientWidth - this.room) < 2) return false;
      this.room = list.clientWidth;
      return true;
    }
    const header = document.getElementById('header');
    const room = window.innerHeight - (header ? header.offsetHeight : 60) - 40 - (box.offsetHeight - list.offsetHeight) - 20;
    if (Math.abs(room - this.room) < 4) return false;
    this.room = room;
    return true;
  }

  /** @returns {{ rows: { label, from, n }[], height: number }} */
  layout() {
    const months = this.months;
    // Yatay çubuk tek parçadır: ilerleme doğrudan gönderi sayısına göre
    if (this.flat) return { rows: [{ label: '', from: 0, n: Math.max(1, this.attrs.stream.count()) }], height: this.room || 1000 };
    if (!this.room || months.length * ROW <= this.room) return { rows: months.map((x) => ({ ...x, label: name(x.month) })), height: ROW };
    const fit = Math.max(4, Math.floor(this.room / MIN_ROW));
    if (months.length <= fit) return { rows: months.map((x) => ({ ...x, label: name(x.month) })), height: Math.floor(this.room / months.length) };
    const size = Math.ceil(months.length / fit);
    const rows = [];
    for (let i = 0; i < months.length; i += size) {
      const part = months.slice(i, i + size);
      const last = part[part.length - 1];
      rows.push({ label: part.length > 1 ? name(part[0].month) + ' – ' + name(last.month) : name(last.month), from: part[0].from, n: part.reduce((n, x) => n + x.n, 0) });
    }
    return { rows, height: Math.min(ROW, Math.floor(this.room / rows.length)) };
  }

  /**
   * Kaçıncı gönderi (1'den başlar): ekranın üst beşte birinden geçen, yani okunan gönderi. Çekirdeğin stream.index'i
   * üstte bir pikseli kalan gönderiyi de sayar ve bir geriden gelir.
   */
  current() {
    const { stream } = this.attrs;
    // Sürüklerken sayfa yeniden çizilirse nokta eski yerine dönmesin
    if (this.dragging) return this.dragAt;
    const items = stream.needsScroll ? [] : document.querySelectorAll('.PostStream-item[data-index]');
    if (items.length) {
      if (window.scrollY < 5) return 1;
      const last = items[items.length - 1];
      if (stream.viewingEnd() && last.getBoundingClientRect().bottom <= window.innerHeight) return stream.count();
      const header = document.getElementById('header');
      const line = (header ? header.offsetHeight : 60) + window.innerHeight * 0.2;
      let index = 0;
      for (const item of items) {
        if (item.getBoundingClientRect().top > line) break;
        index = Number(item.dataset.index);
      }
      return Math.min(stream.count(), index + 1);
    }
    return Math.max(1, Math.min(stream.count(), stream.sanitizeIndex(Math.max(1, stream.index))));
  }

  /** Noktayı, sayacı ve seçili ayı verilen gönderiye taşır */
  place(at = this.current()) {
    const root = this.element;
    if (!root) return;
    this.shown = at;
    write(root.querySelector('.Timeline-now'), at);
    const month = this.months.filter((x) => x.from < at).pop();
    write(root.querySelector('.Timeline-month'), month ? name(month.month) : this.fallbackMonth(at));

    const list = root.querySelector('.Timeline-list');
    if (!list || !this.rows || !this.rows.length) return;
    const i = Math.max(0, this.rows.findIndex((r) => at <= r.from + r.n));
    const row = this.rows[i];
    const y = (i + Math.min(1, (at - row.from) / row.n)) * this.height;
    list.style.setProperty('--at', y + 'px');
    const handle = list.querySelector('.Timeline-handle');
    handle.setAttribute('aria-valuenow', at);
    handle.setAttribute('aria-valuetext', at + '. gönderi, ' + (month ? name(month.month) : ''));
  }

  /** Kısa konuda ay listesi istenmez: tarih yüklü gönderiden okunur */
  fallbackMonth(at) {
    const id = this.attrs.discussion.postIds()[at - 1];
    const post = id && app.store.getById('posts', id);
    const date = post && post.createdAt && post.createdAt();
    return date ? MONTHS[date.getMonth()] + ' ' + date.getFullYear() : '';
  }

  go(at) {
    this.attrs.stream.goToIndex(at - 1);
    this.place(at);
  }

  /** Küçük fotoğrafı ister (bir kez); inince sürükleniyorsa önizleme tazelenir */
  fetch(at) {
    if (!this.photos[at - 1] || this.images[at]) return;
    const img = new Image();
    img.alt = '';
    img.draggable = false;
    this.images[at] = img;
    this.loading++;
    const done = (ok) => {
      if (this.images[at] !== img) return;
      this.loading--;
      img.ready = ok;
      if (ok && this.peek) this.preview(this.peek, true);
      this.warm();
    };
    img.onload = () => done(true);
    img.onerror = () => done(false);
    img.src = this.photos[at - 1][0];
  }

  /** Verilen gönderiye en yakın, koşula uyan gönderi (uzaklık sınırıyla); yoksa 0 */
  nearest(at, far, ok) {
    for (let d = 0; d <= far; d++) {
      if (at + d <= this.photos.length && ok(at + d)) return at + d;
      if (at - d > 0 && ok(at - d)) return at - d;
    }
    return 0;
  }

  /** Çizgiye gelindiğinde: önce konuya eşit yayılmış fotoğraflar; sürüklerken ayrıca bulunulan yerin yakınındakiler */
  warm() {
    const total = this.photos.length;
    while (this.warming && this.loading < PARALLEL) {
      const step = Math.max(1, total / SPREAD);
      let next = 0;
      for (let i = 0; i < SPREAD && !next; i++) {
        const at = this.nearest(Math.min(total, Math.floor(i * step + step / 2) + 1), Math.floor(step / 2), (n) => this.photos[n - 1]);
        if (at && !this.images[at]) next = at;
      }
      if (!next && this.peek) next = this.nearest(this.peek, NEAR * 2, (n) => this.photos[n - 1] && !this.images[n]);
      if (!next) return;
      this.fetch(next);
    }
  }

  /**
   * Farenin (ya da sürüklenen noktanın) yanındaki kutu: fotoğraf, künye, kaçıncı gönderi ve ay. Hızlı geçerken fotoğraf
   * henüz inmemişse en yakın hazır fotoğraf kendi künyesiyle görünür; durunca tam o gönderininki gelir.
   */
  preview(at, refresh = false) {
    const box = this.element && this.element.querySelector('.Timeline-preview');
    if (!box) return;
    this.peek = at;
    if (!refresh) {
      clearTimeout(this.settling);
      this.settling = setTimeout(() => this.fetch(at), SETTLE_MS);
    }
    const shown = this.photos[at - 1] ? this.nearest(at, NEAR, (n) => this.images[n] && this.images[n].ready) : 0;
    const parts = [];
    if (shown) {
      parts.push(this.images[shown]);
      const text = this.photos[shown - 1][1];
      if (text) parts.push(Object.assign(document.createElement('span'), { textContent: text }));
    }
    const month = this.months.filter((x) => x.from < at).pop();
    parts.push(Object.assign(document.createElement('small'), { textContent: at + '. gönderi' + (month ? ' · ' + name(month.month) : '') }));
    box.replaceChildren(...parts);

    // Kutu üst menünün altına ve ekranın dışına taşmasın
    const list = box.parentNode.getBoundingClientRect();
    if (this.flat) {
      const side = box.offsetWidth / 2;
      box.style.left = Math.max(side + 12, Math.min(list.width - side - 12, this.peekY || 0)) + 'px';
      return;
    }
    const half = box.offsetHeight / 2;
    box.style.top = Math.max(half + 70 - list.top, Math.min(window.innerHeight - 12 - half - list.top, this.peekY || 0)) + 'px';
  }

  /** Çizgideki yerden (dikeyde yükseklik, yatayda soldan uzaklık) gönderi */
  atY(y) {
    const i = Math.max(0, Math.min(this.rows.length - 1, Math.floor(y / this.height)));
    const row = this.rows[i];
    const part = Math.max(0, Math.min(1, y / this.height - i));
    return Math.max(1, Math.min(this.attrs.stream.count(), row.from + Math.max(1, Math.ceil(part * row.n))));
  }

  /** Çizginin üstünde gezinirken: gidilecek yere kadar soluk dolgu ve önizleme */
  hover(e) {
    e.redraw = false;
    if (this.dragging || e.pointerType === 'touch') return;
    this.point(e.currentTarget, e);
  }

  point(list, e) {
    const box = list.getBoundingClientRect();
    this.peekY = this.flat ? Math.max(0, Math.min(box.width, e.clientX - box.left)) : Math.max(0, Math.min(box.height, e.clientY - box.top));
    list.style.setProperty('--peek', this.peekY + 'px');
    const at = this.atY(this.peekY);
    this.preview(at);
    return at;
  }

  leave(list) {
    this.warming = false;
    this.peek = 0;
    clearTimeout(this.settling);
    list.style.setProperty('--peek', '0px');
  }

  /** Çizginin neresine basılırsa oradan başlar; bırakılınca o gönderiye gidilir */
  drag(e) {
    e.redraw = false;
    if (e.button) return;
    e.preventDefault();
    const list = e.currentTarget;
    this.dragging = true;
    this.warming = true;
    this.element.classList.add('is-dragging');
    list.setPointerCapture(e.pointerId);
    const move = (ev) => {
      this.dragAt = this.point(list, ev);
      this.place(this.dragAt);
    };
    move(e);
    this.warm();
    const end = (ev) => {
      list.removeEventListener('pointermove', move);
      list.removeEventListener('pointerup', end);
      list.removeEventListener('pointercancel', end);
      this.dragging = false;
      this.element.classList.remove('is-dragging');
      if (!list.matches(':hover')) this.leave(list);
      if (ev.type === 'pointerup') this.go(this.dragAt);
      else this.place();
    };
    list.addEventListener('pointermove', move);
    list.addEventListener('pointerup', end);
    list.addEventListener('pointercancel', end);
  }

  key(e) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 10, PageUp: -10 }[e.key];
    const count = this.attrs.stream.count();
    const to = e.key === 'Home' ? 1 : e.key === 'End' ? count : step ? Math.max(1, Math.min(count, this.current() + step)) : 0;
    if (!to) {
      e.redraw = false;
      return;
    }
    e.preventDefault();
    this.go(to);
  }

  view() {
    const { stream, discussion } = this.attrs;
    const count = stream.count();
    const unread = app.session.user ? Math.min(count, discussion.unreadCount() || 0) : 0;
    const long = count > (this.flat ? 1 : SHORT) && this.months.length > 0;
    const { rows, height } = this.layout();
    this.rows = rows;
    this.height = height;

    const here = (
      <div className="Timeline-here">
        <strong>
          <span className="Timeline-now">{this.shown || Math.max(1, Math.min(count, Math.floor(stream.index) || 1))}</span> <small>/ {count} gönderi</small>
        </strong>
        <span className="Timeline-month"></span>
      </div>
    );
    const jump = (label, icon, run) => (
      <button type="button" className="Timeline-jump" title={label} onclick={run}>
        <i className={'icon fas fa-' + icon} aria-hidden="true"></i> <span>{label}</span>
      </button>
    );

    return (
      <section className={'Timeline' + (long ? '' : ' is-short') + (this.flat ? ' is-flat' : '')} aria-label="Konudaki yeriniz">
        {long && !this.flat ? null : here}
        {jump('İlk gönderi', this.flat ? 'step-backward' : 'arrow-up', () => stream.goToFirst())}
        {long ? (
          <div
            className="Timeline-list"
            style={{ '--row': height + 'px' }}
            onpointerenter={(e) => {
              e.redraw = false;
              this.warming = true;
              this.warm();
            }}
            onpointerleave={(e) => {
              e.redraw = false;
              if (!this.dragging) this.leave(e.currentTarget);
            }}
            onpointermove={(e) => this.hover(e)}
            onpointerdown={(e) => this.drag(e)}
          >
            {rows.map((r, i) => {
              // Okunmamışlar konunun sonundadır; bu bölüme düşen kadarı
              const fresh = Math.max(0, Math.min(r.n, r.from + r.n - (count - unread)));
              return (
                <div className="Timeline-row" style={{ '--i': i }}>
                  {fresh ? <em>{fresh} okunmamış</em> : null}
                </div>
              );
            })}
            <span
              className="Timeline-handle"
              role="slider"
              tabindex="0"
              aria-label="Gönderiler arasında gez"
              aria-valuemin="1"
              aria-valuemax={count}
              onkeydown={(e) => this.key(e)}
            ></span>
            {this.flat ? null : here}
            <div className="Timeline-preview" aria-hidden="true"></div>
          </div>
        ) : null}
        {jump('Son gönderi', this.flat ? 'step-forward' : 'arrow-down', () => stream.goToLast())}
      </section>
    );
  }
}
