import app from 'flarum/forum/app';
import deskView from './DeskView';
import { errorText, fold, get, api, infoText, kunyeLines, kunyeTitle, parseKunye, say } from './util';

const flag = (name, fallback) => { const v = app.forum.attribute(name); return v === undefined || v === null ? fallback : !!v; };
const portfolio = (n) => /portfolyo/i.test((n.url || '') + ' ' + (n.name || ''));
const FIELDS = ['company', 'plate', 'brand', 'model', 'location', 'year'];

/** Portfolyo kategorileri alınamazsa */
const CATEGORIES = [['otobussetra', 'Setra'], ['otobusmercedesbenz', 'Mercedes-Benz'], ['otobusman', 'MAN'], ['otobusneoplan', 'Neoplan'], ['temsa', 'TEMSA'], ['diger-markalar', 'Diğer Markalar'], ['otobus', 'Otobüs'], ['cekici-tir', 'Çekici / Tır'], ['kamyon', 'Kamyon']]
  .map(([slug, name]) => ({ id: slug, slug, name }));

/**
 * Ağa aktarma ekranının (yeni tasarım) durumu ve istekleri. Ekran DeskView.js'tedir.
 * modal: CrosspostModal; attrs'ı aynıdır (post/discussion ya da ertelenmiş mod).
 */
export default class Desk {
  constructor(modal) {
    this.modal = modal;
    this.attrs = modal.attrs;
    this.deferred = !!this.attrs.deferred;
    this.loading = true;
    this.failed = '';
    this.nodes = [];
    this.st = {};
    this.sites = {};
    this.wms = {};
    this.cats = {};
    this.photos = [];
    this.parts = [];
    this.off = {};
    this.title = '';
    this.desc = '';
    this.when = { h: 0, at: '' };
    this.draftUnmatched = false;
    this.active = 0;
    this.view = 'photo';
    this.edit = null;
    this.open = null;
    this.all = true;
    this.ratios = {};
    this.missing = {};
    this.run = null;
    this.touched = false;
    this.load();
  }

  /* ── Açılış ── */

  discussion() {
    const { discussion, post } = this.attrs;
    return discussion || (post && post.discussion && post.discussion()) || null;
  }

  load() {
    this.loading = true;
    this.failed = '';
    const d = this.discussion();
    const nodes = get('/framio/crosspost/nodes', d && d.id() ? { discussion_id: d.id() } : {});
    const source = this.deferred ? Promise.resolve(null) : get('/framio/crosspost/compose', this.attrs.post ? { post_id: this.attrs.post.id() } : { discussion_id: d.id() });
    Promise.all([nodes, source])
      .then(([n, src]) => {
        this.nodes = n.nodes || [];
        this.readSource(src);
        this.initNodes(src);
        this.restore();
        this.ready();
      })
      .catch((e) => { this.failed = errorText(e, 'İçerik alınamadı.'); })
      .then(() => { this.loading = false; m.redraw(); });
  }

