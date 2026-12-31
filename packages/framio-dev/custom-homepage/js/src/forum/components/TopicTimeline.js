import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import ScrollListener from 'flarum/common/utils/ScrollListener';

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
/** Kaydırma durunca ayların ekranda kaldığı süre */
const AWAKE_MS = 1300;

const name = (key) => MONTHS[Number(key.slice(5)) - 1] + " '" + key.slice(2, 4);

/**
 * Tartışmanın zaman çizgisi (yeni tasarım; çekirdeğin kaydırma çubuğunun yerine geçer). Dururken yalnız çizgi, nokta ve
 * bulunulan yer görünür; aylar sayfa kayarken, üstüne gelince ya da nokta sürüklenirken belirir. Aya tıklayınca oraya gidilir.
 * Nokta sürüklenirken yanında o gönderinin fotoğrafı görünür (telefon rehberindeki harf gibi).
 *
 * Kaydırma sırasında yalnız konum değişir: sayfanın tamamı yeniden çizilmez, sayılar doğrudan yazılır (place).
 * attrs: stream (PostStreamState), discussion
 */
export default class TopicTimeline extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.months = [];
    this.photos = [];
    this.images = {};
    this.loading = 0;
    this.room = 0;
    this.scroll = new ScrollListener(() => {
      if (this.dragging) return;
      this.place();
      this.wake();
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
    // Yeni gönderi geldi ya da silindi
    if (this.loadedFor !== this.attrs.stream.count()) this.load();
    this.attrs.stream.loadPromise.then(() => this.element && this.place());
  }

  onremove(vnode) {
    super.onremove(vnode);
    this.scroll.stop();
    window.removeEventListener('resize', this.resize);
    clearTimeout(this.sleeping);
    this.warming = false;
  }

  /** Aylar kısa süreliğine görünür */
  wake() {
    if (!this.element) return;
    this.element.classList.add('is-awake');
    clearTimeout(this.sleeping);
    this.sleeping = setTimeout(() => this.element && this.element.classList.remove('is-awake'), AWAKE_MS);
  }

  load() {
    const { stream, discussion } = this.attrs;
    this.loadedFor = stream.count();
    if (this.loadedFor <= SHORT) return;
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
    const header = document.getElementById('header');
    const room = window.innerHeight - (header ? header.offsetHeight : 60) - 40 - (box.offsetHeight - list.offsetHeight) - 20;
    if (Math.abs(room - this.room) < 4) return false;
    this.room = room;
    return true;
  }

  /** @returns {{ rows: { label, from, n }[], height: number }} */
  layout() {
    const months = this.months;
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
    root.querySelector('.Timeline-now').textContent = at;
    const month = this.months.filter((x) => x.from < at).pop();
    root.querySelector('.Timeline-month').textContent = month ? name(month.month) : this.fallbackMonth(at);

    const list = root.querySelector('.Timeline-list');
    if (!list || !this.rows || !this.rows.length) return;
    const i = Math.max(0, this.rows.findIndex((r) => at <= r.from + r.n));
    const row = this.rows[i];
    const y = (i + 0.5 + (i < this.rows.length - 1 ? (at - 1 - row.from) / row.n : 0)) * this.height;
    list.style.setProperty('--at', y + 'px');
    list.querySelectorAll('.Timeline-row').forEach((el, k) => {
      el.classList.toggle('is-past', k < i);
      el.classList.toggle('is-current', k === i);
    });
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
      if (ok && this.dragging) this.preview(this.dragAt, true);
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
      if (!next && this.dragging) next = this.nearest(this.dragAt, NEAR * 2, (n) => this.photos[n - 1] && !this.images[n]);
      if (!next) return;
      this.fetch(next);
    }
  }

  /**
   * Sürüklenen noktanın yanındaki fotoğraf. Hızlı geçerken henüz inmemişse en yakın hazır fotoğraf kendi künyesiyle görünür;
   * nokta durunca tam o gönderinin fotoğrafı gelir.
   */
  preview(at, refresh = false) {
    const box = this.element && this.element.querySelector('.Timeline-preview');
    if (!box) return;
    if (!refresh) {
      clearTimeout(this.settling);
      this.settling = setTimeout(() => this.fetch(at), SETTLE_MS);
    }
    const shown = this.photos[at - 1] ? this.nearest(at, NEAR, (n) => this.images[n] && this.images[n].ready) : 0;
    box.classList.toggle('is-empty', !shown);
    if (!shown) return;

    const img = this.images[shown];
    if (box.firstChild !== img) {
      box.replaceChildren(img);
      const text = this.photos[shown - 1][1];
      if (text) {
        const line = document.createElement('span');
        line.textContent = text;
        box.append(line);
      }
    }
    // Kutu üst menünün altına ve ekranın dışına taşmasın
    const list = box.parentNode.getBoundingClientRect();
    const y = parseFloat(box.parentNode.style.getPropertyValue('--at')) || 0;
    const half = box.offsetHeight / 2;
    box.style.top = Math.max(half + 70 - list.top, Math.min(window.innerHeight - 12 - half - list.top, y)) + 'px';
  }

  /** Çizgideki yükseklikten gönderi */
  atY(y) {
    const i = Math.max(0, Math.min(this.rows.length - 1, Math.floor(y / this.height - 0.5)));
    const row = this.rows[i];
    const part = Math.max(0, Math.min(0.999, y / this.height - 0.5 - i));
    if (i === this.rows.length - 1) return this.attrs.stream.count();
    return Math.min(this.attrs.stream.count(), row.from + 1 + Math.floor(part * row.n));
  }

  drag(e) {
    e.redraw = false;
    if (e.button) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const list = handle.parentNode;
    let at = this.current();
    this.dragAt = at;
    this.dragging = true;
    this.warming = true;
    this.element.classList.add('is-dragging');
    this.preview(at);
    this.warm();
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const to = this.atY(ev.clientY - list.getBoundingClientRect().top);
      if (to === at) return;
      at = to;
      this.dragAt = at;
      this.place(at);
      this.preview(at);
    };
    const end = (ev) => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      this.dragging = false;
      clearTimeout(this.settling);
      this.warming = false;
      this.element.classList.remove('is-dragging');
      if (ev.type === 'pointerup') this.go(at);
      else this.place();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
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
    const long = count > SHORT && this.months.length > 0;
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
      <button type="button" className="Timeline-jump" onclick={run}>
        <i className={'icon fas fa-arrow-' + icon} aria-hidden="true"></i> {label}
      </button>
    );

    return (
      <section className={'Timeline' + (long ? '' : ' is-short')} aria-label="Konudaki yeriniz">
        {long ? null : here}
        {jump('İlk gönderi', 'up', () => stream.goToFirst())}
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
              if (!this.dragging) this.warming = false;
            }}
          >
            {rows.map((r) => {
              // Okunmamışlar konunun sonundadır; bu satıra düşen kadarı
              const fresh = Math.max(0, Math.min(r.n, r.from + r.n - (count - unread)));
              return (
                <button type="button" className={'Timeline-row' + (fresh ? ' has-unread' : '')} title={r.n + ' gönderi'} onclick={() => this.go((fresh ? r.from + r.n - fresh : r.from) + 1)}>
                  <span>{r.label}</span>
                  {fresh ? <em>{fresh} okunmamış</em> : null}
                </button>
              );
            })}
            <span
              className="Timeline-handle"
              role="slider"
              tabindex="0"
              aria-label="Gönderiler arasında gez"
              aria-valuemin="1"
              aria-valuemax={count}
              onpointerdown={(e) => this.drag(e)}
              onkeydown={(e) => this.key(e)}
            ></span>
            {here}
            <div className="Timeline-preview is-empty" aria-hidden="true"></div>
          </div>
        ) : null}
        {jump('Son gönderi', 'down', () => stream.goToLast())}
      </section>
    );
  }
}
