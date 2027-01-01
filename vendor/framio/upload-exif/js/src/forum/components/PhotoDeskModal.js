import app from 'flarum/forum/app';
import Avatar from 'flarum/common/components/Avatar';
import AttributeModal from './AttributeModal';
import WatermarkModal from './WatermarkModal';
import CustomizePostModal from './CustomizePostModal';
import InfoModal, { infoResult } from './InfoModal';
import ModelCombobox from './ModelCombobox';
import { cityPlaces, names, mergePlace, placeCity } from '../utils/names';
import { drawPreview, drawThumbFull, fileUrl } from '../utils/previewCache';
import { askSource, loadSources, pickFromArchive } from '../utils/photoSource';
import { photoCodes, photoId, canRemovePhotos, removePhoto } from '../utils/postPhotos';

/**
 * Fotoğraf ekleme penceresi (yeni tasarım): imza ve künye tek ekranda.
 *
 * Mantık eski iki pencereden gelir, burada yalnız ekran kurulur:
 *  - künye, yapay zekâ, çoklu açıklama, ortak paylaşım → AttributeModal (üst sınıf)
 *  - imza listesi, otomatik seçim, kişisel imza, üye adına → WatermarkModal (`this.sign`)
 * İki nesne aynı `files` dizisini paylaşır.
 *
 * Görünüm üyenin ayarından gelir (`framio_photo_desk`): 'panel' (tam ekran) veya 'card' (ortada pencere).
 * attrs.only = 'signature': yalnız imza seçimi (paylaşılmış fotoğrafın imzası, hedef sitenin imzası).
 */

const TO_ALL = { 2: 'İkisine', 3: 'Üçüne', 4: 'Dördüne', 5: 'Beşine' };
const ALL_PHOTOS = { 2: 'İki', 3: 'Üç', 4: 'Dört', 5: 'Beş' };
const PLATE = /^[0-9]{2}\s*[A-ZÇĞİÖŞÜ]{1,3}\s*[0-9]{2,4}/i;

export const deskLayout = () => {
  const user = app.session.user;
  const prefs = (user && user.preferences && user.preferences()) || {};
  return prefs.framio_photo_desk === 'card' ? 'card' : 'panel';
};

/** Eski imza penceresinin ekransız hâli */
class Signature extends WatermarkModal {
  injectStyles() {}
  handleKeyDown() {}
  dispose() {
    clearTimeout(this.loadTimer);
    clearTimeout(this.searchTimeout);
    document.removeEventListener('keydown', this.handleKeyDown);
    document.removeEventListener('click', this.handleDocumentClick);
  }
}

const twoDigits = (v) => (v ? "'" + String(v).slice(-2) : '');
const fullYear = (v) => {
  const d = String(v || '').replace(/\D/g, '');
  if (d.length !== 2) return d.slice(0, 4);
  return (Number(d) > (new Date().getFullYear() % 100) + 1 ? '19' : '20') + d;
};

export default class PhotoDeskModal extends AttributeModal {
  static isDismissibleViaEscKey = false;
  static isDismissibleViaBackdropClick = false;

  oninit(vnode) {
    const attrs = vnode.attrs;
    this.sigOnly = attrs.only === 'signature';
    this.layout = deskLayout();
    this.menu = null;
    this.infoEntries = (attrs.session && attrs.session.infoEntries) || null;

    if (!attrs.editMode) {
      const sign = new Signature();
      sign.oninit({ attrs: { files: attrs.files, customWatermarks: attrs.customWatermarks } });
      this.sign = sign;
      // Başka üyenin fotoğrafı değiştiriliyorsa onun imzaları gelir
      if (attrs.asUser) sign.setPostAsUser(attrs.asUser);
      // Üst sınıf imzayı ve dosya adını buradan okur; diziler tek yerde durur
      if (attrs.session) {
        attrs.session.result = {
          get selections() { return sign.selections; },
          get customFileNames() { return sign.customFileNames; },
        };
      }
    }

    super.oninit(vnode);
    loadSources();
    if (this.editMode) {
      this.placesAtStart = [this.location(), ...this.photoData.map((d) => d && d.location)].map((x) => String(x || '').trim()).filter(Boolean);
      this.initPostPhotos();
    }

    const done = this.onsubmitCallback;
    this.onsubmitCallback = done ? (text, custom) => done(text, custom, this.infos(), this.photoChanges(), this.editMode ? this.editedPlaces(custom) : null) : null;
    const skipped = this.onskipCallback;
    this.onskipCallback = skipped ? (custom) => skipped(custom, this.infos()) : null;

    this.onKey = (e) => this.handleKey(e);
    this.onOutside = (e) => {
      if (this.menu && !e.target.closest('.PhotoDesk-pop, [data-pop]')) {
        this.menu = null;
        m.redraw();
      }
    };
    document.addEventListener('keydown', this.onKey);
    document.addEventListener('mousedown', this.onOutside);
  }

  onremove(vnode) {
    document.removeEventListener('keydown', this.onKey);
    document.removeEventListener('mousedown', this.onOutside);
    clearInterval(this.aiTimer);
    if (this.sign) this.sign.dispose();
    super.onremove(vnode);
  }

  injectStyles() {}
  syncAiPlaceholders() {}

  // Yalnız imza seçilirken künye tarafı hiç çalışmaz
  autoAnalyzeWithAi() { if (!this.sigOnly) super.autoAnalyzeWithAi(); }
  loadTaxonomy() { if (!this.sigOnly) super.loadTaxonomy(); else this.isLoadingTaxonomy = false; }
  loadCategorySchema() { if (!this.sigOnly) super.loadCategorySchema(); }
  loadCitiesAndRoutes() { if (!this.sigOnly) super.loadCitiesAndRoutes(); }
  readExifYear(file) { if (!this.sigOnly) super.readExifYear(file); }
  // "Ortak paylaş" gönderi bu tarayıcıda yayımlanınca çalışır; planlı gönderiyi sunucu yayımlar
  initCrosspost() { if (!this.sigOnly && !this.editMode && !(this.attrs.session && this.attrs.session.plan)) super.initCrosspost(); else this.crosspost = { mode: 'off', payload: null }; }