  readSource(src) {
    const d = this.discussion();
    if (src) {
      this.postId = src.post_id;
      this.author = src.author;
      src.parts.forEach((part) => {
        if (part.type === 'text') return this.parts.push(part);
        const group = this.parts.length;
        const kunye = parseKunye(part.kunye);
        const keys = part.images.map((x, i) => {
          const key = x.id ? String(x.id) : `u${group}_${i}`;
          this.photos.push({ ...x, key, group, kunye });
          if (x.width && x.height) this.ratios[key] = x.width / x.height;
          return key;
        });
        this.parts.push({ type: 'photos', group, keys });
      });
    } else {
      // Henüz yayımlanmadı: künye yükleme ekranından gelir, aynı künyeli ardışık fotoğraflar tek öbektir
      const me = app.session.user;
      this.author = me ? me.username() : '';
      const texts = this.attrs.previewKunye || [];
      let last = null;
      (this.attrs.previewImages || []).forEach((url, i) => {
        const text = String(texts[i] || '');
        if (!last || last.text !== text) {
          last = { type: 'photos', group: this.parts.length, keys: [], text, kunye: parseKunye(text.split('\n').map((l) => l.replace(/^\s*[-*•]\s*/, '').replace(/\*\*/g, '').trim()).filter((l) => l && !/^\[\/?framio-kunye/i.test(l))) };
          this.parts.push(last);
        }
        const key = 'i' + i;
        last.keys.push(key);
        this.photos.push({ key, index: i, id: 0, url, thumb: url, original: url, exif: {}, music: null, group: last.group, kunye: last.kunye });
      });
    }
    const first = this.photos[0];
    this.title = (first && kunyeTitle(first.kunye)) || (src && src.title) || (d ? d.title() : '');
  }

  initNodes(src) {
    const reply = this.deferred ? !!this.attrs.isReply : !!(this.attrs.post && this.attrs.post.number() > 1);
    const mapped = this.nodes.some((n) => n.mapped && n.mapped.url);
    this.nodes.forEach((n) => {
      n.portfolio = portfolio(n);
      const to = !n.portfolio && n.mapped && n.mapped.url ? { url: n.mapped.url, title: n.mapped.title || 'Eşleşen konu' } : null;
      this.st[n.id] = {
        // Konunun karşılığı tanımlıysa yalnız o siteler açık gelir
        on: mapped ? !!to : true,
        mode: to || reply ? 'reply' : 'new',
        disc: to,
        tag: n.default_tag_slug || '',
        user: { username: this.author || '' },
        kind: '', wm: {}, custom: null,
        k: {}, music: {}, gps: {}, exif: {},
        title: null, desc: null, info: '', photographer: '', solo: false,
      };
    });
  }

  /** Yükleme sırasında daha önce kaydedilmiş seçim */
  restore() {
    const p = this.attrs.initialPayload;
    if (!p) return;
    if (p._desk) {
      const s = JSON.parse(p._desk);
      this.nodes.forEach((n) => { if (s.st[n.id]) this.st[n.id] = s.st[n.id]; });
      Object.assign(this, { title: s.title, desc: s.desc, when: s.when, draftUnmatched: s.draftUnmatched, off: s.off, all: s.all });
      if (s.order) {
        this.reordered = true;
        const rank = (x) => s.order.indexOf(x.key);
        this.photos.sort((a, b) => rank(a) - rank(b));
        this.parts.forEach((part) => { if (part.keys) part.keys = this.photos.filter((x) => x.group === part.group).map((x) => x.key); });
      }
      return;
    }
    // Eski pencereden kalan seçim
    this.nodes.forEach((n) => {
      const st = this.st[n.id];
      st.on = (p.target_nodes || []).map(String).includes(String(n.id));
      const url = (p.target_discussion_urls || {})[n.id];
      if (url) Object.assign(st, { mode: 'reply', disc: { url, title: 'Seçtiğiniz konu' } });
      if ((p.target_tags || {})[n.id]) st.tag = p.target_tags[n.id];
    });
    if (p.custom_title) this.title = p.custom_title;
    if (p.custom_description) this.desc = p.custom_description;
    this.when.h = Number(p.delay_hours) || 0;
  }

  ready() {
    this.nodes.forEach((n) => { if (this.st[n.id].on) this.loadNode(n); });
    const first = this.chosen()[0];
    this.view = first ? first.id : 'photo';
  }

  loadNode(n) {
    const params = { node_id: n.id };
    if (!this.sites[n.id]) {
      this.sites[n.id] = { loading: true, tags: [], brands: {} };
      if (n.portfolio) this.sites[n.id] = { title: n.name, tags: [], brands: {} };
      else {
        get('/framio/crosspost/target-data', { ...params, action: 'site' })
          .then((x) => { this.sites[n.id] = x; })
          .catch(() => { this.sites[n.id] = { failed: true, tags: [], brands: {} }; })
          .then(() => m.redraw());
        this.loadAvatar(n);
      }
    }
    if (n.portfolio && !this.cats[n.id]) {
      this.cats[n.id] = [];
      get('/framio/crosspost/target-data', { ...params, action: 'categories' })
        .then((x) => { this.cats[n.id] = (x.categories || []).length ? x.categories : CATEGORIES; })
        .catch(() => { this.cats[n.id] = CATEGORIES; })
        .then(() => { this.guessCategory(n); m.redraw(); });
    }
    if (!this.wms[n.id]) this.loadWms(n);
  }

  loadWms(n) {
    this.wms[n.id] = { loading: true, list: [] };
    const token = (this.wms[n.id].token = {});
    get('/framio/crosspost/target-data', { action: 'watermarks', node_id: n.id, username: this.st[n.id].user.username })
      .then((x) => {
        const mode = x.mode || 'hybrid';
        return (x.watermarks || []).filter((w) => (w.is_personal ? mode !== 'templates' : mode !== 'personal'));
      })
      .catch(() => null)
      .then((list) => { if (this.wms[n.id].token === token) { this.wms[n.id] = { list: list || [], failed: !list }; m.redraw(); } });
  }

  loadAvatar(n) {
    const user = this.st[n.id].user;
    if (!user.username || user.avatar) return;
    get('/framio/crosspost/target-data', { action: 'users', node_id: n.id, q: user.username })
      .then((x) => { const hit = (x.users || []).find((u) => fold(u.username) === fold(user.username)); if (hit) user.avatar = hit.avatar_url; m.redraw(); })
      .catch(() => {});
  }

  guessCategory(n) {
    const st = this.st[n.id];
    if (st.tag && this.cats[n.id].some((c) => c.slug === st.tag)) return;
    const brand = fold(this.photos[0] ? this.photos[0].kunye.brand : '').replace(/[^a-z0-9]/g, '');
    const hit = brand && this.cats[n.id].find((c) => fold(c.name + c.slug).replace(/[^a-z0-9]/g, '').includes(brand));
    if (hit) st.tag = hit.slug;
  }

  /* ── Okuma ── */

  node(id) { return this.nodes.find((n) => n.id === id); }
  chosen() { return this.nodes.filter((n) => this.st[n.id].on); }
  included() { return this.photos.filter((x) => !this.off[x.key]); }
  photo() { return this.photos[Math.min(this.active, this.photos.length - 1)]; }
  /** Fotoğrafın altındaki imzanın ait olduğu site */
  signNode() { return this.node(this.edit) || this.node(this.view) || this.node(this.lastNode) || this.chosen()[0]; }

  kunye(n, x) { return (n && this.st[n.id].k[x.key]) || x.kunye; }
  siblings(n, x) { return this.st[n.id].solo ? [x] : this.photos.filter((y) => y.group === x.group); }
  changed(n, x, f) { return this.kunye(n, x)[f] !== x.kunye[f]; }

  setKunye(n, x, f, value) {
    this.touched = true;
    this.siblings(n, x).forEach((y) => {
      const k = { ...this.kunye(n, y), [f]: value };
      this.st[n.id].k[y.key] = k;
      if (FIELDS.every((g) => k[g] === y.kunye[g])) delete this.st[n.id].k[y.key];
    });
  }

  /** Müzik / konum / çekim bilgisi: siteye özel değer yoksa fotoğrafınki */
  extra(n, x, name) {
    const own = this.st[n.id][name];
    if (x.key in own) return own[x.key];
    if (name === 'music') return x.music;
    if (name === 'exif') return x.exif || {};
    const e = x.exif || {};
    return e.lat && e.lon ? { lat: e.lat, lon: e.lon } : null;
  }

  setExtra(n, x, name, value) {
    this.touched = true;
    // Çekim bilgisi her fotoğrafta farklıdır; müzik ve konum aynı künyedeki fotoğraflara birlikte işlenir
    (name === 'exif' ? [x] : this.siblings(n, x)).forEach((y) => { this.st[n.id][name][y.key] = value; });
  }

  reset(n) {
    const st = this.st[n.id];
    Object.assign(st, { k: {}, music: {}, gps: {}, exif: {}, title: null, desc: null, info: '', photographer: '', solo: false });
  }

  isEdited(n) {
    const st = this.st[n.id];
    return ['k', 'music', 'gps', 'exif'].some((g) => Object.keys(st[g]).length) || st.title !== null || st.desc !== null || !!st.info || !!st.photographer;
  }

  titleFor(n) { const t = this.st[n.id].title; return t === null ? this.title : t; }
  descFor(n) { const t = this.st[n.id].desc; return t === null ? this.desc : t; }

  /* ── İmza ── */

  portrait(x) { return (this.ratios[x.key] || 1.5) < 1; }

  signs(n, x) {
    const data = this.wms[n.id] || { list: [] };
    const target = flag('framioCrosspostWmAllowTargetSite', true);
    const list = [];
    if (flag('framioCrosspostWmAllowKeepSource', true)) list.push({ kind: 'keep_source', name: 'Buradaki imza' });
    if (target) {
      const fit = data.list.filter((w) => w.type === 'other' || w.type === (this.portrait(x) ? 'portrait' : 'landscape'));
      fit.sort((a, b) => (b.is_personal ? 1 : 0) - (a.is_personal ? 1 : 0));
      fit.forEach((w) => list.push({ kind: 'target_site', wm: w, name: w.is_personal || (w.folder && fold(w.folder) === fold(this.st[n.id].user.username)) ? 'Kişisel imza' : w.label || w.name }));
      if (!fit.length) list.push({ kind: 'target_site', wm: null, name: data.loading ? 'İmzalar geliyor' : data.failed ? 'İmzalar alınamadı' : data.list.length ? `${this.portrait(x) ? 'Dikey' : 'Yatay'} imza yok, imzasız gider` : 'İmza yok, imzasız gider' });
    }
    if (flag('framioCrosspostWmAllowNoWatermark', false)) list.push({ kind: 'no_watermark', name: 'İmzasız' });
    if (flag('framioCrosspostWmAllowCustomUpload', false)) list.push({ kind: 'custom', name: this.st[n.id].custom ? this.st[n.id].custom.name : 'İmza yükle' });
    return list.length ? list : [{ kind: 'keep_source', name: 'Buradaki imza' }];
  }

  sign(n, x) {
    const st = this.st[n.id];
    const list = this.signs(n, x);
    const kind = st.kind || app.forum.attribute('framioCrosspostWmDefaultMode') || 'keep_source';
    const same = list.filter((s) => s.kind === kind);
    return same.find((s) => s.wm && s.wm.id === st.wm[x.key]) || same[0] || list[0];
  }

  stepSign(dir) {
    const n = this.signNode();
    const x = this.photo();
    const list = this.signs(n, x);
    const cur = this.sign(n, x);
    const i = list.findIndex((s) => s.kind === cur.kind && (s.wm || {}).id === (cur.wm || {}).id);
    const next = list[(i + dir + list.length) % list.length];
    const st = this.st[n.id];
    this.touched = true;
    st.kind = next.kind;
    if (!next.wm) return;
    (this.all ? this.photos.filter((y) => this.portrait(y) === this.portrait(x)) : [x]).forEach((y) => { st.wm[y.key] = next.wm.id; });
  }

  uploadSign(file) {
    const n = this.signNode();
    if (!file || !n) return;
    const r = new FileReader();
    r.onload = () => { Object.assign(this.st[n.id], { kind: 'custom', custom: { name: file.name, data: r.result } }); this.touched = true; m.redraw(); };
    r.readAsDataURL(file);
  }

  /** Ekranda gösterilecek görsel ve üstüne binecek imza */
  picture(n, x) {
    const s = n ? this.sign(n, x) : { kind: 'keep_source' };
    if (s.kind === 'keep_source' || !x.original || this.missing[x.key]) return { src: x.url, mark: null };
    const mark = s.kind === 'target_site' ? s.wm && s.wm.url : s.kind === 'custom' ? this.st[n.id].custom && this.st[n.id].custom.data : null;
    return { src: x.original, mark, strip: s.kind === 'custom' || undefined, center: !!(s.wm && /orta/i.test(s.wm.filename || s.wm.url)) };
  }

  /* ── Değiştirme ── */

  toggle(n) {
    const st = this.st[n.id];
    st.on = !st.on;
    this.touched = true;
    if (st.on) { this.loadNode(n); this.show(n.id); } else if (this.view === n.id) this.show(this.chosen()[0] ? this.chosen()[0].id : 'photo');
  }

  show(id) {
    if (id !== 'photo') this.lastNode = id;
    this.view = id;
  }

  startEdit(n) {
    this.edit = n.id;
    this.open = null;
    this.loadNode(n);
    this.show(n.id);
    this.lastNode = n.id;
  }

  /** Forumda fotoğraflar künyeleriyle durduğu için sıra aynı öbekte değişir */
  move(from, to) {
    const a = this.photos[from];
    const b = this.photos[to];
    if (!a || !b || from === to || a.group !== b.group) return;
    this.photos.splice(to, 0, this.photos.splice(from, 1)[0]);
    this.active = to;
    const part = this.parts.find((p) => p.type === 'photos' && p.group === a.group);
    part.keys = this.photos.filter((x) => x.group === a.group).map((x) => x.key);
    this.reordered = true;
    this.touched = true;
  }

  search(kind, n, q, wait = 350) {
    const s = (this.found = this.found && this.found.kind === kind && this.found.node === n.id ? this.found : { kind, node: n.id, list: [] });
    s.q = q;
    clearTimeout(this.timer);
    const token = (s.token = {});
    s.loading = true;
    this.timer = setTimeout(() => {
      get('/framio/crosspost/target-data', { action: kind, node_id: n.id, q: q.trim() })
        .then((x) => { if (s.token === token) { s.list = x[kind] || []; s.failed = !!x.error; } })
        .catch(() => { if (s.token === token) { s.list = []; s.failed = true; } })
        .then(() => { if (s.token === token) { s.loading = false; m.redraw(); } });
    }, wait);
  }

  setUser(n, u) {
    this.st[n.id].user = { username: u.username, id: u.id, avatar: u.avatar_url, name: u.display_name };
    this.st[n.id].wm = {};
    this.touched = true;
    this.open = null;
    this.loadWms(n);
  }

  /** Müzik ve konum, yükleme ekranındaki pencereyle seçilir */
  customize(n, x, tab) {
    let Modal = null;
    try { const mod = window.flarum.reg.get('framio-upload-exif', 'forum/components/CustomizePostModal'); Modal = mod && (mod.default || mod); } catch (e) {}
    if (!Modal) return say('error', 'Müzik ve konum için Upload & EXIF eklentisi gerekiyor.');
    const music = this.extra(n, x, 'music');
    const gps = this.extra(n, x, 'gps');
    app.modal.show(Modal, {
      initialTab: tab,
      music,
      gps,
      initialLocationText: this.kunye(n, x).location,
      onback: () => app.modal.close(),
      onconfirm: (data) => {
        const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
        if (data.music !== undefined && !same(data.music, music)) this.setExtra(n, x, 'music', data.music);
        if (data.gps !== undefined && !same(data.gps, gps)) this.setExtra(n, x, 'gps', data.gps);
        app.modal.close();
      },
    }, true);
  }

  /* ── Gönderme ── */

  problem() {
    if (!this.nodes.length) return 'Bağlı site yok';
    if (!this.chosen().length) return 'En az bir site seçin';
    if (this.photos.length && !this.included().length) return 'En az bir fotoğraf seçin';
    if (this.when.at) {
      const t = new Date(this.when.at).getTime();
      if (t <= Date.now()) return 'Seçtiğiniz saat geçti';
      if (t > Date.now() + 168 * 3600000) return 'En fazla 1 hafta sonrası seçilebilir';
    }
    return '';
  }

  override(n) {
    const st = this.st[n.id];
    const list = this.included();
    const images = {};
    let id = null;
    let kind = '';
    list.forEach((x) => {
      const s = this.sign(n, x);
      const o = {};
      kind = kind || s.kind;
      if (s.wm) { o.wm = s.wm.id; id = id || s.wm.id; }
      if (st.k[x.key]) o.kunye = kunyeLines(st.k[x.key]);
      ['music', 'gps', 'exif'].forEach((g) => { if (x.key in st[g]) o[g] = st[g][x.key]; });
      if (Object.keys(o).length) images[x.id || x.key] = o;
    });
    const out = {
      title: this.titleFor(n),
      auto_match_discussion: st.mode === 'reply',
      watermark: { mode: kind || 'keep_source', id, custom: kind === 'custom' && st.custom ? st.custom.data : null },
      images,
    };
    if (n.portfolio) {
      const x = list[0];
      out.description = this.descFor(n);
      if (st.photographer) out.photographer_name = st.photographer;
      if (x && this.changed(n, x, 'location')) out.location_name = this.kunye(n, x).location;
      const gps = x && st.gps[x.key];
      if (gps) Object.assign(out, { latitude: gps.lat, longitude: gps.lon });
    } else {
      out.description = '';
      out.extra_text = [infoText(st.info), this.descFor(n).trim()].filter(Boolean).join('\n\n');
    }
    return out;
  }

  payload(nodes) {
    const by = (fn) => Object.fromEntries(nodes.map((n) => [n.id, fn(this.st[n.id], n)]).filter(([, v]) => v));
    const list = this.included();
    const body = {
      target_nodes: nodes.map((n) => n.id),
      target_tags: by((s) => s.tag),
      target_discussion_urls: by((s, n) => !n.portfolio && s.mode === 'reply' && s.disc && s.disc.url),
      target_usernames: by((s) => s.user.username),
      target_user_ids: by((s) => s.user.id),
      custom_title: this.title,
      custom_description: this.desc,
      delay_hours: this.when.at ? 0 : this.when.h,
      scheduled_for: this.when.at ? new Date(this.when.at).toISOString() : '',
      draft_if_unmatched: this.draftUnmatched,
      node_overrides: by((s, n) => this.override(n)),
    };
    const out = this.photos.filter((x) => this.off[x.key]);
    if (this.deferred) {
      body.excluded_image_indexes = out.map((x) => x.index);
      if (this.reordered) body.ordered_image_indexes = list.map((x) => x.index);
    } else {
      body.post_id = this.postId;
      body.ordered_image_ids = list.filter((x) => x.id).map((x) => x.id);
      body.ordered_image_urls = list.map((x) => x.tag_url || x.url);
      body.excluded_image_ids = out.filter((x) => x.id).map((x) => x.id);
      body.excluded_image_urls = out.map((x) => x.tag_url || x.url);
      body.reorder_content = !!this.reordered;
    }
    return body;
  }

  submit() {
    const stop = this.problem();
    if (stop) return say('error', stop + '.');
    const nodes = this.chosen();
    if (this.deferred) {
      const { st, title, desc, when, draftUnmatched, off, all } = this;
      this.touched = false;
      if (this.attrs.onconfirm) this.attrs.onconfirm({ ...this.payload(nodes), _desk: JSON.stringify({ st, title, desc, when, draftUnmatched, off, all, order: this.reordered ? this.photos.map((x) => x.key) : null }) });
      say('success', 'Kaydedildi. Gönderiniz yayımlanınca aktarılacak.');
      return app.modal.close();
    }
    this.run = { list: nodes, r: {} };
    nodes.forEach((n) => { this.run.r[n.id] = { state: 'wait' }; });
    this.edit = null;
    this.send(nodes);
  }

  /** Siteler sırayla: her birinin sonucu geldikçe görünür, biri takılırsa ötekiler etkilenmez */
  async send(nodes) {
    this.busy = true;
    for (const n of nodes) {
      const r = (this.run.r[n.id] = { state: 'busy' });
      m.redraw();
      try {
        const res = await app.request({ method: 'POST', url: api('/framio/crosspost/outbound'), body: this.payload([n]), errorHandler: () => {} });
        const x = (res.results || [])[0] || {};
        Object.assign(r, x, { state: x.success ? 'ok' : 'no' });
        // Planlamayı bilmeyen eski sürüm siteler gönderiyi hemen yayımlar
        if (x.success && !x.duplicate && !x.is_draft && (this.when.at || this.when.h)) r.note = 'Bu site planlamayı desteklemiyor, gönderi hemen yayımlandı.';
      } catch (e) {
        Object.assign(r, { state: 'no', error: errorText(e, 'Siteye ulaşılamadı.') });
      }
    }
    this.busy = false;
    this.touched = false;
    if (!this.modal.element || !document.body.contains(this.modal.element)) {
      const bad = nodes.filter((n) => this.run.r[n.id].state === 'no');
      if (bad.length) say('error', `Aktarılamayan site: ${bad.map((n) => n.name).join(', ')}.`);
      else say('success', nodes.length > 1 ? `Gönderi ${nodes.length} siteye aktarıldı.` : 'Gönderi aktarıldı.');
    }
    m.redraw();
  }

  retry(n) { if (!this.busy) this.send([n]); }

  hide() {
    if (this.touched && !this.run && !window.confirm('Yaptığınız değişiklikler silinsin mi?')) return;
    app.modal.close();
  }

  dispose() { clearTimeout(this.timer); }

  render() { return deskView(this); }
}
