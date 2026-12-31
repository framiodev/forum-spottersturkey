import app from 'flarum/forum/app';
import { brand } from '../brand';
import ShareModal from '../components/ShareModal';
import * as E from './engine';
import * as T from './templates';
import { dropDraft, loadDraft, saveDraft } from './drafts';
import { errorText, isPast, say, whenLabel } from './util';

const { W, H } = E;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rad = (d) => (d * Math.PI) / 180;
const SNAP = 9;

/**
 * Hikâye stüdyosunun durumu ve davranışı (ekran: StudioView.js).
 * Fotoğraf listesi, hesaplar, Canva ve yetki StoryModal'dan (p) gelir.
 */
export default class Studio {
  constructor(p) {
    this.p = p;
    this.panel = 'Şablon';
    this.pop = null;
    this.zoom = 100;
    this.guides = true;
    this.safe = false;
    this.pages = [T.blank()];
    this.i = 0;
    this.sel = null;
    this.past = [];
    this.next = [];
    this.blobs = {};
    this.images = [...p.availableImages];
    this.rev = 0;
    this.assets = 0; // yüklenen görsel ve yazı tipi sayısı: şablon görüntüleri yalnız bunlar değişince yenilenir
    this.saved = '';
    this.exif = {};
    this.share = { off: [], ig: true, fb: true, site: true, when: '', open: false, busy: '', done: {} };
    this.untouched = true;
    const post = p.attrs.post;
    this.post = post && post.id && post.id() ? post : null;
    this.key = `${(app.session.user && app.session.user.id()) || 0}:${this.post ? this.post.id() : 'bos'}`;
    E.setFonts(p.availableFonts);
    this.readPost();
    this.mark();
  }

  /* ── Açılış ── */

  readPost() {
    const helper = { images: this.images, imageKey: ShareModal.prototype.imageKey };
    this.imageKey = helper.imageKey;
    const html = this.post ? this.post.contentHtml() || '' : '';
    this.kunye = html ? ShareModal.prototype.parsePhotoKunyes.call(helper, html) : {};
    const data = (this.post && this.post.attribute && this.post.attribute('photoData')) || {};
    this.media = {};
    Object.values(data).forEach((d) => ['path', 'thumb_path', 'original_path'].forEach((k) => { if (d && d[k]) this.media[this.imageKey(d[k])] = d; }));
    const u = this.post && this.post.user && this.post.user();
    this.author = u ? u.displayName() : app.session.user ? app.session.user.displayName() : '';
    const d = this.post && this.post.discussion && this.post.discussion();
    this.title = (d && d.title && d.title()) || '';
  }

  async start() {
    this.alive = true;
    this.stopAssets = E.onAssets(() => { this.rev++; this.assets++; this.paint(); clearTimeout(this.assetTimer); this.assetTimer = setTimeout(() => m.redraw(), 60); });
    this.onKey = (e) => this.key_(e);
    this.onDown = (e) => { if (this.pop && !e.target.closest('.St-pop, [data-pop]')) { this.pop = null; m.redraw(); } };
    this.onResize = () => { this.paint(); m.redraw(); };
    window.addEventListener('keydown', this.onKey, true);
    document.addEventListener('mousedown', this.onDown);
    window.addEventListener('resize', this.onResize);
    this.findLogo();
    E.loadFont('Exo 2');
    const draft = await loadDraft(this.key);
    if (!this.alive) return;
    if (draft && draft.pages && draft.pages.length) {
      Object.entries(draft.blobs || {}).forEach(([id, b]) => { this.blobs[id] = b; E.addLocal(id, b); });
      (draft.images || []).forEach((u) => { if (!this.images.includes(u)) this.images.push(u); });
      this.pages = draft.pages;
      this.i = Math.min(draft.i || 0, this.pages.length - 1);
      this.resumed = true;
      this.untouched = false;
      this.mark();
    }
    await this.prepare();
    this.booted = true;
    this.paint();
    m.redraw();
  }

  /** Fotoğraf varsa ve sayfa henüz boşsa ilk şablonla başlar */
  async prepare() {
    const lib = this.lib();
    await T.ready(lib);
    if (this.untouched && this.images.length && !this.page.els.length) {
      const made = T.make(T.TEMPLATES[0], this.lib());
      this.pages = [made];
      this.i = 0;
      this.mark();
    }
    this.readExif(this.lib().photos[0]);
    this.rev++;
  }