  className() { return 'PhotoDesk is-' + this.layout; }
  title() { return 'Künye'; }

  /* ── Pencere davranışı ── */

  onTop() {
    const list = app.modal.modalList || [];
    return list.length < 2 || list[list.length - 1].componentClass === this.constructor;
  }

  handleKey(e) {
    if (!this.onTop()) return;
    if (e.key === 'Escape') {
      // Açık model listesi kendi Escape'ini işler
      if (e.defaultPrevented) return;
      if (this.isZoomed()) this.isZoomed(false);
      else if (this.menu) this.menu = null;
      else return this.hide();
      m.redraw();
      return;
    }
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') this.navPhoto(this.photoIndex + (e.key === 'ArrowRight' ? 1 : -1));
  }

  hide() {
    if (!this.isConfirmed) {
      const text = this.editMode ? (this.photoChanges() ? 'Fotoğraflarda ve künyede yaptığınız değişiklikler kaydedilmeyecek.' : 'Künyede yaptığınız değişiklikler kaydedilmeyecek.') + ' Kapatılsın mı?' : this.sigOnly ? 'İmza değişikliği uygulanmayacak. Kapatılsın mı?' : 'Seçtiğiniz fotoğraflar eklenmeyecek. Kapatılsın mı?';
      if (!confirm(text)) return;
      this.isConfirmed = true;
      if (this.oncancelCallback) this.oncancelCallback();
    }
    this.attrs.animateHide();
  }

  toggleMenu(name) {
    this.menu = this.menu === name ? null : name;
  }

  /* ── Fotoğraflar ── */

  showPhoto(i) {
    super.showPhoto(i);
    if (this.sign && this.files[i]) {
      this.sign.activeIndex = i;
      this.sign.loadPreview(i);
    }
  }

  remapInfos(fn) {
    if (!this.infoEntries) return;
    this.infoEntries = this.infoEntries.map((x) => ({ ...x, photos: (x.photos || []).map(fn).filter((p) => p >= 0).sort((a, b) => a - b) }));
  }

  movePhoto(from, to) {
    const n = this.files.length;
    if (from === to || from < 0 || to < 0 || from >= n || to >= n) return;
    [this.sign.touched, this.sign.autoPicked].forEach((list) => list.splice(to, 0, list.splice(from, 1)[0]));
    this.remapInfos((p) => (p === from ? to : from < p && to >= p ? p - 1 : from > p && to <= p ? p + 1 : p));
    super.movePhoto(from, to);
    // Yükleme pencere onaylanınca bu sırayla başlar; sonradan yeniden sıralama gerekmez
    if (this.session) delete this.session.order;
  }

  addPhotos(e) {
    this.sign.addMoreFiles(e);
  }

  /** Cihaz ya da bağlı Drive/klasör; input: düğmenin içindeki gizli dosya seçici */
  choosePhotos(e, single, onFiles) {
    const button = e.currentTarget;
    const input = button.querySelector('input');
    // Gizli seçicinin kendi tıklaması da düğmeye ulaşır
    if (e.target === input) return;
    e.redraw = false;
    askSource(button, {
      device: () => input.click(),
      archive: () => pickFromArchive(onFiles, { single, stacked: true }),
    });
  }

  removePhoto() {
    const n = this.files.length;
    if (n < 2) return this.hide();
    const i = this.photoIndex;
    const next = i + 1 < n ? i + 1 : i - 1;
    this.navPhoto(next);
    [this.files, this.sign.selections, this.sign.customFileNames, this.sign.touched, this.sign.autoPicked, this.previewUrls].forEach((list) => list.splice(i, 1));
    if (this.photoData.length > i) this.photoData.splice(i, 1);
    this.remapInfos((p) => (p === i ? -1 : p > i ? p - 1 : p));
    this.photoIndex = next > i ? next - 1 : next;
    if (this.files.length < 2) {
      this.captionMode('single');
      this.customScope('all');
    }
    this.showPhoto(this.photoIndex);
  }

  /* ── Yayımlanmış mesajın fotoğrafları: çıkar ve değiştir; Kaydet denince uygulanır (kunyeEdit) ── */

  initPostPhotos() {
    const content = this.attrs.editContent;
    const n = this.editImages.length;
    // Mesajdaki görseller kodlarla bire bir eşleşmiyorsa (gömülü görsel, eski biçim) fotoğraflara dokunulmaz
    if (!content || !n || photoCodes(content).length !== n) return;
    this.post = { content, blocks: this.attrs.editBlockCount || 1, swaps: new Array(n).fill(null), keys: Array.from({ length: n }, (_, i) => 'e' + i), removed: [] };
    this.editImages = this.editImages.slice();
    this.undo = [];
  }

  photoChanges() {
    const p = this.post;
    if (!p || (!p.removed.length && !p.swaps.some(Boolean))) return null;
    return { content: p.content, removed: p.removed.map(photoId), swaps: p.swaps.map((swap, index) => ({ swap, index })).filter((x) => x.swap) };
  }

  remember() {
    if (this.isMulti()) this.photoData[this.photoIndex] = this.snapshot();
    this.undo.push({
      post: { ...this.post, swaps: this.post.swaps.slice(), keys: this.post.keys.slice(), removed: this.post.removed.slice() },
      images: this.editImages.slice(), count: this.editCount, mode: this.captionMode(), scope: this.customScope(), index: this.photoIndex,
      data: this.photoData.slice(), form: this.snapshot(),
    });
  }

  undoPhoto() {
    const u = this.undo.pop();
    if (!u) return;
    this.post = u.post;
    this.editImages = u.images;
    this.editCount = u.count;
    this.captionMode(u.mode);
    this.customScope(u.scope);
    this.photoData = u.data;
    this.photoIndex = u.index;
    this.restoreSnapshot(u.form);
    this.showPhoto(u.index);
  }

  removePosted() {
    const p = this.post;
    const i = this.photoIndex;
    if (this.editImages.length < 2) {
      app.alerts.show({ type: 'error' }, 'Gönderinin tek fotoğrafı çıkarılamaz. Yenisiyle değiştirin ya da gönderiyi silin.');
      return;
    }
    if (!canRemovePhotos(p.content)) {
      app.alerts.show({ type: 'error' }, 'Bu eski gönderide her fotoğrafın künyesi ayrı yazılmış. Fotoğrafı "Metni düzenle" ile çıkarın.');
      return;
    }
    this.remember();
    p.removed.push(photoCodes(p.content)[i].raw);
    const multi = this.isMulti();
    const out = removePhoto(p.content, i);
    // Ayrı künyeler mesajdaysa çıkan künyenin, pencerede yeni ayrıldıysa fotoğrafın kaydı düşer
    const gone = p.blocks > 1 ? out.kunye : i;
    if (multi && gone >= 0) this.photoData.splice(gone, 1);
    if (out.kunye >= 0) p.blocks = Math.max(1, p.blocks - 1);
    p.content = out.content;
    [this.editImages, p.swaps, p.keys].forEach((list) => list.splice(i, 1));
    this.editCount = Math.max(this.editImages.length, p.blocks);
    this.photoIndex = Math.min(i, this.editCount - 1);
    if (multi) {
      if (this.editCount < 2) {
        this.captionMode('single');
        this.customScope('all');
      }
      this.restoreSnapshot(this.photoData[this.photoIndex] || this.photoData[0]);
    }
    this.showPhoto(this.photoIndex);
  }

  swapPosted(file) {
    if (!file) return;
    const author = this.attrs.post && this.attrs.post.user && this.attrs.post.user();
    const me = app.session.user;
    const other = author && me && me.isAdmin() && author.id() !== me.id() ? author : null;
    app.modal.show(PhotoDeskModal, {
      only: 'signature',
      files: [file],
      asUser: other,
      customTitle: 'Yeni fotoğrafın imzası',
      confirmLabel: 'Bu fotoğrafı kullan',
      onconfirm: (r) => {
        this.remember();
        const i = this.photoIndex;
        this.post.swaps[i] = { file: r.files[0], selection: r.selections[0] || 'none', mark: r.watermarkUrls[0] || '', name: r.customFileNames[0] || '', owner: r.targetUsername || (other ? other.username() : '') };
        this.post.keys[i] = 's' + Math.random().toString(36).slice(2);
        this.editImages[i] = fileUrl(r.files[0]);
        this.showPhoto(i);
      },
    }, true);
  }

  editBar() {
    const p = this.post;
    if (!p) return null;
    const swapped = p.swaps.filter(Boolean).length;
    const note = [p.removed.length ? `${p.removed.length} fotoğraf silinecek` : '', swapped ? `${swapped} fotoğraf değişecek` : ''].filter(Boolean).join(', ');
    return (
      <div className="PhotoDesk-bar">
        {note ? <span className="PhotoDesk-pending">{note}<button type="button" disabled={this.saving} onclick={() => this.undoPhoto()}>Geri al</button></span> : null}
        <span className="PhotoDesk-gap"></span>
        {this.photoIndex < this.editImages.length ? [
          <button type="button" className="PhotoDesk-tool" disabled={this.saving} onclick={(e) => this.choosePhotos(e, true, (files) => this.swapPosted(files[0]))}>
            <i className="fas fa-sync-alt"></i>Değiştir
            <input type="file" accept="image/*" tabindex="-1" aria-hidden="true" onchange={(e) => {
              const file = e.target.files[0];
              e.target.value = '';
              this.swapPosted(file);
            }} />
          </button>,
          <button type="button" className="PhotoDesk-tool is-remove" disabled={this.saving} onclick={() => this.removePosted()}><i className="fas fa-trash-alt"></i>Çıkar</button>,
        ] : null}
      </div>
    );
  }

  /** Fotoğraf sırasıyla yazılan çekim yerleri; changed: yalnız değişenler (pin yeniden konur) */
  editedPlaces() {
    const n = this.editImages.length;
    const now = Array.from({ length: n }, (_, i) => String((this.isMulti() ? (this.photoData[i] || {}).location : this.location()) || '').trim());
    const was = this.placesAtStart || [];
    return { full: now, changed: now.map((x, i) => (x && !was.includes(x) ? x : '')) };
  }

  /** İmzasız gösterilen fotoğrafın üstündeki imza önizlemesi */
  markUrl() {
    if (this.sign) return this.sign.watermarkUrlFor(this.sign.selections[this.photoIndex]);
    const swap = this.post && this.post.swaps[this.photoIndex];
    return swap ? swap.mark : '';
  }

  /** Yapay zekâ sonucu hangi fotoğrafa aitse oraya yazılır (üst sınıf çağırır) */
  aiTarget(file) {
    const i = this.files.indexOf(file);
    if (i < 0) return false;
    if (!this.isMulti() || i === this.photoIndex) return null;
    const back = this.files[this.photoIndex];
    this.goToPhoto(i);
    return () => this.goToPhoto(this.files.indexOf(back));
  }

  /* ── Müzik, konum, Info: pencerenin üstünde açılır, yazılanlar yerinde kalır ── */