  stop() {
    this.alive = false;
    this.endEdit();
    window.removeEventListener('keydown', this.onKey, true);
    document.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('resize', this.onResize);
    if (this.stopAssets) this.stopAssets();
    cancelAnimationFrame(this.raf);
    clearTimeout(this.assetTimer);
    this.flush();
    E.stopVideos();
  }

  async findLogo() {
    const base = (app.forum.attribute('baseUrl') || '') + '/assets/backgrounds/logos/';
    for (const name of ['st_white_logo.png', 'st_black_logo.png', 'ua_white_logo.png', 'ua_black_logo.png']) {
      const r = await E.loadImage(base + name);
      if (r.img) { this.logo = base + name; break; }
    }
    if (!this.logo) this.logo = app.forum.attribute('logoUrl') || null;
    this.colorLogo = null;
    const red = base + 'st_red_logo.png';
    if ((await E.loadImage(red)).img) this.colorLogo = red;
    // Logosuz kurulan ilk sayfa logoyla yenilenir
    if (this.untouched && this.booted) { this.pages = [T.blank()]; await this.prepare(); this.paint(); }
    m.redraw();
  }

  /** O sayfanın ilk fotoğrafına göre bilgiler: firma, plaka, model, yer, çekim ayarları */
  lib() {
    const used = this.page.els.filter((e) => e.type === 'photo').map((e) => e.src);
    const photos = [...new Set([...used, ...this.images])];
    const src = photos[0];
    const lines = src ? String(this.kunye[this.imageKey(src)] || '').split('\n') : [];
    // Konunun başlığı yalnız bu gönderinin kendi fotoğraflarına yakışır
    const info = T.parseInfo(lines, this.p.availableImages.includes(src) ? this.title : '');
    const exif = this.exif[src] || this.exifOf(src) || {};
    const mine = src && this.p.availableImages.includes(src);
    const me = app.session.user ? app.session.user.displayName() : '';
    const author = mine || !src ? this.author : src.startsWith('local:') ? me : '';
    return { photos, info, exif, hasExif: Object.values(exif).some(Boolean), author, logo: this.logo };
  }

  exifOf(src) {
    const d = src && this.media[this.imageKey(src)];
    const x = d && d.exif_data;
    if (!x) return null;
    const make = String(x.make || '').trim();
    const model = String(x.model || '').trim();
    return {
      camera: model.toLowerCase().startsWith(make.split(' ')[0].toLowerCase()) ? model : [make, model].filter(Boolean).join(' '),
      lens: x.lens || '', shutter: x.exposure || x.shutter || '', aperture: x.aperture || '', iso: x.iso ? String(x.iso) : '', focal: x.focal || '',
    };
  }

  readExif(src) {
    if (!src || src.startsWith('local:') || this.exif[src] || this.exifOf(src)) return;
    this.exif[src] = {};
    fetch(app.forum.attribute('baseUrl') + '/get_exif.php?url=' + encodeURIComponent(src)).then((r) => r.json()).then((j) => { if (j && j.success && j.data) { this.exif[src] = j.data; m.redraw(); } }).catch(() => {});
  }

  /* ── Belge, geri al, taslak ── */

  get page() { return this.pages[this.i]; }
  get el() { return this.sel ? this.page.els.find((e) => e.id === this.sel) || null : null; }
  mark() { this.snap = JSON.stringify(this.pages); }

  /** Yapılan değişikliği geri alınabilir bir adım olarak yazar; aynı etiketli hızlı değişiklikler tek adımdır */
  commit(tag) {
    const now = JSON.stringify(this.pages);
    if (now === this.snap) return;
    const t = Date.now();
    if (!(tag && tag === this.tag && t - this.tagAt < 900)) { this.past.push([this.snap, this.i]); if (this.past.length > 80) this.past.shift(); }
    this.tag = tag;
    this.tagAt = t;
    this.next = [];
    this.snap = now;
    this.untouched = false;
    this.share.done = {};
    this.rev++;
    this.paint();
    this.save();
  }

  travel(from, to) {
    if (this.editing) this.endEdit();
    const step = from.pop();
    if (!step) return;
    to.push([this.snap, this.i]);
    this.snap = step[0];
    this.pages = JSON.parse(step[0]);
    this.i = clamp(step[1], 0, this.pages.length - 1);
    this.tag = null;
    if (!this.el) this.sel = null;
    this.share.done = {};
    this.rev++;
    this.paint();
    this.save();
  }
  undo() { this.travel(this.past, this.next); }
  redo() { this.travel(this.next, this.past); }