  openCustomizeModal(tab) {
    app.modal.show(CustomizePostModal, {
      initialTab: tab === 'location' ? 'location' : 'music',
      music: this.customMusic(),
      gps: this.customGps(),
      initialLocationText: String(this.location() || this.city() || this.dynamicFields.location || this.dynamicFields.city || '').trim(),
      onback: () => app.modal.close(),
      onconfirm: (data) => {
        if (data.music !== undefined) this.customMusic(data.music);
        if (data.gps !== undefined) this.customGps(data.gps);
        if (data.city) {
          const place = mergePlace(this.location(), data.city);
          this.location(place);
          this.dynamicFields.location = place;
          this.aiFilledLocation = false;
          const city = placeCity(place);
          if (this.isCityMode && city !== this.city() && this.cityList.includes(city)) {
            this.city(city);
            this.route('');
            this.loadRoutesForCity(city);
          }
          if (this.session) this.session.resolvedCity = data.city;
        }
        app.modal.close();
      },
    }, true);
  }

  openInfo() {
    app.modal.show(InfoModal, {
      stacked: true,
      files: this.files,
      initial: this.infoEntries,
      onsubmit: (entries) => { this.infoEntries = entries; },
    }, true);
  }

  infos() {
    return infoResult(this.infoEntries || []);
  }

  /* ── Sonuç ── */

  signatureResult() {
    const s = this.sign;
    const user = s.postAsUser;
    return {
      files: this.files,
      selections: s.selections,
      watermarkUrls: s.selections.map((id) => s.watermarkUrlFor(id)),
      customFileNames: s.customFileNames,
      targetUsername: user ? user.username() : '',
      postAs: user ? { id: user.id(), username: user.username(), displayName: user.displayName() } : null,
    };
  }

  /** Dosya adı plakadır (görsel adresi ve alt metni bundan üretilir) */
  finishSession() {
    if (!this.sign || !this.session) return;
    if (this.isMulti()) this.photoData[this.photoIndex] = this.snapshot();
    this.files.forEach((f, i) => {
      const own = this.isMulti() ? this.photoData[i] : null;
      const plate = String((this.isMulti() ? own && own.plate : this.plate()) || '').trim();
      const looksPlate = PLATE.test(String(this.sign.customFileNames[i] || '').trim());
      if (plate && (own || i === 0 || !looksPlate)) this.sign.customFileNames[i] = plate;
    });
    this.session.result = this.signatureResult();
  }

  submit(e) {
    if (e) e.preventDefault();
    if (this.sigOnly) {
      this.isConfirmed = true;
      if (this.attrs.onconfirm) this.attrs.onconfirm(this.signatureResult());
      app.modal.close();
      return;
    }
    this.finishSession();
    super.submit(e || { preventDefault() {} });
  }

  skip() {
    this.finishSession();
    super.skip();
  }

  /* ── Künye alanları ── */

  fields() {
    const label = { company: 'Firma', plate: 'Plaka', brand: 'Marka', model: 'Model', location: 'Çekim yeri', year: 'Yıl', city: 'Şehir', route: 'Hat', fleetCode: 'Filo kodu' };
    const special = { company: 'company', brand: 'brand', model: 'model', location: 'place', year: 'year', city: 'city', route: 'route', plate: 'plate' };
    const std = (key) => ({ key, label: label[key], type: special[key] || 'text', get: () => this[key]() || '', set: (v) => this[key](v) });

    let conf = this.categorySchema && this.categorySchema.fields_config;
    if (typeof conf === 'string') {
      try { conf = JSON.parse(conf); } catch (e) { conf = null; }
    }
    if (Array.isArray(conf) && conf.length) {
      return conf.map((f) => ({
        key: f.key,
        label: f.label,
        required: f.required,
        type: special[f.key] || (f.type === 'taxonomy_select' ? 'model' : f.type === 'city_select' ? 'city' : f.type === 'route_select' ? 'route' : f.type === 'year' ? 'year' : 'text'),
        get: () => this.dynamicFields[f.key] || (f.type === 'year' ? this.year() : '') || '',
        set: (v) => {
          this.dynamicFields[f.key] = v;
          if (label[f.key]) this[f.key](v);
        },
      }));
    }
    return (this.isCityMode ? ['city', 'route', 'brand', 'model', 'fleetCode', 'plate', 'location', 'year'] : ['company', 'plate', 'brand', 'model', 'location', 'year']).map(std);
  }

  control(f, waiting) {
    const base = { className: 'FormControl', 'aria-label': f.label, placeholder: waiting ? '' : f.required ? 'Gerekli' : '', autocomplete: 'off' };
    const value = f.get();

    if (f.type === 'brand') {
      const brands = this.getSortedBrands();
      if (this.isLoadingTaxonomy) return <input {...base} disabled placeholder="Yükleniyor" />;
      if (brands.length) {
        return (
          <ModelCombobox strict value={brands.includes(value) ? value : ''} options={brands} first={this.likelyBrands()} label={f.label} placeholder="Seçin" onChange={(v) => {
            if (v === value) return;
            f.set(v);
            this.isDefaultBrand = false;
            this.model('');
            if ('model' in this.dynamicFields) this.dynamicFields.model = '';
            this.updateModels(v);
          }} />
        );
      }
    }

    const combo = (options, onChange, extra = {}) => (
      <ModelCombobox value={value} options={options} label={f.label} placeholder="" onChange={onChange} {...extra} />
    );
    if (f.type === 'model' && this.isLoadingTaxonomy) return <input {...base} disabled placeholder="Yükleniyor" />;
    if (f.type === 'model' && this.getSortedBrands().length) return combo(this.availableModels.map((x) => x.model), f.set, { disabled: !this.brand(), first: this.likelyModels(), placeholder: this.likelyModels().length ? 'Listeden seçin' : '' });
    if (f.type === 'city') {
      return combo(this.cityList, (v) => {
        const same = v === f.get();
        f.set(v);
        if (same) return;
        // Başka ilin yeri kalmasın; boş kutuda seçilen ilin yerleri önerilir
        this.location('');
        this.aiFilledLocation = false;
        this.route('');
        if (this.cityList.includes(v)) this.loadRoutesForCity(v);
        else this.cityRoutes = [];
      });
    }
    if (f.type === 'route') {
      // Seçilince künyeye "589 - Güzergâh" yazılır
      return combo(this.cityRoutes.map((r) => r.display_name || (r.route_name ? `${r.route_code} - ${r.route_name}` : r.route_code)), f.set, { placeholder: this.isLoadingCityRoutes ? 'Hatlar yükleniyor' : '' });
    }
    if (f.type === 'year') {
      return (
        <input {...base} inputmode="numeric" maxlength="4" value={this.yearFocus ? value : twoDigits(value)}
          onfocus={() => { this.yearFocus = true; }}
          onblur={() => { this.yearFocus = false; f.set(fullYear(f.get())); }}
          oninput={(e) => f.set(e.target.value.replace(/\D/g, ''))} />
      );
    }
    if (f.type === 'plate') {
      return (
        <input {...base} value={value} oninput={(e) => {
          const el = e.target;
          const up = el.value.toLocaleUpperCase('tr-TR');
          if (up !== el.value) {
            const pos = el.selectionStart;
            el.value = up;
            el.setSelectionRange(pos, pos);
          }
          f.set(up);
        }} />
      );
    }
    if (f.type === 'company') return combo(names.company, f.set, { suggest: true, placeholder: base.placeholder });
    if (f.type === 'place') {
      const city = this.isCityMode && this.cityList.includes(this.city()) ? this.city() : '';
      return combo(city ? cityPlaces(city) : names.place, (v) => { this.aiFilledLocation = false; f.set(v); }, {
        suggest: true,
        first: this.photoIndex ? [] : (this.aiPlaces || []).filter((v) => v !== city),
        placeholder: city || base.placeholder,
        onTouch: () => {
          // Yapay zekânın bulduğu yere ilk dokunuş haritayı açar: konum orada doğrulanır
          if (!this.aiFilledLocation || !f.get()) return false;
          this.aiFilledLocation = false;
          this.openCustomizeModal('location');
          return true;
        },
      });
    }
    return <input {...base} value={value} oninput={(e) => f.set(e.target.value)} />;
  }

  placeExtras(f) {
    const gps = this.customGps();
    const last = this.lastUsedLocation;
    if (this.isMulti() && gps) {
      return (
        <button type="button" className="PhotoDesk-hint" onclick={() => {
          this.photoData[this.photoIndex] = this.snapshot();
          this.photoData.forEach((p) => {
            if (!p) return;
            p.customGps = { ...gps };
            if (f.get()) p.location = f.get();
          });
          this.customScope('all');
          app.alerts.show({ type: 'success' }, 'Konum tüm fotoğraflara uygulandı.');
        }}>Konumu hepsine uygula</button>
      );
    }
    if (last && !gps && last.label !== f.get()) {
      return (
        <button type="button" className="PhotoDesk-hint" title="Son kullandığınız konum" onclick={() => {
          f.set(last.label);
          this.customGps({ lat: Number(last.lat), lon: Number(last.lon), source: 'manual' });
        }}>Son: {last.label}</button>
      );
    }
    return null;
  }

  fieldsView() {
    const reading = this.aiStatus() === 'analyzing';
    const filled = this.aiFilledVals || new Set();
    const list = this.fields();
    return (
      <div className={'PhotoDesk-fields' + (list.length > 6 ? ' is-many' : '')}>
        {list.map((f) => {
          const v = String(f.get() || '').trim();
          const waiting = reading && (!v || (f.type === 'brand' && this.isDefaultBrand));
          const gps = this.customGps();
          return (
            <div className={'PhotoDesk-field is-' + f.type + (waiting ? ' is-waiting' : '')} onclick={(e) => {
              if (e.target.closest('input, select, button, .FramioModelCombobox-menu')) return;
              const el = e.currentTarget.querySelector('input, select');
              if (el) el.focus();
            }}>
              <span className="PhotoDesk-label" title={!waiting && v && filled.has(v) ? 'Fotoğraftan dolduruldu' : null}>{f.label}</span>
              {this.control(f, waiting)}
              {f.type === 'place' ? (
                <button type="button" className={'PhotoDesk-pin' + (gps ? ' is-on' : '')} aria-label="Haritada seç"
                  title={gps ? (gps.source === 'exif' ? "Konum fotoğrafın GPS'inden alındı" : 'Haritada işaretli, düzenle') : 'Haritada seç'}
                  onclick={() => this.openCustomizeModal('location')}>
                  <i className="fas fa-map-marker-alt"></i>
                </button>
              ) : null}
              {f.type === 'place' ? this.placeExtras(f) : null}
            </div>
          );
        })}
      </div>
    );
  }

  aiLine() {
    const st = this.aiStatus();
    const text = st === 'analyzing' ? 'Fotoğraf okunuyor, %' + this.aiPct : st === 'success' ? (this.aiVehicle && !this.aiVehicle.sure && !this.model() ? 'Model kesin değil, listeden seçin' : 'Fotoğraftan dolduruldu, kontrol edin') : st === 'error' ? this.aiMessage() : '';
    return (
      <span className="PhotoDesk-ai" role="status" aria-live="polite" title={st === 'success' ? this.aiMessage() : null}>
        {text ? [<i className="fas fa-wand-magic-sparkles"></i>, <span>{text}</span>] : null}
      </span>
    );
  }