  save() {
    this.saved = 'wait';
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 700);
  }

  flush() {
    clearTimeout(this.saveTimer);
    if (this.saved !== 'wait') return Promise.resolve();
    const text = JSON.stringify([this.pages, this.images]);
    const blobs = {};
    Object.keys(this.blobs).forEach((id) => { if (text.includes(id)) blobs[id] = this.blobs[id]; });
    return saveDraft(this.key, { pages: E.clone(this.pages), i: this.i, images: this.images.slice(), blobs })
      .then(() => { this.saved = 'yes'; }, () => { this.saved = 'no'; }).then(() => m.redraw());
  }

  async restart() {
    if (!confirm('Bu taslak silinecek ve baştan başlayacaksınız. Devam edilsin mi?')) return;
    clearTimeout(this.saveTimer);
    this.saved = '';
    await dropDraft(this.key);
    this.images = [...this.p.availableImages];
    this.blobs = {};
    this.pages = [T.blank()];
    this.i = 0;
    this.sel = null;
    this.past = [];
    this.next = [];
    this.resumed = false;
    this.untouched = true;
    this.share.done = {};
    this.share.off = [];
    await this.prepare();
    this.mark();
    this.paint();
    m.redraw();
  }

  /* ── Çizim ── */

  paint() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      if (!this.alive || !this.canvas) return;
      E.draw(this.canvas, this.page, { skip: this.editing });
      this.follow();
      if (this.page.bg.type === 'video') this.paint();
    });
  }

  /** Seçim çerçevesini ögenin üstüne oturtur (sürüklerken sayfa yeniden çizilmeden) */
  follow() {
    const el = this.el;
    if (this.frame) {
      this.frame.hidden = !el || (el.hide && !this.editing);
      if (el) Object.assign(this.frame.style, { left: (el.x / W) * 100 + '%', top: (el.y / H) * 100 + '%', width: (el.w / W) * 100 + '%', height: (el.h / H) * 100 + '%', transform: el.rot ? `rotate(${el.rot}deg)` : '' });
    }
    if (this.area && el && this.editing === el.id) this.styleArea(el);
  }

  guide(v, h) {
    if (this.gx) { this.gx.hidden = v == null; if (v != null) this.gx.style.left = (v / W) * 100 + '%'; }
    if (this.gy) { this.gy.hidden = h == null; if (h != null) this.gy.style.top = (h / H) * 100 + '%'; }
  }

  point(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  }

  /** Basılı tutulan hareketi izler; bırakınca tek adım olarak kaydeder */
  gesture(e, move) {
    e.preventDefault();
    e.redraw = false;
    const step = (ev) => { ev.preventDefault(); move(this.point(ev), ev); this.paint(); };
    const end = () => {
      window.removeEventListener('pointermove', step);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      this.guide(null, null);
      const el = this.el;
      if (el) ['x', 'y', 'w', 'h', 'size'].forEach((k) => { if (el[k]) el[k] = Math.round(el[k]); });
      this.commit();
      m.redraw();
    };
    window.addEventListener('pointermove', step);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  press(e) {
    if (e.button) return;
    if (this.editing) { this.endEdit(); }
    const at = this.point(e);
    const el = E.hit(this.page, at.x, at.y);
    this.pop = null;
    if (!el) { this.select(null); m.redraw(); return; }
    this.select(el.id);
    m.redraw();
    this.drag(e, el, at);
  }

  drag(e, el, at) {
    if (el.lock) return;
    const from = { x: el.x, y: el.y };
    let started = false;
    this.gesture(e, (now, ev) => {
      if (!started && Math.hypot(now.x - at.x, now.y - at.y) < 6) return;
      started = true;
      el.x = from.x + now.x - at.x;
      el.y = from.y + now.y - at.y;
      if (ev.shiftKey) { if (Math.abs(now.x - at.x) > Math.abs(now.y - at.y)) el.y = from.y; else el.x = from.x; }
      if (this.guides && !ev.altKey) this.snapTo(el); else this.guide(null, null);
    });
  }

  snapTo(el) {
    const b = E.bounds(el);
    const xs = [W / 2, 0, W, 60, W - 60];
    const ys = [H / 2, E.SAFE.top, E.SAFE.bottom];
    this.page.els.forEach((o) => { if (o.id === el.id || o.hide) return; const q = E.bounds(o); xs.push(q.l, q.cx, q.r); ys.push(q.t, q.cy, q.b); });
    const near = (own, list) => { let best = null; own.forEach((v) => list.forEach((t) => { const d = t - v; if (Math.abs(d) < SNAP && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, t }; })); return best; };
    const nx = near([b.cx, b.l, b.r], xs);
    const ny = near([b.cy, b.t, b.b], ys);
    if (nx) el.x += nx.d;
    if (ny) el.y += ny.d;
    this.guide(nx && nx.t, ny && ny.t);
  }

  rotateFrom(e) {
    const el = this.el;
    if (!el || el.lock) return;
    e.stopPropagation();
    const cx = el.x + el.w / 2;
    const cy = el.y + el.h / 2;
    this.gesture(e, (now) => {
      let a = Math.round((Math.atan2(now.y - cy, now.x - cx) * 180) / Math.PI + 90);
      const near = Math.round(a / 45) * 45;
      if (Math.abs(a - near) < 4) a = near;
      el.rot = ((a + 540) % 360) - 180;
    });
  }

  /** dx,dy: tutulan kenar (-1, 0, 1). Köşe oranla büyütür, kenar yalnız o yönde uzatır; karşı taraf yerinde kalır */
  resizeFrom(e, dx, dy) {
    const el = this.el;
    if (!el || el.lock) return;
    e.stopPropagation();
    const o = { ...el };
    const cos = Math.cos(rad(o.rot || 0));
    const sin = Math.sin(rad(o.rot || 0));
    const out = (x, y) => [x * cos - y * sin, x * sin + y * cos];
    const [ax, ay] = out((-dx * o.w) / 2, (-dy * o.h) / 2);
    const anchor = { x: o.x + o.w / 2 + ax, y: o.y + o.h / 2 + ay };
    const size0 = Math.hypot(dx * o.w, dy * o.h);
    this.gesture(e, (now) => {
      const vx = now.x - anchor.x;
      const vy = now.y - anchor.y;
      const lx = vx * cos + vy * sin;
      const ly = -vx * sin + vy * cos;
      if (dx && dy) this.scale(el, o, Math.max(0.05, (lx * dx * o.w + ly * dy * o.h) / (size0 * size0)));
      else {
        if (dx) { el.w = clamp(lx * dx, 30, 2400); el.auto = false; }
        if (dy) el.h = clamp(ly * dy, 4, 2400);
        E.settle(el);
      }
      const [bx, by] = out((dx * el.w) / 2, (dy * el.h) / 2);
      el.x = anchor.x + bx - el.w / 2;
      el.y = anchor.y + by - el.h / 2;
    });
  }

  scale(el, o, f) {
    if (o.type === 'text') { const k = clamp(o.size * f, 12, 480) / o.size; el.size = o.size * k; el.w = o.w * k; if (o.auto) el.max = Math.max(960, el.w); }
    else {
      const k = clamp(o.w * f, o.type === 'shape' ? 20 : 80, 2400) / o.w;
      el.w = o.w * k; el.h = o.h * k;
      if (o.stroke) el.stroke = o.stroke * k;
    }
    E.settle(el);
  }

  /** Araç çubuğundaki − / + ve boyut kutusu: merkezi yerinde tutar */
  resizeTo(f) {
    const el = this.el;
    if (!el || el.lock) return;
    const cx = el.x + el.w / 2;
    const cy = el.y + el.h / 2;
    this.scale(el, { ...el }, f);
    ['w', 'h', 'size'].forEach((k) => { if (el[k]) el[k] = Math.round(el[k]); });
    E.settle(el);
    el.x = Math.round(cx - el.w / 2);
    el.y = Math.round(cy - el.h / 2);
    this.commit('boyut' + el.id);
  }

  /* ── Seçili öge ── */

  select(id) {
    if (this.editing && this.editing !== id) this.endEdit();
    this.sel = id;
    this.replacing = null;
    this.follow();
  }

  set(o, tag) {
    const el = this.el;
    if (!el) return;
    const top = el.type === 'text' ? el.y : null;
    Object.assign(el, o);
    E.settle(el);
    if (top != null) el.y = top;
    if (o.font) E.loadFont(o.font);
    this.commit(tag ? tag + el.id : null);
  }

  add(el, { edit } = {}) {
    this.page.els.push(el);
    this.select(el.id);
    this.commit();
    if (edit) this.edit();
    if (el.font) E.loadFont(el.font).then(() => { E.settle(el); this.paint(); });
  }

  remove() {
    const el = this.el;
    if (!el) return;
    if (el.lock) { say('error', 'Bu parça kilitli. Silmek için önce kilidini açın.'); return; }
    this.editing = null;
    this.page.els = this.page.els.filter((e) => e !== el);
    this.sel = null;
    this.commit();
  }

  duplicate(src = this.el) {
    if (!src) return;
    const el = { ...E.clone(src), id: E.uid(), x: src.x + 36, y: src.y + 36, lock: false };
    this.page.els.push(el);
    this.select(el.id);
    this.commit();
  }

  order(to) {
    const list = this.page.els;
    const at = list.indexOf(this.el);
    if (at < 0) return;
    const [el] = list.splice(at, 1);
    list.splice(to === 'front' ? list.length : to === 'back' ? 0 : clamp(at + to, 0, list.length), 0, el);
    this.commit();
  }

  moveLayer(id, before) {
    const list = this.page.els;
    const at = list.findIndex((e) => e.id === id);
    if (at < 0 || id === before) return;
    const [el] = list.splice(at, 1);
    const to = before ? list.findIndex((e) => e.id === before) + 1 : 0;
    list.splice(to, 0, el);
    this.commit();
  }

  align(how) {
    const el = this.el;
    if (!el || el.lock) return;
    const b = E.bounds(el);
    if (how === 'left') el.x += 60 - b.l;
    if (how === 'centerX') el.x += W / 2 - b.cx;
    if (how === 'right') el.x += W - 60 - b.r;
    if (how === 'top') el.y += E.SAFE.top - b.t;
    if (how === 'centerY') el.y += H / 2 - b.cy;
    if (how === 'bottom') el.y += E.SAFE.bottom - b.b;
    el.x = Math.round(el.x);
    el.y = Math.round(el.y);
    this.commit();
  }

  /* ── Yazıyı yerinde düzenleme ── */

  edit() {
    const el = this.el;
    if (!el || el.type !== 'text' || el.lock) return;
    this.editing = el.id;
    this.paint();
    m.redraw();
  }

  styleArea(el) {
    const k = this.canvas.getBoundingClientRect().width / W;
    const boxed = el.bg || el.border;
    const css = {
      font: `${el.italic ? 'italic ' : ''}${E.weightOf(el)} ${el.size * k}px/${el.lh || 1.15} "${el.font}","Exo 2",sans-serif`,
      'letter-spacing': (el.ls || 0) + 'em', color: el.color, 'text-align': el.align || 'left', 'text-transform': el.upper ? 'uppercase' : 'none', 'white-space': el.auto && el.w < (el.max || 960) ? 'pre' : 'pre-wrap',
      background: el.bg || 'transparent', padding: boxed ? `${Math.round(el.size * 0.28) * k}px ${Math.round(el.size * 0.5) * k}px` : '0px',
    };
    Object.keys(css).forEach((n) => this.area.style.setProperty(n, css[n], 'important'));
  }

  typed(v) {
    const el = this.el;
    if (!el) return;
    el.text = v;
    E.settle(el);
    this.paint();
  }

  endEdit() {
    if (!this.editing) return;
    const el = this.page.els.find((e) => e.id === this.editing);
    this.editing = null;
    this.area = null;
    if (el && !el.text.trim()) { this.page.els = this.page.els.filter((e) => e !== el); this.sel = null; }
    this.commit();
    this.paint();
  }

  /* ── Sayfalar ── */

  go(i) {
    this.endEdit();
    this.i = clamp(i, 0, this.pages.length - 1);
    this.sel = null;
    this.pop = null;
    this.replacing = null;
    this.readExif(this.lib().photos[0]);
    this.paint();
  }

  addPage() {
    this.endEdit();
    if (this.pages.length >= 10) { say('error', 'Bir tasarımda en çok 10 sayfa olabilir.'); return; }
    // Kullanılmamış bir fotoğraf varsa yeni sayfa onunla başlar
    const used = new Set(this.pages.flatMap((q) => q.els.filter((e) => e.type === 'photo').map((e) => e.src)));
    const fresh = this.images.find((u) => !used.has(u));
    const pg = T.blank();
    this.pages.splice(this.i + 1, 0, pg);
    this.i++;
    this.sel = null;
    if (fresh) E.loadImage(fresh).then(() => {
      if (this.page !== pg) return;
      pg.els = [T.makePhoto(pg, fresh)];
      const made = T.make(T.TEMPLATES[0], this.lib());
      this.pages[this.i] = { ...made, id: pg.id };
      this.commit();
      m.redraw();
    });
    else { this.panel = 'Şablon'; this.commit(); }
  }

  copyPage(i = this.i) {
    this.endEdit();
    if (this.pages.length >= 10) { say('error', 'Bir tasarımda en çok 10 sayfa olabilir.'); return; }
    const c = E.clone(this.pages[i]);
    c.id = E.uid();
    c.els.forEach((e) => { e.id = E.uid(); });
    this.pages.splice(i + 1, 0, c);
    this.i = i + 1;
    this.sel = null;
    this.commit();
  }

  removePage(i = this.i) {
    this.endEdit();
    if (this.pages.length < 2) return;
    this.pages.splice(i, 1);
    this.i = clamp(this.i >= i ? this.i - 1 : this.i, 0, this.pages.length - 1);
    this.sel = null;
    this.commit();
  }

  movePage(from, to) {
    if (from === to || from == null) return;
    this.endEdit();
    const cur = this.page;
    const [pg] = this.pages.splice(from, 1);
    this.pages.splice(to, 0, pg);
    this.i = this.pages.indexOf(cur);
    this.commit();
  }

  /* ── Panellerden gelenler ── */

  useTemplate(t) {
    this.endEdit();
    const pg = T.make(t, this.lib());
    pg.id = this.page.id;
    this.pages[this.i] = pg;
    this.sel = null;
    this.commit();
  }

  useLayout(rows) {
    if (T.applyLayout(this.page, rows, this.lib().photos)) { this.sel = null; this.commit(); }
  }

  bg(o, tag) { this.page.bg = o; this.commit(tag); }

  async usePhoto(src, at) {
    const r = await E.loadImage(src);
    if (!r.img) { E.retryImage(src); say('error', 'Fotoğraf yüklenemedi. Yeniden deneyin.'); m.redraw(); return; }
    const el = this.replacing && this.page.els.find((e) => e.id === this.replacing);
    if (el && !at) {
      const cx = el.x + el.w / 2;
      const cy = el.y + el.h / 2;
      const old = el.src;
      el.src = src;
      E.settle(el);
      el.x = Math.round(cx - el.w / 2);
      el.y = Math.round(cy - el.h / 2);
      if (this.page.bg.type === 'blur' && this.page.bg.src === old) this.page.bg.src = src;
      this.replacing = null;
      this.commit();
    } else if (this.untouched || !this.page.els.length) {
      this.page.els = [T.makePhoto(this.page, src)];
      this.useTemplate(T.TEMPLATES[0]);
    } else this.add(T.makePhoto(this.page, src, at));
    m.redraw();
  }

  addFiles(files, at) {
    const list = Array.from(files).filter((f) => /^image\/(jpeg|png|webp|avif)$/.test(f.type));
    if (!list.length) { say('error', 'JPG, PNG ya da WebP bir fotoğraf seçin.'); return; }
    const ids = list.map((f) => { const id = 'local:' + E.uid(); this.blobs[id] = f; E.addLocal(id, f); this.images.push(id); return id; });
    this.panel = 'Fotoğraf';
    this.usePhoto(ids[0], at);
  }

  addUrls(urls) {
    const fresh = urls.map((u) => this.p.getAbsoluteAssetUrl(u)).filter((u) => !this.images.includes(u));
    this.images.push(...fresh);
    if (fresh.length) this.usePhoto(fresh[0]);
  }

  /** Panelden sayfaya sürüklenen parça */
  dropPart(e) {
    const at = this.point(e);
    if (e.dataTransfer.files && e.dataTransfer.files.length) { this.addFiles(e.dataTransfer.files, this.page.els.length ? at : null); return; }
    const part = this.carried;
    this.carried = null;
    if (part) part(at);
  }

  /* ── Klavye ── */

  onTop() {
    const list = app.modal.modalList || [];
    return !list.length || list[list.length - 1].componentClass === this.p.constructor;
  }

  key_(e) {
    if (!this.onTop()) return;
    const typing = e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox';
    const done = () => { e.preventDefault(); e.stopPropagation(); m.redraw(); };
    if (e.key === 'Escape') {
      if (this.editing) { this.endEdit(); return done(); }
      if (this.preview) this.preview = null;
      else if (this.picking) this.picking = false;
      else if (this.pop) this.pop = null;
      else if (this.replacing) this.replacing = null;
      else if (this.sel) this.select(null);
      else { this.p.hide(); }
      return done();
    }
    if (typing || this.preview || this.picking) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLocaleLowerCase('en-US');
    if (mod && k === 'z') { if (e.shiftKey) this.redo(); else this.undo(); return done(); }
    if (mod && k === 'y') { this.redo(); return done(); }
    if (mod && k === 'v' && this.clip) { this.duplicate(this.clip); return done(); }
    const el = this.el;
    if (!el) return;
    if (mod && k === 'c') { this.clip = E.clone(el); return; }
    if (mod && k === 'd') { this.duplicate(); return done(); }
    if (mod || e.altKey) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { this.remove(); return done(); }
    if (e.key === 'Enter' && el.type === 'text' && !(e.target && e.target.closest('button'))) { this.edit(); return done(); }
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (move && !el.lock && !(e.target && e.target.type === 'range')) {
      const n = e.shiftKey ? 20 : 2;
      el.x += move[0] * n;
      el.y += move[1] * n;
      this.commit('ok' + el.id);
      done();
    }
  }

  /* ── İndirme ve paylaşma ── */

  name(i, ext) { return `${brand().handle}_hikaye_${this.pages.length > 1 ? i + 1 + '_' : ''}${Date.now()}.${ext}`; }

  give(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  }

  /** İndirilen hikâyeler yönetimdeki hikâye arşivine de kaydedilir */
  archive(blob, name) {
    const body = new FormData();
    body.append('file', blob, name);
    return app.request({ method: 'POST', url: app.forum.attribute('apiUrl') + '/framio/social-share/story-archive', body, serialize: (raw) => raw, errorHandler: () => {} });
  }

  async download(how) {
    this.endEdit();
    this.pop = null;
    this.share.busy = 'Hazırlanıyor';
    m.redraw();
    try {
      const list = how === 'all' ? this.pages.map((q, i) => i) : [this.i];
      for (const i of list) {
        let blob; let name;
        if (how === 'video') { const v = await E.record(this.pages[i]); blob = v.blob; name = this.name(i, v.ext); }
        else { const png = how === 'png'; blob = await E.toBlob(await E.render(this.pages[i]), png ? 'image/png' : 'image/jpeg', 0.95); name = this.name(i, png ? 'png' : 'jpg'); }
        this.give(blob, name);
        this.archive(blob, name).catch(() => {});
      }
      say('success', list.length > 1 ? `${list.length} sayfa indirildi.` : 'Hikâye indirildi.');
    } catch (e) { say('error', errorText(e, 'Hikâye indirilemedi. Yeniden deneyin.')); }
    this.share.busy = '';
    this.paint();
    m.redraw();
  }

  async copy() {
    this.endEdit();
    this.pop = null;
    try {
      const page = this.page;
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': E.render(page).then((c) => E.toBlob(c, 'image/png')) })]);
      say('success', 'Sayfa kopyalandı. İstediğiniz yere yapıştırabilirsiniz.');
    } catch (e) { say('error', errorText(e, 'Kopyalanamadı. İndirmeyi deneyin.')); }
    m.redraw();
  }

  account() { return this.p.accounts[this.p.selectedStoryAccountIndex]; }

  targets() {
    const a = this.p.canPublishMetaStory() ? this.account() : null;
    const s = this.share;
    return [
      { k: 'ig', name: 'Instagram hikâyesi', icon: 'fab fa-instagram', ok: !!(a && a.ig_id), on: s.ig },
      { k: 'fb', name: 'Facebook hikâyesi', icon: 'fab fa-facebook-f', ok: !!(a && (a.page_id || a.fb_page_id)), on: s.fb },
      // Sitedeki hikâye hemen yayınlanır; ileri tarihe bırakılamaz
      { k: 'site', name: 'Sitedeki hikâyeler', icon: 'fas fa-bus', ok: true, on: s.site && !s.when, note: s.when ? 'İleri tarihe planlanamıyor' : '24 saat görünür' },
    ].filter((t) => t.ok);
  }

  chosenPages() { return this.pages.filter((q) => !this.share.off.includes(q.id)); }

  /** Sayfaları sırayla paylaşır. Yarıda kalırsa yeniden denemede yalnız gitmeyenler gönderilir. */
  async publish() {
    const s = this.share;
    const to = this.targets().filter((t) => t.on);
    const pages = this.chosenPages();
    if (!to.length || !pages.length || s.busy || isPast(s.when)) return;
    this.endEdit();
    const api = app.forum.attribute('apiUrl');
    const a = this.account();
    const errors = [];
    const post = (o) => app.request({ method: 'POST', errorHandler: () => {}, ...o });
    for (const [n, pg] of pages.entries()) {
      if (to.every((t) => s.done[pg.id + t.k])) continue;
      s.busy = pages.length > 1 ? `${n + 1}. sayfa gönderiliyor` : 'Gönderiliyor';
      m.redraw();
      let canvas;
      try { canvas = await E.render(pg); } catch (e) { errors.push(`${n + 1}. sayfa: ${errorText(e, 'hazırlanamadı')}`); break; }
      let url = null;
      for (const t of to) {
        const id = pg.id + t.k;
        if (s.done[id]) continue;
        try {
          if (t.k === 'site') {
            const body = new FormData();
            body.append('image', await E.toBlob(canvas, 'image/webp', 0.9), 'story.webp');
            const head = pg.els.find((e) => e.type === 'text' && e.name === 'Başlık') || pg.els.find((e) => e.type === 'text');
            if (head) body.append('caption', head.text.replace(/\s+/g, ' ').trim().slice(0, 280));
            if (this.post) body.append('post_id', String(this.post.id()));
            await post({ url: api + '/framio/stories', body, serialize: (raw) => raw });
          } else {
            if (!url) {
              const up = await this.archive(await E.toBlob(canvas, 'image/jpeg', 0.95), 'story.jpg');
              if (!up || !up.url) throw new Error('Görsel sunucuya yüklenemedi.');
              url = this.p.getAbsoluteAssetUrl(up.url);
            }
            const body = t.k === 'ig' ? { action: 'post_story', ig_id: a.ig_id, image_url: url } : { action: 'fb_post_story', page_id: a.page_id || a.fb_page_id, image_url: url };
            if (s.when) body.scheduled_at = s.when.replace('T', ' ') + ':00';
            const res = await post({ url: api + '/framio/social-share/meta-business', body });
            if (!res || !res.success) throw new Error((res && res.error) || 'Ağ hikâyeyi kabul etmedi.');
          }
          s.done[id] = true;
        } catch (e) { errors.push(`${pages.length > 1 ? n + 1 + '. sayfa, ' : ''}${t.name}: ${errorText(e, 'gönderilemedi')}`); }
      }
      // Sıra bozulmasın diye ilk aksayan sayfada durur
      if (errors.length) break;
    }
    s.busy = '';
    if (to.some((t) => t.k === 'site') && pages.some((q) => s.done[q.id + 'site']) && this.p.attrs.onForumStoryPublished) this.p.attrs.onForumStoryPublished();
    if (errors.length) { say('error', errors.join(' ') + ' Paylaş’a yeniden basarsanız yalnız kalanlar gönderilir.'); m.redraw(); return; }
    say('success', s.when ? `Hikâye planlandı: ${whenLabel(s.when)}.` : pages.length > 1 ? `${pages.length} sayfa hikâyende paylaşıldı.` : 'Hikâyen paylaşıldı.');
    clearTimeout(this.saveTimer);
    this.saved = '';
    await dropDraft(this.key);
    this.p.hide();
  }

  /* ── Canva ── */

  async toCanva(what) {
    this.endEdit();
    try {
      if (what === 'page') this.p.selectedImage = (await E.render(this.page)).toDataURL('image/jpeg', 0.95);
      else { const ph = (this.el && this.el.type === 'photo' && this.el) || this.page.els.find((e) => e.type === 'photo'); this.p.selectedImage = ph ? E.displayUrl(ph.src) : this.images[0]; }
      this.p.customTitle = this.lib().info.title || this.title || '';
      await this.p.startCanvaDesign();
    } catch (e) { say('error', errorText(e, 'Canva açılamadı.')); }
    m.redraw();
  }

  async fromCanva(format) {
    this.p.canvaExportedImage = null;
    await this.p.exportCanvaDesign(format);
    const url = this.p.canvaExportedImage;
    if (!url || format !== 'png') { m.redraw(); return; }
    const r = await E.loadImage(url);
    if (!r.img) { say('error', 'Canva’daki tasarım alındı ama açılamadı. Yeniden deneyin.'); return; }
    this.pages.splice(this.i + 1, 0, { id: E.uid(), bg: { type: 'image', src: url, color: '#0e1116' }, els: [] });
    this.i++;
    this.sel = null;
    this.commit();
    m.redraw();
  }
}