  /** Künye hepsine aynı mı, ayrı ayrı mı; ya da künyesiz ekleme */
  captionMenu() {
    const n = this.itemCount();
    const skip = () => {
      this.menu = null;
      this.skip();
    };
    if (n < 2) return this.editMode ? null : <button type="button" className="PhotoDesk-cap" onclick={skip}>Künyesiz ekle</button>;
    const same = `${TO_ALL[n] || 'Hepsine'} aynı`;
    const pick = (mode) => () => {
      this.setCaptionMode(mode);
      this.menu = null;
    };
    const item = (on, text, onclick) => <button type="button" className={on ? 'is-on' : ''} onclick={onclick}>{text}{on ? <i className="fas fa-check"></i> : null}</button>;
    return (
      <span className="PhotoDesk-capWrap">
        <button type="button" className="PhotoDesk-cap" data-pop aria-expanded={String(this.menu === 'cap')} onclick={() => this.toggleMenu('cap')}>
          {this.isMulti() ? 'Her birine ayrı' : same}<i className="fas fa-chevron-down"></i>
        </button>
        {this.menu === 'cap' ? (
          <div className="PhotoDesk-pop is-cap">
            {item(!this.isMulti(), same + ' künye', pick('single'))}
            {item(this.isMulti(), 'Her birine ayrı künye', pick('multi'))}
            {this.editMode ? null : <hr />}
            {this.editMode ? null : item(false, 'Künyesiz ekle', skip)}
          </div>
        ) : null}
      </span>
    );
  }

  /* ── İmza ── */

  signOptions() {
    const s = this.sign;
    const mode = s.watermarkMode();
    const personal = mode !== 'templates' ? s.getMatchingPersonalWatermark() : null;
    const templates = mode !== 'personal' ? s.getFilteredSiteTemplates() : [];
    const nice = (t) => {
      const parts = String(t || '').match(/^(.*?)\s*İmza\s*\((Köşe|Orta)\)$/);
      if (!parts) return [t, t];
      const where = parts[2] === 'Köşe' ? 'köşede' : 'ortada';
      return [`${parts[1]}, ${where}`, `${parts[1]} imza, ${where}`];
    };
    const list = templates.map((w) => {
      const [row, name] = nice(w.label || w.name);
      return { id: w.id || w.filename, row, name };
    });
    if (personal) {
      const own = s.postAsUser ? '@' + s.postAsUser.username() + ' imzası' : 'Kendi imzam';
      list.unshift({ id: personal.id || personal.filename, row: own, name: own });
    }
    list.push({ id: 'none', row: 'İmzasız', name: 'İmzasız' });
    return { list, canUpload: mode !== 'templates' && !personal && s.allowPersonalUpload && !s.postAsUser };
  }

  signView() {
    const s = this.sign;
    if (s.loadingOptions) return <span className="PhotoDesk-sign is-note">İmzalar yükleniyor</span>;
    if (s.loadFailed) return <span className="PhotoDesk-sign is-note">İmzalar yüklenemedi <button type="button" onclick={() => s.loadWatermarks()}>Tekrar dene</button></span>;

    const { list, canUpload } = this.signOptions();
    const i = this.photoIndex;
    const at = Math.max(0, list.findIndex((x) => x.id === (s.selections[i] || 'none')));
    const auto = s.autoPicked[i];
    const step = (d) => s.selectWatermark(list[(at + d + list.length) % list.length].id);
    const n = this.files.length;
    const choosing = s.autoBusy && !auto && !s.touched[i];
    return [
      <span className="PhotoDesk-sign">
        <button type="button" className="PhotoDesk-arrow" aria-label="Önceki imza" onclick={() => step(-1)}><i className="fas fa-chevron-left"></i></button>
        <button type="button" className="PhotoDesk-signName" data-pop aria-expanded={String(this.menu === 'sign')} title={auto ? 'Bu fotoğrafta en iyi görünen imza kendiliğinden seçildi' : 'İmzaları göster'} onclick={() => this.toggleMenu('sign')}>
          {auto ? <i className="fas fa-wand-magic-sparkles"></i> : null}
          <span>{choosing ? 'İmza seçiliyor' : list[at].name}</span>
        </button>
        <button type="button" className="PhotoDesk-arrow" aria-label="Sonraki imza" onclick={() => step(1)}><i className="fas fa-chevron-right"></i></button>
        {this.menu === 'sign' ? (
          <div className="PhotoDesk-pop is-sign">
            {list.map((x, k) => [
              x.id === 'none' && k ? <hr /> : null,
              <button type="button" className={k === at ? 'is-on' : ''} onclick={() => { s.selectWatermark(x.id); this.menu = null; }}>
                {x.row}{k === at && auto ? <small>Önerilen</small> : k === at ? <i className="fas fa-check"></i> : null}
              </button>,
            ])}
            {canUpload ? (
              <label>
                {s.isUploadingPersonal ? 'Yükleniyor' : 'Kendi imzanızı yükleyin'}
                <input type="file" accept="image/png,image/webp" disabled={s.isUploadingPersonal} onchange={(e) => s.uploadPersonalWatermark(e)} />
              </label>
            ) : null}
          </div>
        ) : null}
      </span>,
      n > 1 ? (
        <button type="button" className={'PhotoDesk-check' + (s.applyAll ? ' is-on' : '')} role="checkbox" aria-checked={String(!!s.applyAll)} onclick={() => {
          s.applyAll = !s.applyAll;
          if (s.applyAll) s.selectWatermark(s.selections[i] || 'none');
        }}>{ALL_PHOTOS[n] ? `${ALL_PHOTOS[n]} fotoğrafa da` : 'Hepsine'}</button>
      ) : null,
    ];
  }

  bar() {
    if (this.editMode) return this.editBar();
    const canEdit = !this.sigOnly && app.forum.attribute('framioPhotoEditor') !== 'disabled';
    return (
      <div className="PhotoDesk-bar">
        {this.signView()}
        <span className="PhotoDesk-gap"></span>
        {canEdit ? <button type="button" className="PhotoDesk-tool" onclick={() => this.sign.openPhotoEditor()}><i className="fas fa-sliders-h"></i>Düzenle</button> : null}
        {this.sigOnly ? null : <button type="button" className="PhotoDesk-tool is-remove" onclick={() => this.removePhoto()}><i className="fas fa-trash-alt"></i>Çıkar</button>}
      </div>
    );
  }

  /* ── Fotoğraf ── */

  fit(box, w, h) {
    if (box && w && h) box.style.setProperty('--r', w / h);
  }

  attach(canvas) {
    const box = canvas.parentNode;
    drawPreview(canvas, this.files[this.photoIndex]);
    if (canvas._fit) return;
    const sync = () => this.fit(box, canvas.width, canvas.height);
    canvas._fit = new MutationObserver(sync);
    canvas._fit.observe(canvas, { attributes: true, attributeFilter: ['width', 'height', 'class'] });
    if (canvas.classList.contains('is-ready')) sync();
  }

  photoKey(i) {
    if (this.editMode) return (this.post && this.post.keys[i]) || 'e' + i;
    const f = this.files[i];
    if (f && !f.__wmKey) f.__wmKey = 'f' + Math.random().toString(36).slice(2);
    return f ? f.__wmKey : 'x';
  }

  stage() {
    const mark = this.markUrl();
    const has = this.editMode ? this.previewUrl() : this.files[this.photoIndex];
    return (
      <div className="PhotoDesk-stage">
        {has ? [
          <div className="PhotoDesk-photo" key={this.photoKey(this.photoIndex)} title="Büyüt" onclick={() => this.isZoomed(true)}>
            {this.editMode
              ? <img src={this.previewUrl()} alt="" onload={(e) => { this.fit(e.target.parentNode, e.target.naturalWidth, e.target.naturalHeight); }} />
              : <canvas oncreate={(v) => this.attach(v.dom)} onupdate={(v) => this.attach(v.dom)}></canvas>}
            {mark ? <img className="PhotoDesk-mark" src={mark} alt="" onload={(e) => { e.redraw = false; e.target.style.visibility = ''; }} onerror={(e) => { e.redraw = false; e.target.style.visibility = 'hidden'; }} /> : null}
          </div>,
        ] : null}
      </div>
    );
  }

  strip() {
    const n = this.itemCount();
    if (this.editMode && n < 2) return null;
    if (this.sigOnly && n < 2) return null;
    const drag = this._drag && this._drag.active ? this._drag : null;
    return (
      <div className="PhotoDesk-strip" oncreate={(v) => { this._stripEl = v.dom; }}>
        {Array.from({ length: n }).map((_, i) => {
          const file = this.files[i];
          const cls = 'Attribute-thumb PhotoDesk-thumb' + (i === this.photoIndex ? ' is-active' : '') + (drag && drag.from === i ? ' is-dragging' : '') + (drag && drag.over === i && drag.from !== i ? ' is-target' : '');
          const name = `${i + 1}. fotoğraf`;
          if (this.editMode) {
            return <button type="button" key={this.photoKey(i)} className={cls} aria-label={name} onclick={() => this.navPhoto(i)}><img src={this.editImages[i] || this.editImages[0] || ''} alt="" /></button>;
          }
          return (
            <button type="button" key={this.photoKey(i)} data-index={i} className={cls} aria-label={name} title={this.sigOnly ? name : 'Sırayı değiştirmek için sürükle'}
              onpointerdown={(e) => (this.sigOnly ? this.navPhoto(i) : this.stripPointerDown(e, i))}
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  this.navPhoto(i);
                } else if (!this.sigOnly && e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                  e.preventDefault();
                  this.movePhoto(i, i + (e.key === 'ArrowLeft' ? -1 : 1));
                }
              }}>
              <canvas oncreate={(v) => drawThumbFull(v.dom, file)} onupdate={(v) => drawThumbFull(v.dom, file)}></canvas>
            </button>
          );
        }).concat(this.editMode || this.sigOnly ? [] : [
          <button type="button" key="add" className="PhotoDesk-add" title="Fotoğraf ekle" aria-label="Fotoğraf ekle" onclick={(e) => this.choosePhotos(e, false, (files) => this.addPhotos({ target: { files, value: '' } }))}>
            <i className="fas fa-plus"></i>
            <input type="file" multiple accept="image/*" tabindex="-1" aria-hidden="true" onchange={(e) => this.addPhotos(e)} />
          </button>,
        ])}
      </div>
    );
  }

  zoom() {
    if (!this.isZoomed() || !this.previewUrl()) return null;
    const mark = this.markUrl();
    return (
      <div className="PhotoDesk-zoom" onclick={() => this.isZoomed(false)}>
        <div className="PhotoDesk-photo">
          <img src={this.previewUrl()} alt="" onload={(e) => { this.fit(e.target.parentNode, e.target.naturalWidth, e.target.naturalHeight); }} />
          {mark ? <img className="PhotoDesk-mark" src={mark} alt="" /> : null}
        </div>
      </div>
    );
  }

  /* ── Müzik, Info, ortak paylaşım, üye adına ── */

  extras() {
    if (this.attrs.fieldsOnly) return null; // asistan yalnız künye metnini kullanır
    const music = this.customMusic();
    const infoCount = this.infos().length;
    const cross = this.crosspostActive();
    const admin = !this.editMode && app.session.user && app.session.user.isAdmin();
    const user = this.sign && this.sign.postAsUser;
    const item = (icon, text, on, onclick, clear, extra = {}) => (
      <span className={'PhotoDesk-extra' + (on ? ' is-on' : '')}>
        <button type="button" onclick={onclick} {...extra}><i className={'fas fa-' + icon}></i><span>{text}</span></button>
        {on && clear ? <button type="button" className="PhotoDesk-clear" aria-label={text + ': kaldır'} title="Kaldır" onclick={clear}><i className="fas fa-times"></i></button> : null}
      </span>
    );
    const scoped = this.isMulti() && (music || this.customGps());
    // Üç seçenekte tek satır, dörtte ikişerli
    const n = 2 + (this.crosspostNodes ? 1 : 0) + (admin ? 1 : 0) + (this.editMode && typeof this.attrs.onOpenTextEditor === 'function' ? 1 : 0);
    return (
      <div className={'PhotoDesk-extras' + (n === 3 ? ' is-odd' : '')}>
        {item('music', music ? music.title : 'Müzik', !!music, () => this.openCustomizeModal('music'), () => this.customMusic(null), { title: music ? `${music.title}, ${music.artist}` : null })}
        {item('info-circle', infoCount > 1 ? `${infoCount} Info` : 'Info', infoCount > 0, () => this.openInfo())}
        {this.crosspostNodes ? item('share-alt', 'Ortak paylaş', cross, () => this.openCrosspost(), () => this.clearCrosspost()) : null}
        {admin ? (
          <span className="PhotoDesk-extraWrap">
            {item('user-friends', user ? user.displayName() : 'Üye adına', !!user, () => this.toggleMenu('as'), () => this.sign.setPostAsUser(null), { 'data-pop': true })}
            {this.menu === 'as' ? this.memberPicker() : null}
          </span>
        ) : null}
        {this.editMode && typeof this.attrs.onOpenTextEditor === 'function' ? item('pen', 'Metni düzenle', false, () => {
          if (this.photoChanges() && !confirm('Fotoğraflarda yaptığınız değişiklikler kaydedilmeyecek. Devam edilsin mi?')) return;
          this.isConfirmed = true;
          const open = this.attrs.onOpenTextEditor;
          app.modal.close();
          open();
        }) : null}
        {scoped ? (
          <button type="button" className={'PhotoDesk-check is-small' + (this.customScope() === 'all' ? ' is-on' : '')} role="checkbox" aria-checked={String(this.customScope() === 'all')}
            onclick={() => this.setCustomScope(this.customScope() === 'all' ? 'photo' : 'all')}>Müzik ve konum her fotoğrafta aynı</button>
        ) : null}
      </div>
    );
  }

  memberPicker() {
    const s = this.sign;
    return (
      <div className="PhotoDesk-pop is-members">
        <input type="text" className="FormControl" placeholder="Üye ara" aria-label="Üye ara" value={s.userQuery || ''} oncreate={(v) => v.dom.focus()} oninput={(e) => s.handleSearchInput(e)} />
        {(s.userSearchResults || []).map((u) => (
          <button type="button" onclick={() => { s.setPostAsUser(u); this.menu = null; }}><Avatar user={u} /><span>{u.displayName()}</span></button>
        ))}
        {s.isSearching ? <p>Aranıyor</p> : (s.userQuery || '').trim().length > 1 && !s.userSearchResults.length ? <p>Üye bulunamadı</p> : null}
      </div>
    );
  }

  submitButton() {
    const n = this.files.length;
    const text = this.attrs.confirmLabel || (this.editMode ? 'Kaydet' : this.sigOnly ? 'İmzayı uygula' : n > 1 ? `${n} fotoğrafı ekle` : 'Fotoğrafı ekle');
    return <button type="button" className="PhotoDesk-go" disabled={this.saving} onclick={(e) => this.submit(e)}>{this.saving ? (this.post && this.post.swaps.some(Boolean) ? 'Fotoğraf yükleniyor' : 'Kaydediliyor') : text}</button>;
  }

  view() {
    const heading = this.sigOnly ? this.attrs.customTitle || 'İmza' : this.isMulti() ? `Künye ${this.photoIndex + 1}/${this.itemCount()}` : 'Künye';
    const close = <button type="button" className="PhotoDesk-close" aria-label="Kapat" onclick={() => this.hide()}><i className="fas fa-times"></i></button>;
    const cls = 'Modal modal-dialog fade ' + this.className() + (this.sigOnly ? ' is-signature' : '') + (this.editMode ? ' is-edit' : '');

    if (this.layout === 'card') {
      return (
        <div className={cls}>
          <div className="PhotoDesk-window">
            <div className="PhotoDesk-top">{this.strip()}{this.stage()}{close}</div>
            {this.bar()}
            {this.sigOnly ? (
              <div className="PhotoDesk-foot"><h3>{heading}</h3>{this.submitButton()}</div>
            ) : [
              <div className="PhotoDesk-head"><h3>{heading}</h3>{this.captionMenu()}</div>,
              this.fieldsView(),
              <div className="PhotoDesk-foot">{this.extras()}{this.aiLine()}{this.submitButton()}</div>,
            ]}
          </div>
          {this.zoom()}
        </div>
      );
    }

    return (
      <div className={cls}>
        <div className="PhotoDesk-window">
          <div className="PhotoDesk-left">
            {this.stage()}
            {this.bar()}
            {this.strip()}
          </div>
          <div className="PhotoDesk-pane">
            <div className="PhotoDesk-head"><h3>{heading}</h3>{close}</div>
            {this.sigOnly ? null : <div className="PhotoDesk-sub">{this.aiLine()}{this.captionMenu()}</div>}
            {this.sigOnly ? <p className="PhotoDesk-note">İmzayı fotoğrafın altındaki oklarla değiştirin, sonucu fotoğrafın üstünde görün.</p> : this.fieldsView()}
            {this.sigOnly ? null : this.extras()}
            {this.submitButton()}
          </div>
        </div>
        {this.zoom()}
      </div>
    );
  }
}
