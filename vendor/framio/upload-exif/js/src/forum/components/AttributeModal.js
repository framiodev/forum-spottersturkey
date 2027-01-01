import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import Stream from 'flarum/common/utils/Stream';
import app from 'flarum/forum/app';
import CustomizePostModal from './CustomizePostModal';
import ModelCombobox from './ModelCombobox';
import { cityKunyePlace, fold, kunyePlace, loadNames, mergePlace, names, placeCity } from '../utils/names';
import { isModernView } from '../utils/modernView';
import { isCityDiscussion, isCitySlug } from '../utils/cityMode';
import { fileUrl, warm, drawThumb, drawPreview } from '../utils/previewCache';

// Formdaki bütün eylem düğmeleri aynı ölçüde (sol ve sağ sütun alt hizası eşit kalsın)
const BTN = { height: '44px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', margin: 0, lineHeight: 1 };

const CUSTOM_CSS = `
    .AttributeModal, .AttributeModal .Modal-dialog, .AttributeModal .Modal-content {
        transform: none !important;
        filter: none !important;
        will-change: auto !important;
    }
    .AttributeModal .Modal-content { border-radius: 12px; box-shadow: 0 10px 40px rgba(0,0,0,0.2); overflow: hidden; }
    .AttributeModal .Modal-header { padding: 16px 24px; border-bottom: 1px solid #f0f0f0; background: #fff; }
    .AttributeModal .Modal-title { font-size: 1.25em; font-weight: 700; color: #333; }
    
    .Attribute-Layout {
        display: flex;
        flex-direction: column;
        padding: 0 24px 24px 24px;
        gap: 30px;
        background: #fdfdfd;
    }
    @media (min-width: 900px) {
        .AttributeModal .Modal-dialog { max-width: 1400px !important; width: 90vw !important; }
        .Attribute-Layout { flex-direction: row; }
        .Attribute-Left { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: flex-start; }
        .Attribute-Right { width: 380px; flex-shrink: 0; display: flex; flex-direction: column; }
        .Attribute-Right::-webkit-scrollbar { width: 6px; }
        .Attribute-Right::-webkit-scrollbar-track { background: transparent; }
        .Attribute-Right::-webkit-scrollbar-thumb { background: #dcdfe6; border-radius: 4px; }
    }
    
    .Attribute-preview-area {
        position: relative;
        width: 100%;
        display: flex;
        align-items: flex-start;
        justify-content: center;
        background: #f4f6f8;
        border-radius: 0;
        border: 1px solid #e1e4e8;
        padding: 0;
        box-shadow: inset 0 2px 10px rgba(0,0,0,0.02);
        overflow: hidden;
    }
    .Attribute-preview-area img, .Attribute-preview-area canvas.Attribute-previewImg {
        max-width: 100%;
        max-height: 650px;
        width: auto;
        height: auto;
        display: block;
        box-shadow: 0 4px 16px rgba(0,0,0,0.12);
        cursor: zoom-in;
    }
    .Attribute-preview-area canvas.Attribute-previewImg:not(.is-ready) { min-width: 320px; min-height: 220px; background: #e9edf1; }
    
    .Form-group { margin-bottom: 15px; }
    .Form-group label { font-size: 13px; font-weight: 600; color: #5c6b77; margin-bottom: 6px; display: block; }
    .FormControl {
        background: #fff; border: 1px solid #dcdfe6; border-radius: 8px;
        padding: 10px 12px; font-size: 14px; color: #333; box-shadow: 0 2px 6px rgba(0,0,0,0.02);
        transition: all 0.2s ease; width: 100%; height: auto; min-height: 42px; line-height: 1.5; box-sizing: border-box;
    }
    .Attribute-strip { display: flex; gap: 8px; overflow-x: auto; padding: 10px 2px 6px; margin-top: 10px; width: 100%; scroll-behavior: smooth; touch-action: pan-x; }
    .Attribute-strip::-webkit-scrollbar { height: 6px; } .Attribute-strip::-webkit-scrollbar-thumb { background: #dcdfe6; border-radius: 4px; }
    .Attribute-thumb { position: relative; flex: 0 0 auto; width: 84px; height: 62px; border-radius: 8px; overflow: hidden; border: 2px solid transparent; cursor: grab; user-select: none; touch-action: none; background: #e9edf1; transition: transform .12s ease, border-color .12s ease, opacity .12s; }
    .Attribute-thumb canvas { width: 100%; height: 100%; display: block; pointer-events: none; }
    .Attribute-thumb b { position: absolute; left: 4px; top: 4px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; background: rgba(0,0,0,.65); color: #fff; font-size: 11px; line-height: 18px; text-align: center; }
    .Attribute-thumb.is-active { border-color: var(--primary-color, #1565c0); }
    .Attribute-thumb.is-dragging { opacity: .45; cursor: grabbing; }
    .Attribute-thumb.is-target { transform: scale(1.06); border-color: #f59e0b; }
    .Attribute-thumbPh { display: flex; width: 100%; height: 100%; align-items: center; justify-content: center; color: #94a3b8; }
    .FormControl:focus { border-color: var(--primary-color, #1565c0); box-shadow: 0 0 0 3px rgba(33, 150, 243, 0.15); outline: none; }
    .AttributeModal .FormControl { transition: border-color .15s ease, box-shadow .15s ease; }
    .Attribute-Right.is-ai-checking .FormControl:placeholder-shown { border-color: color-mix(in srgb, var(--primary-color) 35%, transparent); }
    .Attribute-Right.is-ai-checking .FormControl::placeholder { color: var(--primary-color); font-style: italic; }
`;



function escapeRe(v) {
  return String(v || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Metni seçenekler arasında en iyi eşleşene bağlar (birebir → içerme → ortak kelime) */
function bestMatch(text, options) {
  // Sunucu adı zaten sitenin listesine bağlar; burada yalnız kesin karşılık aranır. Birden çok model uyuyorsa
  // ("Tourismo") rastgele biri seçilmez, kutu boş kalır.
  const norm = (v) => String(v || '').toLocaleLowerCase('tr-TR').replace(/[^a-z0-9çğıöşü]+/g, ' ').trim();
  const t = norm(text);
  if (!t) return '';
  const exact = options.find((o) => norm(o) === t);
  if (exact) return exact;
  const has = (long, short) => (' ' + long + ' ').includes(' ' + short + ' ');
  const near = options.filter((o) => has(norm(o), t));
  return near.length === 1 ? near[0] : '';
}

/** Framio AI için görseli en fazla 2048 px JPEG'e (sunucu aracın yakın parçalarını bundan keser) küçültür (başarısızsa özgün dosya) */
// Hızlı ve doğruluk kipi aynı küçültülmüş görseli paylaşır (dosya başına bir kez çözülür)
const shrunk = new WeakMap();
function shrinkForAi(file, max = 2048) {
  if (!file || !window.createImageBitmap || !/^image\//.test(file.type || 'image/')) return Promise.resolve(file);
  if (shrunk.has(file)) return shrunk.get(file);
  // Tam çözünürlükte çözmek yerine tarayıcı arka planda doğrudan küçük boyutta çözer (telefonda çok daha hafif)
  const p = createImageBitmap(file, { resizeWidth: max, resizeQuality: 'high' })
    .then((bmp) => {
      const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      // OffscreenCanvas: JPEG kodlaması ana iş parçacığını kilitlemez (telefonda pencere gecikmez)
      if (typeof OffscreenCanvas === 'function') {
        const oc = new OffscreenCanvas(w, h);
        oc.getContext('2d').drawImage(bmp, 0, 0, w, h);
        if (bmp.close) bmp.close();
        return oc.convertToBlob({ type: 'image/jpeg', quality: 0.82 }).catch(() => file);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(bmp, 0, 0, w, h);
      if (bmp.close) bmp.close();
      return new Promise((resolve) => canvas.toBlob((b) => resolve(b || file), 'image/jpeg', 0.82));
    })
    .catch(() => file);
  shrunk.set(file, p);
  return p;
}

/**
 * Framio AI isteği: dosya seçilince (imza ekranı açılırken) başlatılır, aynı dosya için tekrar istenirse
 * süren/biten istek paylaşılır. Böylece künye penceresi açıldığında sonuç çoğunlukla hazırdır.
 */
const aiRequests = new WeakMap();
const aiDeep = new WeakMap();
export function prefetchAi(file, deep = false, hintBrand = '') {
  const store = deep ? aiDeep : aiRequests;
  if (!file || app.forum.attribute('framio-upload-exif.ai_enabled') === '0') return null;
  if (store.has(file)) return store.get(file);
  const formData = new FormData();
  if (deep) formData.append('deep', '1');
  if (hintBrand) formData.append('hint_brand', hintBrand);
  // İçerik Paylaş'ta şehir içi konusu baştan seçildiyse yapay zekâ hat ve filo kodunu da arar
  const quick = window.__framioActiveQuickShare;
  const discussion = quick
    ? (isCityDiscussion(quick.selectedDiscussion) ? quick.selectedDiscussion : null)
    : app.current && typeof app.current.get === 'function' ? app.current.get('discussion') : null;
  if (discussion && discussion.id) {
    formData.append('discussion_id', discussion.id());
    const tags = discussion.tags && discussion.tags();
    const slug = Array.isArray(tags) && tags[0] && tags[0].slug ? tags[0].slug() : '';
    if (slug) formData.append('tag_slug', slug);
  }
  const p = shrinkForAi(file).then((small) => {
    formData.append('image', small, 'ai.jpg');
    // Küçültülen görselde EXIF kalmaz: GPS ve çekim zamanı için dosyanın başı ayrıca gider
    if (file.slice) formData.append('exif_head', file.slice(0, 256 * 1024), 'head.jpg');
    if (file.name) formData.append('file_name', file.name);
    return app.request({ method: 'POST', url: app.forum.attribute('apiUrl') + '/framio-media/analyze-ai', body: formData });
  });
  p.catch(() => store.delete(file));
  store.set(file, p);
  return p;
}

/** Yazım standardı (admin): alan → (katlanmış varyant → doğru yazım); sunucudaki CanonRules ile aynı kurallar */
const FOLD_MAP = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'i̇': 'i' };
const foldName = (s) => String(s || '').toLocaleLowerCase('tr').replace(/i̇|[çğıöşü]/g, (c) => FOLD_MAP[c] || c).replace(/[^a-z0-9]+/g, ' ').trim();
let canonCache = null;
function canonRules() {
  const raw = app.forum.attribute('framio-upload-exif.canon_rules') || '';
  if (canonCache && canonCache.raw === raw) return canonCache.map;
  const fields = { firma: 'company', marka: 'brand', model: 'model', yer: 'location' };
  const map = {};
  raw.split(/\r?\n/).forEach((line) => {
    const m = line.match(/^\s*(firma|marka|model|yer)\s*:\s*(.+?)\s*=>\s*(.+?)\s*$/i);
    if (!m) return;
    const f = fields[m[1].toLowerCase()];
    m[2].split(',').forEach((v) => { const k = foldName(v); if (k && k !== foldName(m[3])) (map[f] = map[f] || {})[k] = m[3].trim(); });
  });
  canonCache = { raw, map };
  return map;
}
export function canonValue(field, value) {
  const v = String(value || '').trim();
  if (!v) return value;
  const r = canonRules()[field];
  return (r && r[foldName(v)]) || value;
}

export default class AttributeModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);

    this.injectStyles();
    if (this.attrs.only !== 'signature') loadNames();

    const initial = this.attrs.initialValues || {};
    this.editMode = Boolean(this.attrs.editMode);
    this.editImages = Array.isArray(this.attrs.editImages) ? this.attrs.editImages : [];
    this.files = this.attrs.files || [];
    this.editCount = this.editMode ? Math.max(this.editImages.length, this.attrs.editBlockCount || 1) : this.files.length;
    this.session = this.attrs.session || {};
    this.isConfirmed = false;
    this.saving = false;
    this._rawBrandModel = initial._rawBrandModel || '';
    
    this.previewUrl = Stream(null);
    this.isZoomed = Stream(false);

    // === TEK / BİRDEN ÇOK AÇIKLAMA (çoklu fotoğraf) ===
    // single: tek künye tüm fotoğraflar için (varsayılan, eski davranış)
    // multi : her fotoğrafın kendi künyesi; önizlemede kaydırınca bir
    //         künye formu boş gelir (çekim yeri/yılı korunur, plaka dosya adından).
    const totalCount = this.itemCount();
    this.captionMode = Stream(initial.captionMode === 'multi' && totalCount > 1 ? 'multi' : 'single');
    this.photoIndex = Math.min(initial.photoIndex || 0, Math.max(0, totalCount - 1));
    this.photoData = Array.isArray(initial.photoData) ? initial.photoData.map(d => (d ? JSON.parse(JSON.stringify(d)) : null)) : [];
    this.previewUrls = [];

    if (totalCount > 0) {
        this.showPhoto(this.photoIndex);
    }

    // Dosya adından plaka çekme
    const filename = (this.session.result && this.session.result.customFileNames) 
        ? this.session.result.customFileNames[0] 
        : (this.files[0] ? this.files[0].name : '');
    
    let initialPlate = initial.plate || '';
    if (!initialPlate && filename) {
        const match = filename.match(/([0-9]{2})\s*([A-Za-z]{1,3})\s*([0-9]{2,4})/);
        if (match) {
            initialPlate = match[1] + ' ' + match[2].toUpperCase() + ' ' + match[3];
        }
    }

    this.company = Stream(initial.company || '');
    this.plate = Stream(initialPlate);
    this.brand = Stream(initial.brand || '');
    this.model = Stream(initial.model || '');
    this.location = Stream(initial.location || '');
    this.year = Stream(initial.year || '');

    // Gönderi Özelleştirme (Müzik & Konum)
    this.customMusic = Stream(initial.customMusic || null);
    this.customGps = Stream(initial.customGps || null);
    // Birden Çok modunda müzik/konum: 'all' tüm gönderiye, 'photo' her fotoğrafa ayrı
    this.customScope = Stream(initial.customScope === 'photo' ? 'photo' : 'all');
    // Son kullanılan konum (1 tıkla doldurma için)
    this.lastUsedLocation = null;
    try {
        const rawRec = localStorage.getItem('framio_recent_map_locations');
        const recList = rawRec ? JSON.parse(rawRec) : [];
        if (Array.isArray(recList) && recList.length > 0 && recList[0].lat && recList[0].lon) {
            this.lastUsedLocation = recList[0];
        }
    } catch (e) {}

    // ŞEHİRİÇİ ULAŞIM ALANLARI
    this.city = Stream(initial.city || '');
    this.route = Stream(initial.route || '');
    this.fleetCode = Stream(initial.fleetCode || '');
    this.cityList = [];
    this.cityRoutes = [];
    this.isLoadingCityRoutes = false;
    this.isCustomCity = false;
    this.isCustomRoute = false;
    this.isAnalyzingAi = false;

    // === DİNAMİK KATEGORİ ŞEMASI ===
    this.categorySchema = null;
    this.dynamicFields = {}; // Dinamik alanların değerlerini tutar
    this.isLoadingSchema = false;

    // Şehiriçi Modu Kontrolü
    const isGlobalContext = Boolean(this.attrs.globalContext || window.__framioActiveQuickShare);
    this._currentTagSlugs = []; // Konunun tag slug'ları
    this.isCityMode = Boolean(this.attrs.cityMode);
    if (!isGlobalContext) {
        const discussion = app.current && typeof app.current.get === 'function' ? app.current.get('discussion') : null;
        const tags = discussion && typeof discussion.tags === 'function' ? discussion.tags() : null;
        if (Array.isArray(tags)) this._currentTagSlugs = tags.map(t => (t && typeof t.slug === 'function') ? t.slug() : '').filter(Boolean);
        if (this.attrs.cityMode === undefined) this.isCityMode = isCityDiscussion(discussion) || isCitySlug(window.location.pathname);
    }

    if (this.isCityMode) {
        this.loadCitiesAndRoutes();
    }
    this.syncCityMode();

    // Dinamik kategori şeması yüklemeyi dene (haritadan dönüşte önbellekten anında kullan)
    if (this.attrs.fromCustomize && this.attrs.cachedCategorySchema) {
        this.categorySchema = this.attrs.cachedCategorySchema;
        this.dynamicFields = initial.dynamicFields ? { ...initial.dynamicFields } : {};
    } else {
        this.loadCategorySchema();
    }

    // İlk görselden EXIF Yılı çekme
    if (!this.editMode && !this.attrs.fromCustomize && !initial.year && this.files.length > 0) {
        this.readExifYear(this.files[0]);
    }

    this.taxonomy = [];
    this.availableModels = [];
    if (this.attrs.fromCustomize && Array.isArray(this.attrs.cachedTaxonomy) && this.attrs.cachedTaxonomy.length > 0) {
        this.taxonomy = this.attrs.cachedTaxonomy;
        this.isLoadingTaxonomy = false;
        this.updateModels(this.brand());
    } else {
        this.isLoadingTaxonomy = true;
        this.loadTaxonomy();
    }

    // Otomatik Framio AI Analizi (Anlık Doldurma)
    // Framio AI durumu + yükleme çubuğu gibi ilerleyen yüzde (yanıt akışı olmadığından süreye göre; yanıt gelince %100)
    const aiState = Stream('idle'); // 'idle' | 'analyzing' | 'success' | 'error'
    this.aiPct = 0;
    this.aiBarVisible = false;
    this.aiStatus = (v) => {
        if (v === undefined) return aiState();
        const prev = aiState();
        aiState(v);
        if (v === 'analyzing') {
            clearInterval(this.aiTimer);
            clearTimeout(this.aiHide);
            this.aiPct = 0;
            this.aiBarVisible = true;
            const t0 = Date.now();
            this.aiTimer = setInterval(() => {
                this.aiPct = Math.min(95, Math.round(95 * (1 - Math.exp(-(Date.now() - t0) / 2200))));
                m.redraw();
            }, 120);
        } else if (prev === 'analyzing') {
            clearInterval(this.aiTimer);
            this.aiPct = 100;
            // Sonuç kısa süre çubukta kalır; doldurulan alan yoksa kendiliğinden kapanır
            this.aiHide = setTimeout(() => { if (aiState() !== 'analyzing') { this.aiBarVisible = v === 'success' || v === 'error'; m.redraw(); } }, v === 'idle' ? 1200 : 0);
        } else if (v === 'idle') {
            this.aiBarVisible = false;
        }
        return v;
    };
    this.aiMessage = Stream('');
    if (this.attrs.fromCustomize && Array.isArray(this.attrs.cachedTaxonomy) && this.attrs.cachedTaxonomy.length > 0) {
        this.taxonomy = this.attrs.cachedTaxonomy;
        this.isLoadingTaxonomy = false;
        this.updateModels(this.brand());
    }
    if (this.attrs.fromCustomize && initial.dynamicFields && typeof initial.dynamicFields === 'object') {
        this.dynamicFields = { ...initial.dynamicFields };
    }
    if (!this.editMode && !this.attrs.fromCustomize && app.forum.attribute('framio-upload-exif.ai_enabled') !== '0' && this.files.length > 0) {
        this.autoAnalyzeWithAi();
    }

    this.onsubmitCallback = this.attrs.onsubmit;
    this.onskipCallback = this.attrs.onskip;
    this.onInfoCallback = this.attrs.onInfo;
    this.oncancelCallback = this.attrs.oncancel;
    this.ongobackCallback = this.attrs.ongoback;

    this.initCrosspost();
  }

  // === ORTAK PAYLAŞ (Framio Network Crosspost) ===
  // Aktarım penceresi yükleme sırasında açılır (ertelenmiş mod): hedef site, konu
  // ve imza burada seçilir, gönderi yayımlanınca crosspostOnPublish.js aktarır.
  initCrosspost() {
      this.crosspostNodes = null;
      this.crosspost = (this.attrs.session && this.attrs.session.crosspost) || { mode: 'off', payload: null };
      if (!window.flarum || !flarum.extensions || !flarum.extensions['framio-network-crosspost'] || !app.session.user) return;
      if (!window.__framioCrosspostNodesPromise) {
          window.__framioCrosspostNodesPromise = app.request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/crosspost/nodes' })
              .catch((err) => { window.__framioCrosspostNodesPromise = null; throw err; });
      }
      window.__framioCrosspostNodesPromise
          .then((res) => {
              if (!res || !res.can_crosspost || !(res.nodes || []).length) return;
              this.crosspostNodes = res.nodes;
              m.redraw();
          })
          .catch(() => {});
  }

  syncCrosspost() {
      if (this.attrs.session) this.attrs.session.crosspost = { ...this.crosspost };
  }

  crosspostActive() {
      return !!(this.crosspost && this.crosspost.mode === 'payload' && this.crosspost.payload);
  }

  openCrosspost() {
      let CrosspostModal = null;
      try {
          const mod = flarum.reg.get('framio-network-crosspost', 'forum/components/CrosspostModal');
          CrosspostModal = mod && (mod.default || mod);
      } catch (e) {}
      if (!CrosspostModal) return;

      // Yanıt yazılıyorsa bulunulan tartışma (eşleşme için); yeni konuda yok
      const body = app.composer && app.composer.body;
      const discussion = (body && body.attrs && body.attrs.discussion) || null;
      const previewImages = this.files.map((f, i) => fileUrl(f));

      app.modal.show(CrosspostModal, {
          deferred: true,
          discussion,
          isReply: !!discussion,
          previewImages,
          previewKunye: this.crosspostKunye(),
          initialPayload: this.crosspostActive() ? this.crosspost.payload : null,
          onconfirm: (payload) => {
              this.crosspost = payload ? { mode: 'payload', payload } : { mode: 'off', payload: null };
              this.syncCrosspost();
              m.redraw();
          },
      }, true); // üst üste: künye formu açık kalır
  }

  /** Her fotoğrafın o anki künyesi (aktarma ekranındaki önizleme ve siteye özel künye için) */
  crosspostKunye() {
      try {
          const text = this.isMulti() ? this.buildPerPhotoTexts(false) : this.wrapKunye(this.prepareData(), false);
          return Array.isArray(text) ? text.map((t) => String(t || '')) : this.files.map(() => String(text || ''));
      } catch (e) { return []; }
  }

  clearCrosspost(e) {
      if (e) e.stopPropagation();
      this.crosspost = { mode: 'off', payload: null };
      this.syncCrosspost();
  }
  hide() {
      if (!this.isConfirmed) {
          if (confirm("Yükleme İşlemi İptal Edilecektir. Onaylıyor Musunuz?")) {
              if (this.oncancelCallback) this.oncancelCallback();
              super.hide();
          }
      } else {
          super.hide();
      }
  }

  readExifYear(file) {
      const reader = new FileReader();
      reader.onload = (e) => {
          const view = new DataView(e.target.result);
          if (view.getUint16(0, false) !== 0xFFD8) return; // Not JPEG
          let offset = 2;
          while (offset < view.byteLength - 2) {
              if (view.getUint16(offset, false) === 0xFFE1) { // APP1 EXIF
                  const exifOffset = offset + 4;
                  const tiffOffset = exifOffset + 6; // Skip "Exif\0\0"
                  const isLittle = view.getUint16(tiffOffset, false) === 0x4949;
                  const idfOffset = view.getUint32(tiffOffset + 4, isLittle);
                  
                  const parseIfd = (startOffset) => {
                      const tags = view.getUint16(startOffset, isLittle);
                      for (let i = 0; i < tags; i++) {
                          const tagOffset = startOffset + 2 + (i * 12);
                          if (view.getUint16(tagOffset, isLittle) === 0x9003) { // DateTimeOriginal
                              const valOffset = view.getUint32(tagOffset + 8, isLittle);
                              let dateString = '';
                              for (let j = 0; j < 4; j++) dateString += String.fromCharCode(view.getUint8(tiffOffset + valOffset + j));
                              if (dateString && !isNaN(parseInt(dateString))) {
                                  this.year(dateString);
                                  m.redraw();
                              }
                              return true;
                          }
                      }
                      return false;
                  };

                  const ifd0 = tiffOffset + idfOffset;
                  const tags = view.getUint16(ifd0, isLittle);
                  for (let i = 0; i < tags; i++) {
                      const tagOffset = ifd0 + 2 + (i * 12);
                      if (view.getUint16(tagOffset, isLittle) === 0x8769) { // Exif Offset
                          parseIfd(tiffOffset + view.getUint32(tagOffset + 8, isLittle));
                          break;
                      }
                  }
                  break;
              }
              offset += 2 + view.getUint16(offset + 2, false);
          }
      };
      reader.readAsArrayBuffer(file.slice(0, 128 * 1024));
  }

  injectStyles() {
      if (!document.getElementById('attribute-modal-css')) {
          const style = document.createElement('style');
          style.id = 'attribute-modal-css';
          style.innerHTML = CUSTOM_CSS;
          document.head.appendChild(style);
      }
  }

  // Dinamik kategori şemasını API'den yükle
  loadCategorySchema() {
      if (!this._currentTagSlugs || this._currentTagSlugs.length === 0) return;

      // Her tag slug için kategori şeması ara, ilk eşleşeni kullan
      const trySlug = (index) => {
          if (index >= this._currentTagSlugs.length) return;
          const slug = this._currentTagSlugs[index];

          this.isLoadingSchema = true;
          const discussionId = this.discussion ? this.discussion.id() : null;
          app.request({
              method: 'GET',
              url: app.forum.attribute('apiUrl') + '/framio-media/category-schemas',
              params: { tag_slug: slug, discussion_id: discussionId }
          }).then(res => {
              this.isLoadingSchema = false;
              if (res.data && res.data.fields_config) {
                  this.categorySchema = res.data;
                  const fieldsConfig = typeof res.data.fields_config === 'string'
                      ? JSON.parse(res.data.fields_config)
                      : res.data.fields_config;

                  // Dinamik alan değerlerini başlat
                  if (Array.isArray(fieldsConfig)) {
                      fieldsConfig.forEach(f => {
                          if (!this.dynamicFields[f.key]) {
                              // Mevcut uyumlu alanlarla eşleştir
                              if (f.key === 'company' && this.company()) this.dynamicFields[f.key] = this.company();
                              else if (f.key === 'plate' && this.plate()) this.dynamicFields[f.key] = this.plate();
                              else if (f.key === 'brand' && this.brand()) this.dynamicFields[f.key] = this.brand();
                              else if (f.key === 'model' && this.model()) this.dynamicFields[f.key] = this.model();
                              else if (f.key === 'location' && this.location()) this.dynamicFields[f.key] = this.location();
                              else if (f.key === 'year' && this.year()) this.dynamicFields[f.key] = this.year();
                              else if (f.key === 'city' && this.city()) this.dynamicFields[f.key] = this.city();
                              else if (f.key === 'route' && this.route()) this.dynamicFields[f.key] = this.route();
                              else if (f.key === 'fleetCode' && this.fleetCode()) this.dynamicFields[f.key] = this.fleetCode();
                              else this.dynamicFields[f.key] = '';
                          }
                      });

                      // Şehir seçici varsa şehirleri yükle
                      if (fieldsConfig.some(f => f.type === 'city_select') && !this.isCityMode) {
                          this.loadCitiesAndRoutes();
                      }
                  }
                  m.redraw();
              } else {
                  // Bu slug'da bulunamadı, sonraki slug'ı dene
                  trySlug(index + 1);
              }
          }).catch(() => {
              this.isLoadingSchema = false;
              trySlug(index + 1);
          });
      };

      trySlug(0);
  }

  autoAnalyzeWithAi() {
      if (!this.files || this.files.length === 0) return;
      this.isAnalyzingAi = true;
      this.aiStatus('analyzing');
      this.aiMessage('Yapay zeka görseli analiz ediyor ve künye bilgilerini dolduruyor...');
      m.redraw();

      // Analiz genelde imza ekranında başlamış olur (prefetchAi); burada hazır sonuç alınır
      const aiFile = this.files[0];
      (prefetchAi(aiFile) || Promise.reject()).then(res => {
          this.isAnalyzingAi = false;
          if (res && res.success === false) {
              // Yapılandırılmamış / kapalı: kullanıcıya hiçbir şey gösterme
              this.aiStatus(res.error ? 'error' : 'idle');
              this.aiMessage(res.error ? 'Yapay zeka şu an yanıt veremedi; alanları elle doldurabilirsiniz.' : '');
              if (res.error && app.session.user && app.session.user.isAdmin()) this.aiMessage(res.error);
              m.redraw();
              return;
          }
          if (res && res.data) {
              // Tek ekranlı pencerede bu sırada başka fotoğrafın künyesi açık olabilir: sonuç kendi fotoğrafına yazılır
              const back = this.aiTarget ? this.aiTarget(aiFile) : null;
              if (back === false) { this.aiStatus('idle'); m.redraw(); return; }
              const ai = res.data;
              // AI'nın ham marka/modeli: kullanıcı onayda değiştirirse yazım eşlemesi öğrenilir
              this.aiRaw = { brand: ai.brand || '', model: ai.model || ai.model_guess || '' };
              let filledCount = 0;
              const aiKeys = ['company', 'plate', 'brand', 'model', 'location', 'year', 'city', 'route', 'fleetCode'];
              const before = aiKeys.map((k) => String(this[k]() || ''));
              const dynBefore = Object.assign({}, this.dynamicFields);

              // 1. Standart alanları doldur
              if (ai.company && (!this.company() || (res.history || []).includes('plate'))) {
                  this.company(ai.company);
                  filledCount++;
              }
              if (ai.plate && (!this.plate() || (res.history || []).includes('plate'))) {
                  this.plate(ai.plate);
                  filledCount++;
              }
              // Marka/model listesi varsa yapay zekanın yazımı listedeki seçeneğe eşlenir
              // (aksi halde açılır liste boş görünür). Geçmişten gelen bilgi varsa önceliklidir.
              const fromHistory = (res.history || []).includes('plate');
              if (ai.brand && (!this.brand() || fromHistory || this.isDefaultBrand)) {
                  const brands = this.getSortedBrands ? this.getSortedBrands() : [];
                  const brand = brands.length ? bestMatch(ai.brand, brands) : ai.brand;
                  if (brand) {
                      // Kendiliğinden gelen ilk markanın tek modeli de kendiliğinden dolmuş olabilir: marka değişince o model kalmasın
                      if (this.isDefaultBrand && brand !== this.brand()) {
                          this.model('');
                          if (this.dynamicFields) this.dynamicFields.model = '';
                      }
                      this.isDefaultBrand = false;
                      this.brand(brand);
                      this.updateModels(brand);
                      filledCount++;
                  }
              }
              if (ai.model && (!this.model() || fromHistory)) {
                  const options = (this.availableModels || []).map((x) => x.model);
                  const name = String(ai.model).replace(new RegExp('^' + escapeRe(this.brand()) + '\\s+', 'i'), '');
                  // Kesinleşmiş model bu konunun listesinde yoksa da yazılır
                  const model = (options.length ? bestMatch(name, options) : ai.model) || (res.vehicle && res.vehicle.sure ? name : '');
                  if (model) {
                      this.model(model);
                      filledCount++;
                  }
              }

              if ((ai.location || ai.location_guess) && !this.location()) {
                  const loc = ai.location || ai.location_guess;
                  this.aiCityBus = Boolean(ai.city_bus);
                  this.syncCityMode();
                  // Şehir içinde il ayrı alandadır; yalnız il bulunduysa çekim yeri boş kalır, öneriler açılabilsin
                  if (!(this.isCityMode && isModernView() && fold(loc) === fold(ai.city))) {
                      this.location(loc);
                      this.aiFilledLocation = true;
                  }
                  if (!this.city()) this.city(ai.city || loc);
                  filledCount++;
              }
              if (ai.gps && ai.gps.lat && ai.gps.lon && !this.customGps()) {
                  this.customGps({ lat: Number(ai.gps.lat), lon: Number(ai.gps.lon), source: ai.gps.source || 'ai' });
              }
              if ((ai.year || ai.year_guess) && !this.year()) {
                  this.year(ai.year || ai.year_guess);
                  filledCount++;
              }
              if (ai.city && !this.city()) {
                  this.city(ai.city);
                  filledCount++;
              }
              if (ai.route && !this.route()) {
                  this.route(ai.route);
                  filledCount++;
              }
              if (ai.fleetCode && !this.fleetCode()) {
                  this.fleetCode(ai.fleetCode);
                  filledCount++;
              }
              this.aiCityBus = Boolean(ai.city_bus);
              this.syncCityMode();
              if (this.isCityMode && this.city()) this.loadRoutesForCity(this.city());

              // 2. Dinamik şema alanlarını doldur (Kategoriye özel alanlar)
              Object.keys(ai).forEach(key => {
                  if (key !== 'model_guess' && ai[key] && !this.dynamicFields[key]) {
                      this.dynamicFields[key] = String(ai[key]).trim();
                  }
              });

              // Yapay zekânın doldurduğu değerler: bu değeri taşıyan kutular kalın kenarlıkla işaretlenir
              this.aiFilledVals = new Set();
              aiKeys.forEach((k, i) => { const v = String(this[k]() || '').trim(); if (v && v !== before[i].trim()) this.aiFilledVals.add(v); });
              Object.keys(this.dynamicFields).forEach((k) => { const v = String(this.dynamicFields[k] || '').trim(); if (v && dynBefore[k] !== this.dynamicFields[k]) this.aiFilledVals.add(v); });

              this.aiVehicle = res.vehicle || null;
              this.aiPlaces = res.place_options || [];
              this.aiPlaceGuess = res.place_guess || '';
              this.aiStatus(filledCount || (this.aiVehicle && this.aiVehicle.options.length) ? 'success' : 'idle');
              const hist = res.history || [];
              const locLabel = { gps: 'çekim yeri fotoğrafın GPS bilgisinden', session: 'çekim yeri aynı çekim oturumundaki fotoğraflarınızdan', similar: 'çekim yeri forumdaki %' + Math.round(((res.similar && res.similar.score) || 0) * 100) + ' benzeyen fotoğraftan', ai_guess: 'çekim yeri tahmin, lütfen kontrol edin' }[res.location_source];
              const source = (locLabel ? ' · ' + locLabel : '') + (hist.includes('plate') ? ' (plaka forumda kayıtlı, bilgiler o künyeden)' : '');
              const adminErr = (res.ai_error && app.session && app.session.user && app.session.user.isAdmin && app.session.user.isAdmin()) ? ' · AI hatası: ' + res.ai_error : '';
              this.aiMessage((filledCount ? `${filledCount} alan dolduruldu${source}, kontrol etmeyi unutmayın.` : '') + adminErr);
              if (back) back();
          } else {
              this.aiStatus('idle');
          }
          m.redraw();
      }).catch(err => {
          this.isAnalyzingAi = false;
          if (app.session && app.session.user && app.session.user.isAdmin && app.session.user.isAdmin()) {
              const status = err && (err.status || (err.xhr && err.xhr.status));
              const detail = (err && err.response && (err.response.error || (err.response.errors && err.response.errors[0] && (err.response.errors[0].detail || err.response.errors[0].code)))) || (err && err.message) || 'Bilinmeyen hata';
              this.aiStatus('error');
              this.aiMessage(`AI hatası${status ? ' (HTTP ' + status + ')' : ''}: ${detail}`);
          } else {
              this.aiStatus('idle');
              this.aiMessage('');
          }
          m.redraw();
      });
  }

  // === ÇOKLU AÇIKLAMA YARDIMCILARI ===
  itemCount() {
      return this.editMode ? this.editCount : this.files.length;
  }

  isMulti() {
      return this.itemCount() > 1 && this.captionMode() === 'multi';
  }

  showPhoto(i) {
      if (this.editMode) {
          this.previewUrl(this.editImages[i] || this.editImages[0] || null);
          return;
      }
      if (!this.files[i]) return;
      // Arka planda küçültülmüş önizleme (imza modalında hazırlandıysa anında gelir)
      // Dosyanın paylaşılan adresi (imza modalında açılan görsel tarayıcı önbelleğinden anında gelir)
      this.previewUrls[i] = fileUrl(this.files[i]);
      this.previewUrl(this.previewUrls[i]);
      warm(this.files[i + 1]);
  }

  /** Künye alanlarının anlık kopyası (müzik/konum gönderi geneli olduğu için dahil değil) */
  snapshot() {
      return {
          company: this.company(), plate: this.plate(), brand: this.brand(), model: this.model(),
          location: this.location(), year: this.year(),
          city: this.city(), route: this.route(), fleetCode: this.fleetCode(),
          dynamicFields: { ...(this.dynamicFields || {}) },
          customMusic: this.customMusic(), customGps: this.customGps(),
      };
  }

  restoreSnapshot(s, quiet = false) {
      if (!s) return;
      this.company(s.company || ''); this.plate(s.plate || ''); this.brand(s.brand || ''); this.model(s.model || '');
      this.location(s.location || ''); this.year(s.year || '');
      this.city(s.city || ''); this.route(s.route || ''); this.fleetCode(s.fleetCode || '');
      this.dynamicFields = { ...(s.dynamicFields || {}) };
      if (this.customScope && this.customScope() === 'photo') { this.customMusic(s.customMusic || null); this.customGps(s.customGps || null); }
      if (!quiet && this.taxonomy && this.taxonomy.length) this.updateModels(s.brand || this.dynamicFields.brand || '');
  }

  plateFromFileName(i) {
      const names = this.session.result && this.session.result.customFileNames;
      const name = (names && names[i]) || (this.files[i] ? this.files[i].name : '');
      const match = name && name.match(/([0-9]{2})\s*([A-Za-z]{1,3})\s*([0-9]{2,4})/);
      return match ? match[1] + ' ' + match[2].toUpperCase() + ' ' + match[3] : '';
  }

  setCaptionMode(mode) {
      if (mode === this.captionMode()) return;
      if (mode === 'multi') {
          // Şu anki bilgiler ilk fotoğrafın künyesi olur
          this.photoData = [];
          this.photoData[0] = this.snapshot();
          this.photoIndex = 0;
          this.showPhoto(0);
      } else {
          // Tek açıklamaya dönüşte ilk fotoğrafın künyesi ortak künye olur
          if (this.photoData[0]) this.restoreSnapshot(this.photoData[0]);
          this.photoIndex = 0;
          this.showPhoto(0);
          this.customScope('all');
      }
      this.captionMode(mode);
      m.redraw();
  }

  /** Önizlemede gezinme: Birden Çok'ta künyesiyle birlikte, Tek'te yalnızca görsel */
  navPhoto(i) {
      if (i < 0 || i >= this.itemCount() || i === this.photoIndex) return;
      if (this.isMulti()) return this.goToPhoto(i);
      this.photoIndex = i;
      this.showPhoto(i);
      m.redraw();
  }

  /**
   * Fotoğrafı from → to konumuna taşır. Fotoğrafa bağlı her dizi (dosya, önizleme, künye, imza seçimi,
   * dosya adı) birlikte taşınır; arka planda süren yüklemeler ilk sıraya göre kaydedildiği için
   * session.order eşlemesi tutulur ve gönderiye eklerken bu sıra uygulanır (UploadButton.finishProcess).
   */
  movePhoto(from, to) {
      const n = this.files.length;
      if (from === to || from < 0 || to < 0 || from >= n || to >= n) return;
      if (this.isMulti()) this.photoData[this.photoIndex] = this.snapshot();

      const move = (arr) => {
          if (!Array.isArray(arr)) return;
          while (arr.length < n) arr.push(undefined);
          const [item] = arr.splice(from, 1);
          arr.splice(to, 0, item);
      };
      const current = this.photoIndex;
      move(this.files); // session.fileList ile aynı dizi
      move(this.previewUrls);
      move(this.photoData);
      const res = this.session && this.session.result;
      if (res) { move(res.selections); move(res.customFileNames); move(res.watermarkUrls); }
      if (this.session) {
          if (!this.session.order) this.session.order = Array.from({ length: n }, (_, k) => k);
          move(this.session.order);
      }

      // Seçili fotoğraf yerinde kalır (yalnızca konumu değişir)
      const next = current === from ? to : (from < current && to >= current ? current - 1 : (from > current && to <= current ? current + 1 : current));
      this.photoIndex = next;
      this.showPhoto(next);
      m.redraw();
  }

  /** Önizleme altında kaydırılabilir, sürükle-bırak ile sıralanabilir küçük resim şeridi */
  renderPhotoStrip() {
      if (this.editMode) {
          return (
              <div className="Attribute-strip" oncreate={(v) => { this._stripEl = v.dom; }}>
                  {Array.from({ length: this.editCount }).map((_, i) => {
                      const imgUrl = this.editImages[i] || this.editImages[0] || '';
                      return (
                          <div key={'edit-thumb-' + i}
                              className={'Attribute-thumb' + (i === this.photoIndex ? ' is-active' : '')}
                              data-index={i}
                              title={(i + 1) + '. künye / fotoğraf'}
                              onclick={() => this.navPhoto(i)}>
                              {imgUrl ? <img src={imgUrl} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : null}
                              <b>{i + 1}</b>
                          </div>
                      );
                  })}
              </div>
          );
      }
      const drag = this._drag;
      return (
          <div className="Attribute-strip" oncreate={(v) => { this._stripEl = v.dom; }}>
              {this.files.map((file, i) => {
                  const isDragging = drag && drag.active && drag.from === i;
                  const isTarget = drag && drag.active && drag.over === i && drag.from !== i;
                  return (
                      <div key={file.name + ':' + file.size + ':' + file.lastModified}
                          className={'Attribute-thumb' + (i === this.photoIndex ? ' is-active' : '') + (isDragging ? ' is-dragging' : '') + (isTarget ? ' is-target' : '')}
                          data-index={i}
                          title={(i + 1) + '. fotoğraf — sürükleyerek sıralayın'}
                          onpointerdown={(e) => this.stripPointerDown(e, i)}>
                          <canvas oncreate={(v) => drawThumb(v.dom, file)} onupdate={(v) => drawThumb(v.dom, file)}></canvas>
                          <b>{i + 1}</b>
                      </div>
                  );
              })}
          </div>
      );
  }

  stripPointerDown(e, i) {
      if (e.button !== undefined && e.button !== 0) return;
      const startX = e.clientX;
      const startY = e.clientY;
      this._drag = { from: i, over: i, active: false };
      const el = e.currentTarget;
      const strip = this._stripEl;

      const onMove = (ev) => {
          const d = this._drag;
          if (!d) return;
          if (!d.active) {
              // Küçük hareket tıklamadır; yatay kaydırmayla karışmasın diye 8 px eşik
              if (Math.abs(ev.clientX - startX) < 8 && Math.abs(ev.clientY - startY) < 8) return;
              d.active = true;
              try { el.setPointerCapture(ev.pointerId); } catch (err) {}
          }
          ev.preventDefault();
          const under = document.elementFromPoint(ev.clientX, ev.clientY);
          const thumb = under && under.closest && under.closest('.Attribute-thumb');
          if (thumb && thumb.dataset.index !== undefined) d.over = parseInt(thumb.dataset.index, 10);
          // Kenarlara yaklaşınca şerit kendiliğinden kayar
          if (strip) {
              const rect = strip.getBoundingClientRect();
              if (ev.clientX < rect.left + 40) strip.scrollLeft -= 12;
              else if (ev.clientX > rect.right - 40) strip.scrollLeft += 12;
          }
          m.redraw();
      };
      const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          const d = this._drag;
          this._drag = null;
          if (!d) return;
          if (d.active) this.movePhoto(d.from, d.over);
          else this.navPhoto(i);
          m.redraw();
      };
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
  }

  goToPhoto(i) {
      if (!this.isMulti() || i < 0 || i >= this.itemCount() || i === this.photoIndex) return;
      this.photoData[this.photoIndex] = this.snapshot();
      if (!this.photoData[i]) {
          // Yeni fotoğraf: künye formu boş gelir (araç bilgileri yeniden girilir).
          // Yalnızca yıl korunur; dosya adında
          // plaka varsa plaka alanı ondan doldurulur.
          const copy = JSON.parse(JSON.stringify(this.photoData[this.photoIndex]));
          const vehicleKeys = ['company', 'plate', 'brand', 'model', 'route', 'fleetCode', 'city', 'location'];
          vehicleKeys.forEach((k) => {
              copy[k] = '';
              if (copy.dynamicFields && k in copy.dynamicFields) copy.dynamicFields[k] = '';
          });
          // Admin panelinde tanımlı ek künye alanları da (yıl dışında) boşalır
          Object.keys(copy.dynamicFields || {}).forEach((k) => {
              if (k !== 'year') copy.dynamicFields[k] = '';
          });
          if (this.customScope() === 'photo') { copy.customMusic = null; copy.customGps = null; }
          const plate = this.plateFromFileName(i);
          if (plate) {
              copy.plate = plate;
              if (copy.dynamicFields) copy.dynamicFields.plate = plate;
          }
          this.photoData[i] = copy;
      }
      this.photoIndex = i;
      this.restoreSnapshot(this.photoData[i]);
      this.showPhoto(i);
      m.redraw();
  }

  wrapKunye(text, withTheme = true) {
      if (!text) return null;
      const theme = app.forum.attribute('framio-upload-exif.kunye_theme') || 'classic';
      return withTheme ? `[framio-kunye theme="${theme}"]\n${text}\n[/framio-kunye]` : `[framio-kunye]\n${text}\n[/framio-kunye]`;
  }

  /** Her fotoğrafın künye metni (fotoğraf sırasıyla); görülmeyen fotoğraflar bir öncekini alır */
  buildPerPhotoTexts(withTheme = true) {
      this.photoData[this.photoIndex] = this.snapshot();
      const current = this.snapshot();
      let last = this.photoData[0] || current;
      const count = this.itemCount();
      const places = [];
      const texts = Array.from({ length: count }).map((_, i) => {
          const s = this.photoData[i] || last;
          last = s;
          this.restoreSnapshot(s, true);
          places.push(String(this.location() || '').trim());
          return this.wrapKunye(this.prepareData(), withTheme);
      });
      // Her fotoğrafın pini kendi çekim yerine konur
      if (this.attrs.session) this.attrs.session.locationNames = places;
      this.restoreSnapshot(current, true);
      return texts;
  }

  onremove(vnode) {
      // Önizlemeler paylaşılan önbellekte tutulur (gönderi yayımlanana kadar tekrar açılabilir)
      clearTimeout(this._idleRedraw);
      if (this._typingGuard && vnode.dom) vnode.dom.removeEventListener('input', this._typingGuard, true);
      const styleTag = document.getElementById('attribute-modal-css');
      if (styleTag) styleTag.remove();
      super.onremove(vnode);
  }

  /**
   * İçerik Paylaş: künye düzeni seçilen konuya uyar. Konu daha seçilmediyse yapay zekânın gördüğü araca bakılır.
   */
  syncCityMode() {
      const quick = window.__framioActiveQuickShare;
      if (this.editMode || !quick) return;
      const city = quick.selectedDiscussion ? isCityDiscussion(quick.selectedDiscussion) : Boolean(this.aiCityBus);
      if (city === this.isCityMode) return;
      this.isCityMode = city;
      if (city) this.loadCitiesAndRoutes();
  }

  onbeforeupdate(vnode, old) {
      const result = super.onbeforeupdate(vnode, old);
      this.syncCityMode();
      return result;
  }

  applyMatchedCity() {
      if (!this.city()) {
          // Düzenlenen künyede il, çekim yerinin sonundadır: "Sıhhiye - Ankara"
          const words = (text) => ' ' + fold(text) + ' ';
          const within = (text) => this.cityList.find((c) => words(text).includes(words(c)));
          let matchedCity = this.cityList.find((c) => fold(c) === fold(placeCity(this.location()))) || null;
          if (!matchedCity && this.taxonomy && this.taxonomy.length > 0) {
              const taxCity = this.taxonomy.find(t => t.city);
              if (taxCity) matchedCity = taxCity.city;
          }
          if (!matchedCity && !this.attrs.globalContext && !window.__framioActiveQuickShare && app.current && typeof app.current.get === 'function') {
              const discussion = app.current.get('discussion');
              if (discussion) {
                  if (typeof discussion.tags === 'function') {
                      const tags = discussion.tags();
                      if (Array.isArray(tags)) {
                          tags.forEach(t => {
                              const found = within((t && typeof t.slug === 'function') ? t.slug() : '');
                              if (found) matchedCity = found;
                          });
                      }
                  }
                  if (!matchedCity && typeof discussion.title === 'function') {
                      matchedCity = within(discussion.title());
                  }
              }
          }
          if (!matchedCity) {
              matchedCity = within(window.location.pathname);
          }
          if (matchedCity) {
              this.city(matchedCity);
              if (!this.location() && !isModernView()) this.location(matchedCity);
          }
      }

      if (this.city()) {
          this.loadRoutesForCity(this.city());
      }
      m.redraw();
  }

  loadCitiesAndRoutes() {
      if (window.framioCityListCache) {
          this.cityList = window.framioCityListCache;
          this.applyMatchedCity();
          return;
      }
      
      app.request({
          method: 'GET',
          url: app.forum.attribute('apiUrl') + '/framio-media/city-routes',
          params: { all_cities: 1 }
      }).then(res => {
          this.cityList = (res.cities || []).map(c => c.name);
          window.framioCityListCache = this.cityList;
          this.applyMatchedCity();
      }).catch(err => {
          console.error('[AttributeModal] Error loading cities:', err);
      });
  }

  loadRoutesForCity(cityName) {
      if (!cityName || cityName === 'Diğer') {
          this.cityRoutes = [];
          return;
      }
      
      window.framioCityRoutesCache = window.framioCityRoutesCache || {};
      if (window.framioCityRoutesCache[cityName]) {
          this.cityRoutes = window.framioCityRoutesCache[cityName];
          m.redraw();
          return;
      }
      
      this.isLoadingCityRoutes = true;
      app.request({
          method: 'GET',
          url: app.forum.attribute('apiUrl') + '/framio-media/city-routes',
          params: { city: cityName }
      }).then(res => {
          this.cityRoutes = res.data || [];
          window.framioCityRoutesCache[cityName] = this.cityRoutes;
          this.isLoadingCityRoutes = false;
          m.redraw();
      }).catch(err => {
          this.isLoadingCityRoutes = false;
          m.redraw();
      });
  }

  loadTaxonomy() {
      let discussionId = null;
      const isGlobal = Boolean(this.attrs.globalContext || window.__framioActiveQuickShare);
      if (!isGlobal && app.current && typeof app.current.get === 'function') {
          const discussion = app.current.get('discussion');
          if (discussion) discussionId = discussion.id();
      }
      
      if (!discussionId && !isGlobal) {
          const match = window.location.pathname.match(/\/d\/(\d+)/);
          if (match) discussionId = match[1];
      }

      const cacheKey = discussionId ? String(discussionId) : 'global';
      window.__framioTaxonomyCache = window.__framioTaxonomyCache || {};

      // 1. Önbellekte varsa anında senkron yükle (0 ms gecikme)
      if (window.__framioTaxonomyCache[cacheKey]) {
          this.applyTaxonomy(window.__framioTaxonomyCache[cacheKey]);
          this.isLoadingTaxonomy = false;
          return;
      }

      // 2. Önbellekte yoksa arka planda çek
      const params = discussionId ? { discussion_id: discussionId } : {};
      this.isLoadingTaxonomy = true;

      app.request({ 
          method: 'GET', 
          url: app.forum.attribute('apiUrl') + '/framio-media/taxonomy',
          params
      }).then(result => {
          const data = result.data || [];
          window.__framioTaxonomyCache[cacheKey] = data;
          this.applyTaxonomy(data);
          this.isLoadingTaxonomy = false;
          m.redraw();
      }).catch(err => {
          this.isLoadingTaxonomy = false;
          console.error('[AttributeModal] Error loading taxonomy:', err);
          m.redraw();
      });
  }

  getSortedBrands() {
      if (this._brandsCache && this._brandsCache.src === this.taxonomy) return this._brandsCache.list;
      let brands = [...new Set(this.taxonomy.map(item => String(item.brand || '').trim()))].filter(Boolean);
      let brandOrderRaw = app.forum.attribute('framio-upload-exif.brand_order');
      let brandOrder = [];
      if (brandOrderRaw) {
          try { 
              brandOrder = typeof brandOrderRaw === 'string' ? JSON.parse(brandOrderRaw) : brandOrderRaw;
              if (!Array.isArray(brandOrder)) brandOrder = [];
          } catch (e) {}
      }
      const list = brands.sort((a, b) => {
          const idxA = brandOrder.indexOf(a);
          const idxB = brandOrder.indexOf(b);
          if (idxA !== -1 && idxB !== -1) return idxA - idxB;
          if (idxA !== -1) return -1;
          if (idxB !== -1) return 1;
          return a.localeCompare(b, 'tr');
      });
      this._brandsCache = { src: this.taxonomy, list };

      return list;
  }

  applyTaxonomy(data) {
      this.taxonomy = data || [];
      const brands = this.getSortedBrands();
      
      if (brands.length > 0) {
          // Düzenleme modunda ham "Marka Model" metnini en uzun eşleşen markaya göre ayır
          const splitByBrands = (raw) => {
              if (!raw) return null;
              const lower = raw.toLowerCase();
              const sortedByLen = brands.slice().sort((a, b) => b.length - a.length);
              for (const b of sortedByLen) {
                  const bl = b.toLowerCase();
                  if (lower === bl) return { brand: b, model: '' };
                  if (lower.startsWith(bl + ' ')) return { brand: b, model: raw.slice(b.length).trim() };
              }
              return null;
          };

          if (this._rawBrandModel) {
              const matched = splitByBrands(this._rawBrandModel);
              if (matched) {
                  this.brand(matched.brand);
                  this.model(matched.model);
              }
              this._rawBrandModel = '';
          }

          if (Array.isArray(this.photoData)) {
              this.photoData.forEach((s) => {
                  if (s && s._rawBrandModel) {
                      const matched = splitByBrands(s._rawBrandModel);
                      if (matched) {
                          s.brand = matched.brand;
                          s.model = matched.model;
                      }
                      delete s._rawBrandModel;
                  }
              });
          }

          if (!this.brand() || (!this.editMode && !this.attrs.fromCustomize && !brands.includes(this.brand()))) {
              this.brand(brands[0]);
              // Kendiliğinden seçildi: yapay zeka markayı değiştirebilir
              this.isDefaultBrand = true;
          }
          this.updateModels(this.brand());
      }
  }

  updateModels(brandName) {
      if (!brandName) {
          this.availableModels = [];
          return;
      }
      const targetBrand = String(brandName).trim();
      const seen = new Set();
      this.availableModels = this.taxonomy.filter(item => {
          if (String(item.brand || '').trim() !== targetBrand) return false;
          const m = String(item.model || '').trim();
          if (!m) return false;
          const key = m.toLocaleLowerCase('tr');
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
      });
      if (this.availableModels.length === 1 && !this.model()) {
          this.model(this.availableModels[0].model);
          if (this.dynamicFields) this.dynamicFields['model'] = this.availableModels[0].model;
      }
      m.redraw();
  }

  oncreate(vnode) {
      super.oncreate(vnode);
      this.syncAiPlaceholders(vnode.dom);

      // Yazarken her tuşta tüm sayfa (arkadaki konu ve gönderiler) yeniden çizilmesin: değer zaten kutuda,
      // Stream'e handler'da yazılıyor. Yazma durunca tek bir çizimle bağlı alanlar (model listesi vb.) eşitlenir.
      this._typingGuard = (e) => {
          const t = e.target;
          if (!t || !t.matches || !t.matches('input.FormControl:not([type=number]):not([list]), textarea.FormControl')) return;
          e.redraw = false;
          clearTimeout(this._idleRedraw);
          // Yazarken süzülen listede (marka, model, firma, yer) sonuç hemen gelir
          this._idleRedraw = setTimeout(() => m.redraw(), t.closest('.FramioModelCombobox') ? 60 : 300);
      };
      vnode.dom.addEventListener('input', this._typingGuard, true);
  }

  onupdate(vnode) {
      if (super.onupdate) super.onupdate(vnode);
      this.syncAiPlaceholders(vnode.dom);
  }

  /** Framio AI çalışırken boş metin alanlarının içinde durum yazısı gösterilir; bitince özgün yer tutucu geri gelir */
  syncAiPlaceholders(root) {
      const box = root && root.querySelector('.Attribute-Right');
      if (!box) return;
      const checking = this.aiStatus() === 'analyzing';
      const filled = this.aiFilledVals || new Set();
      box.querySelectorAll('input.FormControl:not([type=hidden]), textarea.FormControl, select.FormControl').forEach((el) => {
          // Kullanıcı değeri değiştirince işaret kendiliğinden kalkar
          el.classList.toggle('is-ai-filled', !checking && !!el.value && filled.has(String(el.value).trim()));
          el.classList.toggle('is-ai-pending', checking && !el.value);
          if (el.tagName === 'SELECT') return;
          if (checking) {
              if (!el.hasAttribute('data-ph')) el.setAttribute('data-ph', el.getAttribute('placeholder') || '');
              el.setAttribute('placeholder', 'Framio AI %' + this.aiPct + ' · dolduruluyor…');
          } else if (el.hasAttribute('data-ph')) {
              el.setAttribute('placeholder', el.getAttribute('data-ph'));
              el.removeAttribute('data-ph');
          }
      });
  }

  className() { return 'AttributeModal Modal--large'; }
  title() { return this.editMode ? 'Araç Künye Bilgilerini Düzenle' : 'Araç Künye Bilgileri'; }

  content() {
    const brands = this.getSortedBrands();

    // Önizlenen fotoğrafın filigranı (çoklu açıklamada o anki fotoğraf)
    const previewIndex = this.photoIndex;
    const currentSelectionId = (this.session.result && this.session.result.selections) ? (this.session.result.selections[previewIndex] || 'none') : 'none';
    let baseUrl = app.forum.attribute('baseUrl').replace(/\/$/, '');
    if (window.location.protocol === 'https:' && baseUrl.startsWith('http:')) baseUrl = baseUrl.replace(/^http:/, 'https:');
    const username = app.session.user ? app.session.user.username() : '';
    const wmUrls = (this.session.result && this.session.result.watermarkUrls) || [];
    const watermarkUrl = currentSelectionId !== 'none' ? (wmUrls[previewIndex] || baseUrl + '/assets/watermarks/' + username + '/' + encodeURIComponent(currentSelectionId)) : '';

    return (
      <div className="Modal-body" style={{ padding: 0 }}>
        <div className="Attribute-Layout" style={{ paddingTop: '24px' }}>
            
            {/* SOL TARAF: ÖNİZLEME */}
            <div className="Attribute-Left" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: '100%' }}>
                <div style={{ textAlign: 'center', marginBottom: '15px' }}>
                    {this.editMode ? (
                        <p className="helpText" style={{ margin: 0, fontSize: '13px', color: '#5c6b77', fontWeight: '500' }}>
                            <i className="fas fa-edit" style={{marginRight: '6px', color: '#3498db'}}></i> Gönderinin araç künye bilgilerini düzenleyebilirsiniz.<br/>
                            <span style={{fontSize: '11px', color: '#999'}}>(Boş bırakılan alanlar şablonda gösterilmez)</span>
                        </p>
                    ) : (
                        <p className="helpText" style={{ margin: 0, fontSize: '13px', color: '#5c6b77', fontWeight: '500' }}>
                            <i className="fas fa-cloud-upload-alt" style={{marginRight: '6px', color: '#3498db'}}></i> Fotoğraflar arka planda yükleniyor. Lütfen araç bilgilerini giriniz.<br/>
                            <span style={{fontSize: '11px', color: '#999'}}>(Boş bırakılan alanlar şablonda gösterilmez)</span>
                        </p>
                    )}
                </div>

                {this.itemCount() > 1 && this.renderCaptionModeSwitch()}

                <div className="Attribute-preview-area" style={{ flex: 1, display: 'flex', alignItems: 'center' }}>
                    {this.previewUrl() ? (
                        <div style={{width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
                            <div style={{position: 'relative', display: 'inline-block', maxWidth: '100%', touchAction: this.itemCount() > 1 ? 'pan-y' : 'auto'}}
                                // Birden Çok: önizleme parmakla sağa/sola kaydırılarak fotoğraflar arasında gezilir
                                ontouchstart={(e) => { this.swipeX = e.changedTouches[0].clientX; }}
                                ontouchend={(e) => {
                                    if (this.itemCount() < 2 || this.swipeX == null) return;
                                    const dx = e.changedTouches[0].clientX - this.swipeX;
                                    this.swipeX = null;
                                    if (Math.abs(dx) < 40) return;
                                    const target = this.photoIndex + (dx < 0 ? 1 : -1);
                                    this.navPhoto(target);
                                }}>
                                {this.editMode ? (
                                    <img className="Attribute-previewImg" src={this.previewUrl()} onclick={() => this.isZoomed(true)} title="Büyütmek için tıklayın" />
                                ) : (
                                    <canvas className="Attribute-previewImg" oncreate={(v) => drawPreview(v.dom, this.files[this.photoIndex])} onupdate={(v) => drawPreview(v.dom, this.files[this.photoIndex])} onclick={() => this.isZoomed(true)} title="Büyütmek için tıklayın"></canvas>
                                )}
                                {!this.editMode && currentSelectionId !== 'none' && (
                                    <img src={watermarkUrl} style={{position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none'}} onerror={(e) => { e.target.style.display = 'none'; }} />
                                )}
                                {this.itemCount() > 1 && this.renderPhotoNav()}
                            </div>
                        </div>
                    ) : (
                        <div style={{color: '#666', padding:'20px'}}><i className="fas fa-image fa-2x"></i><br/>Önizleme Yok</div>
                    )}
                </div>

                {this.itemCount() > 1 && this.renderPhotoStrip()}

                {/* LIGHTBOX */}
                {this.isZoomed() && this.previewUrl() && (
                    <div 
                        style={{
                            position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
                            background: 'rgba(0,0,0,0.85)', zIndex: 999999,
                            display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'zoom-out'
                        }}
                        onclick={(e) => { e.stopPropagation(); this.isZoomed(false); }}
                    >
                        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
                            <div style={{position: 'relative', display: 'inline-block', maxWidth: '95vw', maxHeight: '95vh'}}>
                                <img src={this.previewUrl()} style={{maxWidth: '95vw', maxHeight: '95vh', objectFit: 'contain', display: 'block', borderRadius: '8px', boxShadow: '0 10px 40px rgba(0,0,0,0.5)'}} />
                                {currentSelectionId !== 'none' && (
                                    <img src={watermarkUrl} style={{position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none'}} onerror={(e) => { e.target.style.display = 'none'; }} />
                                )}
                            </div>
                        </div>
                        <button style={{position: 'absolute', top: '20px', right: '30px', background: 'transparent', border: 'none', color: '#fff', fontSize: '30px', cursor: 'pointer', padding: '10px'}} onclick={(e) => { e.stopPropagation(); this.isZoomed(false); }}>
                            <i className="fas fa-times"></i>
                        </button>
                    </div>
                )}
                
                <div style={{ marginTop: 'auto', paddingTop: '15px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {!this.editMode && this.files.length > 1 && (
                        <p style={{ margin: 0, color: '#88929d', fontSize: '13px', textAlign: 'center'}}>
                            <i className="fas fa-info-circle"></i> {this.isMulti()
                                ? `Her fotoğrafa ayrı künye girilir. Alttaki şeritten fotoğraflar arasında geçebilir, sürükleyerek sıralayabilirsiniz.`
                                : `Tek künye ${this.files.length} fotoğrafın tamamına uygulanır. Alttaki şeritte fotoğrafları sürükleyerek gönderideki sıralarını değiştirebilirsiniz.`}
                        </p>
                    )}
                    {this.editMode ? (
                        <div style={{ display: 'flex', gap: '10px' }}>
                            <Button className="Button" style={{ ...BTN, flex: 1, boxSizing: 'border-box', padding: '0 12px', background: '#fff', color: '#64748b', border: '1px solid #cbd5e1' }} onclick={this.cancel.bind(this)}>
                                <i className="fas fa-times" style={{marginRight: '6px'}}></i> İptal
                            </Button>
                            {typeof this.attrs.onOpenTextEditor === 'function' && (
                                <Button className="Button" style={{ ...BTN, flex: 1, boxSizing: 'border-box', padding: '0 12px', background: '#fff', color: '#2c3e50', border: '1px solid #cbd5e1' }} onclick={(e) => {
                                    if (e) e.preventDefault();
                                    this.isConfirmed = true;
                                    const openEditor = this.attrs.onOpenTextEditor;
                                    app.modal.close();
                                    openEditor();
                                }}>
                                    <i className="fas fa-code" style={{marginRight: '6px'}}></i> Metin Editörü
                                </Button>
                            )}
                        </div>
                    ) : (
                        <Button className="Button" style={{ ...BTN, width: '100%', boxSizing: 'border-box', padding: '0 12px', background: '#fff', color: '#e74c3c', border: '1px solid #e74c3c' }} onclick={this.cancel.bind(this)}>
                            <i className="fas fa-arrow-left" style={{marginRight: '6px'}}></i> Yüklemeyi İptal Et ve Geri Dön
                        </Button>
                    )}
                </div>
            </div>

            {/* SAĞ TARAF: FORM */}
            <div className={'Attribute-Right' + (this.aiStatus() === 'analyzing' ? ' is-ai-checking' : '')} style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>

                {/* ANLIK AI ANALİZ DURUMU */}
                {/* Çalışırken durum alanların içinde gösterilir; burada yalnızca sonuç özeti kalır */}
                {this.aiBarVisible && this.aiStatus() !== 'analyzing' ? (
                    <div className={'FramioAI-Bar is-' + this.aiStatus()} role="status" aria-live="polite">
                        <div className="FramioAI-BarFill" style={{ width: this.aiPct + '%' }}></div>
                        <span className="FramioAI-BarText">
                            <i className="fas fa-magic"></i> Framio AI %{this.aiPct}
                            {this.aiStatus() === 'analyzing' ? ' · künye bilgileri dolduruluyor…' : this.aiMessage() ? ' · ' + this.aiMessage() : ''}
                        </span>
                        {this.aiStatus() !== 'analyzing' ? <i className="fas fa-times FramioAI-Close" onclick={() => { this.aiBarVisible = false; }}></i> : null}
                    </div>
                ) : null}

                {/* DİNAMİK KATEGORİ ŞEMASI FORMU */}
                {this.categorySchema && this.categorySchema.fields_config ? (
                    this.renderDynamicForm()
                ) : this.isCityMode ? (
                    // === ŞEHİRİÇİ ULAŞIM ARAÇLARI KÜNYE FORMU (4 SATIR) ===
                    <div>
                        {/* SATIR 1: Şehir Seçimi ve Hat Seçimi */}
                        <div style={{ display: 'flex', gap: '15px' }}>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>Şehir Seçimi</label>
                                {this.isCustomCity ? (
                                    <div style={{ display: 'flex', gap: '5px' }}>
                                        <input 
                                            className="FormControl" 
                                            placeholder="Şehir adı yazınız..." 
                                            value={this.city()} 
                                            oninput={e => {
                                                this.city(e.target.value);
                                                this.location(e.target.value);
                                            }} 
                                        />
                                        <Button 
                                            className="Button" 
                                            icon="fas fa-list" 
                                            onclick={() => { this.isCustomCity = false; this.city(''); m.redraw(); }} 
                                            title="Listeden Seç"
                                        />
                                    </div>
                                ) : (
                                    <input 
                                        list="city-datalist"
                                        className="FormControl" 
                                        placeholder="Şehir Seçin veya Yazın" 
                                        value={this.city()} 
                                        onchange={e => {
                                            const val = e.target.value;
                                            if (val === '__custom__') {
                                                this.isCustomCity = true;
                                                this.city('');
                                                m.redraw();
                                                return;
                                            }
                                            this.city(val);
                                            this.location(val);
                                            this.route('');
                                            if (val) this.loadRoutesForCity(val);
                                        }}
                                        oninput={e => {
                                            if (e.target.value !== '__custom__') this.city(e.target.value);
                                        }}
                                    />
                                )}
                                <datalist id="city-datalist">
                                    {this.cityList.map(c => <option value={c}>{c}</option>)}
                                    <option value="__custom__">+ Diğer (Elle Yaz)...</option>
                                </datalist>
                            </div>

                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>Hat Seçimi</label>
                                {this.isCustomRoute || this.cityRoutes.length === 0 ? (
                                    <div style={{ display: 'flex', gap: '5px' }}>
                                        <input 
                                            className="FormControl" 
                                            placeholder="Hat adı yazınız..." 
                                            value={this.route()} 
                                            oninput={e => this.route(e.target.value)} 
                                        />
                                        {this.cityRoutes.length > 0 && (
                                            <Button 
                                                className="Button" 
                                                icon="fas fa-list" 
                                                onclick={() => { this.isCustomRoute = false; this.route(''); m.redraw(); }} 
                                                title="Listeden Seç"
                                            />
                                        )}
                                    </div>
                                ) : (
                                    <input 
                                        list="route-datalist"
                                        className="FormControl" 
                                        placeholder={this.isLoadingCityRoutes ? 'Hatlar yükleniyor...' : 'Hat Seçin veya Yazın'}
                                        value={this.route()} 
                                        disabled={!this.city() || this.isLoadingCityRoutes}
                                        onchange={e => {
                                            const val = e.target.value;
                                            if (val === '__custom__') {
                                                this.isCustomRoute = true;
                                                this.route('');
                                                m.redraw();
                                                return;
                                            }
                                            this.route(val);
                                        }}
                                        oninput={e => {
                                            if (e.target.value !== '__custom__') this.route(e.target.value);
                                        }}
                                    />
                                )}
                                <datalist id="route-datalist">
                                    {this.cityRoutes.map(r => {
                                        // Seçilince künyeye "589 - Güzergah" yazılır (yalnızca numara değil)
                                        const label = r.display_name || (r.route_name ? `${r.route_code} - ${r.route_name}` : r.route_code);
                                        return <option value={label}>{label}</option>;
                                    })}
                                    <option value="__custom__">+ Diğer (Elle Yaz)...</option>
                                </datalist>
                            </div>
                        </div>

                        {/* SATIR 2: Marka ve Model */}
                        <div style={{ display: 'flex', gap: '15px' }}>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>{this.isLoadingTaxonomy ? 'Marka' : (brands.length > 0 ? 'Marka' : 'Marka')}</label>
                                {this.isLoadingTaxonomy ? (
                                    <select className="FormControl" disabled style={{ background: '#f8f9fa', color: '#888' }}>
                                        <option>Yükleniyor...</option>
                                    </select>
                                ) : brands.length > 0 ? (
                                    <select className="FormControl" value={this.brand()} onchange={(e) => {
                                        this.brand(e.target.value);
                                        this.isDefaultBrand = false;
                                        this.model(''); 
                                        this.updateModels(e.target.value);
                                    }}>
                                        {brands.length > 1 && <option value="">-- Marka Seç --</option>}
                                        {brands.map(brandItem => <option value={brandItem}>{brandItem}</option>)}
                                    </select>
                                ) : (
                                    <input 
                                        className="FormControl" 
                                        value={this.brand()} 
                                        oninput={e => this.brand(e.target.value)} 
                                        placeholder="Marka giriniz (Örn: Mercedes-Benz)" 
                                    />
                                )}
                            </div>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>{this.isLoadingTaxonomy ? 'Model' : (brands.length > 0 ? 'Model' : 'Model')}</label>
                                {this.isLoadingTaxonomy ? (
                                    <select className="FormControl" disabled style={{ background: '#f8f9fa', color: '#888' }}>
                                        <option>Yükleniyor...</option>
                                    </select>
                                ) : brands.length > 0 ? (
                                    <ModelCombobox
                                        value={this.model()}
                                        options={this.availableModels.map(mod => mod.model)}
                                        disabled={!this.brand()}
                                        placeholder="Model seçin veya yazın"
                                        onChange={val => this.model(val)}
                                    />
                                ) : (
                                    <input 
                                        className="FormControl" 
                                        value={this.model()} 
                                        oninput={e => this.model(e.target.value)} 
                                        placeholder="Model giriniz (Örn: Conecto)" 
                                    />
                                )}
                            </div>
                        </div>

                        {/* SATIR 3: Araç Filo Kodu (Varsa) ve Plaka */}
                        <div style={{ display: 'flex', gap: '15px' }}>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>Araç Filo Kodu (Varsa)</label>
                                <input 
                                    className="FormControl" 
                                    value={this.fleetCode()} 
                                    oninput={e => this.fleetCode(e.target.value)} 
                                    placeholder="Örn: 06-1234 veya Kapı No" 
                                />
                            </div>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>Plaka</label>
                                <input className="FormControl" value={this.plate()} oninput={e => this.plate(e.target.value)} />
                            </div>
                        </div>

                        {/* SATIR 4: Çekim Yeri ve Yıl */}
                        <div style={{ display: 'flex', gap: '15px', marginBottom: '20px' }}>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                    <span>Çekim Yeri</span>
                                    {this.customGps() && this.customGps().source === 'exif' && (
                                        <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#059669', background: '#ecfdf5', padding: '1px 6px', borderRadius: '999px' }}>
                                            <i className="fas fa-satellite-dish" style={{ marginRight: '3px' }} />GPS'ten alındı
                                        </span>
                                    )}
                                </label>
                                <div style={{ position: 'relative' }}>
                                    <input
                                        className="FormControl"
                                        style={{ paddingRight: '38px' }}
                                        value={this.location()}
                                        oninput={e => { this.aiFilledLocation = false; this.location(e.target.value); }}
                                        onclick={() => {
                                            if (this.aiFilledLocation && this.location()) {
                                                this.aiFilledLocation = false;
                                                this.openCustomizeModal('location');
                                            }
                                        }}
                                    />
                                    <button
                                        type="button"
                                        onclick={(e) => { e.preventDefault(); e.stopPropagation(); this.openCustomizeModal('location'); }}
                                        title={this.customGps() ? 'Haritada Konum İşaretli (Düzenle)' : 'Haritada Konum Seç'}
                                        style={{
                                            position: 'absolute',
                                            right: '6px',
                                            top: '50%',
                                            transform: 'translateY(-50%)',
                                            border: 'none',
                                            background: 'transparent',
                                            cursor: 'pointer',
                                            padding: '4px 6px',
                                            color: this.customGps() ? '#059669' : '#1456D6',
                                            fontSize: '15px',
                                        }}
                                    >
                                        <i className="fas fa-map-marked-alt" />
                                    </button>
                                </div>
                                {this.lastUsedLocation && !this.customGps() && (
                                    <div style={{ marginTop: '5px' }}>
                                        <button
                                            type="button"
                                            onclick={() => {
                                                const loc = this.lastUsedLocation;
                                                this.location(loc.label);
                                                this.customGps({ lat: Number(loc.lat), lon: Number(loc.lon), source: 'manual' });
                                                m.redraw();
                                            }}
                                            style={{
                                                border: '1px solid #d8e0ec',
                                                background: '#f4f7fb',
                                                color: '#0F1623',
                                                borderRadius: '999px',
                                                padding: '2px 9px',
                                                fontSize: '11px',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                            }}
                                            title="Son kullandığınız konumu tek tıkla uygula"
                                        >
                                            <i className="fas fa-map-pin" style={{ color: '#1456D6', marginRight: '4px' }} />
                                            Son: {this.lastUsedLocation.label}
                                        </button>
                                    </div>
                                )}
                                {this.isMulti() && this.customGps() && (
                                    <div style={{ marginTop: '5px' }}>
                                        <button
                                            type="button"
                                            onclick={() => {
                                                const gps = this.customGps();
                                                const loc = this.location();
                                                if (Array.isArray(this.photoData)) {
                                                    this.photoData.forEach((p) => {
                                                        if (p) {
                                                            p.customGps = gps ? { ...gps } : null;
                                                            if (loc) p.location = loc;
                                                        }
                                                    });
                                                }
                                                this.customScope('all');
                                                app.alerts.show({ type: 'success' }, 'Konum tüm fotoğraflara uygulandı.');
                                                m.redraw();
                                            }}
                                            style={{
                                                border: '1px solid #bbf7d0',
                                                background: '#f0fdf4',
                                                color: '#15803d',
                                                borderRadius: '999px',
                                                padding: '2px 9px',
                                                fontSize: '11px',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            <i className="fas fa-check-double" style={{ marginRight: '4px' }} />
                                            Tüm fotoğraflara uygula
                                        </button>
                                    </div>
                                )}
                            </div>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>Yıl</label>
                                <input className="FormControl" type="number" value={this.year()} oninput={e => this.year(e.target.value)} />
                            </div>
                        </div>
                    </div>
                ) : (
                    // === NORMAL STANDART KÜNYE FORMU (3 SATIR) ===
                    <div>
                        {/* SATIR 1: Firma ve Plaka */}
                        <div style={{ display: 'flex', gap: '15px' }}>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>Firma İsmi</label>
                                <input className="FormControl" value={this.company()} oninput={e => this.company(e.target.value)} />
                            </div>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>Plaka</label>
                                <input className="FormControl" value={this.plate()} oninput={e => this.plate(e.target.value)} />
                            </div>
                        </div>

                        {/* SATIR 2: Marka ve Model */}
                        <div style={{ display: 'flex', gap: '15px' }}>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>{this.isLoadingTaxonomy ? 'Marka' : (brands.length > 0 ? 'Marka Seçiniz' : 'Marka')}</label>
                                {this.isLoadingTaxonomy ? (
                                    <select className="FormControl" disabled style={{ background: '#f8f9fa', color: '#888' }}>
                                        <option>Yükleniyor...</option>
                                    </select>
                                ) : brands.length > 0 ? (
                                    <select className="FormControl" value={this.brand()} onchange={(e) => {
                                        this.brand(e.target.value);
                                        this.isDefaultBrand = false;
                                        this.model(''); 
                                        this.updateModels(e.target.value);
                                    }}>
                                        {brands.length > 1 && <option value="">-- Marka Seç --</option>}
                                        {brands.map(brandItem => <option value={brandItem}>{brandItem}</option>)}
                                    </select>
                                ) : (
                                    <input 
                                        className="FormControl" 
                                        value={this.brand()} 
                                        oninput={e => this.brand(e.target.value)} 
                                        placeholder="Marka giriniz (Örn: Mercedes-Benz)" 
                                    />
                                )}
                            </div>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>{this.isLoadingTaxonomy ? 'Model' : (brands.length > 0 ? 'Model Seçiniz' : 'Model')}</label>
                                {this.isLoadingTaxonomy ? (
                                    <select className="FormControl" disabled style={{ background: '#f8f9fa', color: '#888' }}>
                                        <option>Yükleniyor...</option>
                                    </select>
                                ) : brands.length > 0 ? (
                                    <ModelCombobox
                                        value={this.model()}
                                        options={this.availableModels.map(mod => mod.model)}
                                        disabled={!this.brand()}
                                        placeholder="Model seçin veya yazın"
                                        onChange={val => this.model(val)}
                                    />
                                ) : (
                                    <input 
                                        className="FormControl" 
                                        value={this.model()} 
                                        oninput={e => this.model(e.target.value)} 
                                        placeholder="Model giriniz (Örn: Travego)" 
                                    />
                                )}
                            </div>
                        </div>

                        {/* SATIR 3: Çekim Yeri ve Yıl */}
                        <div style={{ display: 'flex', gap: '15px', marginBottom: '20px' }}>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                    <span>Çekim Yeri</span>
                                    {this.customGps() && this.customGps().source === 'exif' && (
                                        <span style={{ fontSize: '10.5px', fontWeight: 700, color: '#059669', background: '#ecfdf5', padding: '1px 6px', borderRadius: '999px' }}>
                                            <i className="fas fa-satellite-dish" style={{ marginRight: '3px' }} />GPS'ten alındı
                                        </span>
                                    )}
                                </label>
                                <div style={{ position: 'relative' }}>
                                    <input
                                        className="FormControl"
                                        style={{ paddingRight: '38px' }}
                                        value={this.location()}
                                        oninput={e => { this.aiFilledLocation = false; this.location(e.target.value); }}
                                        onclick={() => {
                                            if (this.aiFilledLocation && this.location()) {
                                                this.aiFilledLocation = false;
                                                this.openCustomizeModal('location');
                                            }
                                        }}
                                    />
                                    <button
                                        type="button"
                                        onclick={(e) => { e.preventDefault(); e.stopPropagation(); this.openCustomizeModal('location'); }}
                                        title={this.customGps() ? 'Haritada Konum İşaretli (Düzenle)' : 'Haritada Konum Seç'}
                                        style={{
                                            position: 'absolute',
                                            right: '6px',
                                            top: '50%',
                                            transform: 'translateY(-50%)',
                                            border: 'none',
                                            background: 'transparent',
                                            cursor: 'pointer',
                                            padding: '4px 6px',
                                            color: this.customGps() ? '#059669' : '#1456D6',
                                            fontSize: '15px',
                                        }}
                                    >
                                        <i className="fas fa-map-marked-alt" />
                                    </button>
                                </div>
                                {this.lastUsedLocation && !this.customGps() && (
                                    <div style={{ marginTop: '5px' }}>
                                        <button
                                            type="button"
                                            onclick={() => {
                                                const loc = this.lastUsedLocation;
                                                this.location(loc.label);
                                                this.customGps({ lat: Number(loc.lat), lon: Number(loc.lon), source: 'manual' });
                                                m.redraw();
                                            }}
                                            style={{
                                                border: '1px solid #d8e0ec',
                                                background: '#f4f7fb',
                                                color: '#0F1623',
                                                borderRadius: '999px',
                                                padding: '2px 9px',
                                                fontSize: '11px',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                            }}
                                            title="Son kullandığınız konumu tek tıkla uygula"
                                        >
                                            <i className="fas fa-map-pin" style={{ color: '#1456D6', marginRight: '4px' }} />
                                            Son: {this.lastUsedLocation.label}
                                        </button>
                                    </div>
                                )}
                                {this.isMulti() && this.customGps() && (
                                    <div style={{ marginTop: '5px' }}>
                                        <button
                                            type="button"
                                            onclick={() => {
                                                const gps = this.customGps();
                                                const loc = this.location();
                                                if (Array.isArray(this.photoData)) {
                                                    this.photoData.forEach((p) => {
                                                        if (p) {
                                                            p.customGps = gps ? { ...gps } : null;
                                                            if (loc) p.location = loc;
                                                        }
                                                    });
                                                }
                                                this.customScope('all');
                                                app.alerts.show({ type: 'success' }, 'Konum tüm fotoğraflara uygulandı.');
                                                m.redraw();
                                            }}
                                            style={{
                                                border: '1px solid #bbf7d0',
                                                background: '#f0fdf4',
                                                color: '#15803d',
                                                borderRadius: '999px',
                                                padding: '2px 9px',
                                                fontSize: '11px',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                            }}
                                        >
                                            <i className="fas fa-check-double" style={{ marginRight: '4px' }} />
                                            Tüm fotoğraflara uygula
                                        </button>
                                    </div>
                                )}
                            </div>
                            <div className="Form-group" style={{ flex: 1 }}>
                                <label>Yıl</label>
                                <input className="FormControl" type="number" value={this.year()} oninput={e => this.year(e.target.value)} />
                            </div>
                        </div>
                    </div>
                )}
                
                {/* ÖZELLEŞTİRME (MÜZİK & KONUM) BİLGİSİ VE BUTONU */}
                <div style={{ marginBottom: '15px', padding: '10px 12px', background: '#f8f9fa', borderRadius: '8px', border: '1px dashed #dcdfe6' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: (this.customMusic() || this.customGps()) ? '8px' : '0' }}>
                        <span style={{ fontSize: '12px', fontWeight: '600', color: '#555' }}>
                            <i className="fas fa-magic" style={{ marginRight: '5px', color: 'var(--primary-color, #e67e22)' }}></i>
                            Gönderi Özelleştirme
                        </span>
                        {this.isMulti() ? this.renderCustomScopeSwitch() : null}
                        <Button 
                            className="Button Button--link" 
                            style={{ padding: 0, fontSize: '12px', fontWeight: 'bold' }}
                            onclick={this.openCustomizeModal.bind(this)}
                        >
                            <i className="fas fa-sliders-h" style={{ marginRight: '4px' }}></i>
                            {(this.customMusic() || this.customGps()) ? 'Düzenle' : 'Müzik / Konum Ekle'}
                        </Button>
                    </div>

                    {(this.customMusic() || this.customGps()) && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {this.customMusic() && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: '#f3e8ff', color: '#7e22ce', padding: '3px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: '600' }}>
                                    <i className="fas fa-music"></i>
                                    {this.customMusic().title} - {this.customMusic().artist}
                                    <i className="fas fa-times" style={{ cursor: 'pointer', marginLeft: '3px' }} onclick={() => { this.customMusic(null); m.redraw(); }} title="Kaldır"></i>
                                </span>
                            )}
                            {this.customGps() && (
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: '#e0f2fe', color: '#0369a1', padding: '3px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: '600' }}>
                                    <i className="fas fa-map-marker-alt"></i>
                                    Konum Eklendi ({this.customGps().lat}, {this.customGps().lon})
                                    <i className="fas fa-times" style={{ cursor: 'pointer', marginLeft: '3px' }} onclick={() => { this.customGps(null); m.redraw(); }} title="Kaldır"></i>
                                </span>
                            )}
                        </div>
                    )}
                </div>

                {/* BUTONLAR — 2 sütunlu ızgara: hepsi aynı genişlik, yükseklik ve hizada */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: 'auto' }}>
                     {this.crosspostNodes ? (
                         <Button className="Button" style={ this.crosspostActive() ? { ...{ ...BTN, width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '0 12px', background: '#fff', color: '#2c3e50', border: '1px solid #dcdfe6' }, background: '#dbeafe', color: '#1d4ed8', border: '1px solid #93c5fd' } : { ...BTN, width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '0 12px', background: '#fff', color: '#2c3e50', border: '1px solid #dcdfe6' } }
                             title="Diğer sitelerde hangi tartışmaya aktarılacağını seçin" onclick={this.openCrosspost.bind(this)}>
                            <i className={ this.crosspostActive() ? 'fas fa-check-circle' : 'fas fa-network-wired'} style={{marginRight: '6px'}}></i> Ortak Paylaş
                            {this.crosspostActive() ? <i className="fas fa-times" title="Ortak paylaşımı kaldır" style={{ marginLeft: '8px', opacity: 0.7 }} onclick={this.clearCrosspost.bind(this)}></i> : null}
                         </Button>
                     ) : null}
                     <Button className="Button" style={ this.crosspostNodes ? { ...BTN, width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '0 12px', background: '#fff', color: '#2c3e50', border: '1px solid #dcdfe6' } : { ...{ ...BTN, width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '0 12px', background: '#fff', color: '#2c3e50', border: '1px solid #dcdfe6' }, gridColumn: '1 / -1' } } onclick={this.goToInfo.bind(this)}>
                        <i className="fas fa-info-circle" style={{marginRight: '6px'}}></i> Info Ekle
                     </Button>
                     <Button className="Button" style={ { ...BTN, width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '0 12px', background: '#fff', color: '#2c3e50', border: '1px solid #dcdfe6' } } onclick={this.skip.bind(this)}>
                        <i className="fas fa-forward" style={{marginRight: '6px'}}></i> Künye Ekleme
                     </Button>
                     <Button className="Button Button--primary" loading={this.saving} disabled={this.saving} style={{ ...BTN, width: '100%', minWidth: 0, boxSizing: 'border-box', padding: '0 12px', border: '1px solid transparent' }} onclick={this.submit.bind(this)}>
                        <i className="fas fa-check" style={{marginRight: '6px'}}></i> Bilgileri Onayla
                     </Button>
                </div>
            </div>
        </div>
      </div>
    );
  }

  // === ÇOKLU AÇIKLAMA ARAYÜZÜ ===
  renderCaptionModeSwitch() {
      // Küçük hap biçimli seçici (paylaşım modalıyla aynı görünüm)
      const opt = (mode, icon, label) => {
          const active = this.captionMode() === mode;
          return (
              <button type="button" onclick={() => this.setCaptionMode(mode)} title={mode === 'single' ? 'Tüm fotoğraflara tek künye' : 'Her fotoğrafa ayrı künye'} style={{
                  padding: '4px 11px', border: 'none', borderRadius: '999px', cursor: 'pointer', fontSize: '11px', fontWeight: 600, lineHeight: '16px',
                  background: active ? '#1e293b' : 'transparent', color: active ? '#fff' : '#64748b', transition: 'all .15s'
              }}>
                  <i className={icon} style={{ marginRight: '5px', fontSize: '10px' }}></i>{label}
              </button>
          );
      };
      return (
          <div className="Attribute-captionMode" style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '10px' }}>
              <div style={{ display: 'inline-flex', gap: '2px', background: '#f1f5f9', border: '1px solid #e2e8f0', padding: '2px', borderRadius: '999px' }}>
                  {opt('single', 'fas fa-align-left', 'Tek Açıklama')}
                  {opt('multi', 'fas fa-images', 'Birden Çok')}
              </div>
          </div>
      );
  }
  renderCustomScopeSwitch() {
      const opt = (scope, label, title) => (
          <button type="button" title={title} onclick={() => this.setCustomScope(scope)} style={{
              padding: '3px 9px', border: 'none', borderRadius: '999px', cursor: 'pointer', fontSize: '10px', fontWeight: 600,
              background: this.customScope() === scope ? '#1e293b' : 'transparent', color: this.customScope() === scope ? '#fff' : '#64748b',
          }}>{label}</button>
      );
      return (
          <div style={{ display: 'inline-flex', gap: '2px', background: '#f1f5f9', border: '1px solid #e2e8f0', padding: '2px', borderRadius: '999px', marginLeft: 'auto', marginRight: '8px' }}>
              {opt('all', 'Tüm Gönderi', 'Müzik ve konum bütün fotoğraflara uygulanır')}
              {opt('photo', `Bu Fotoğraf (${this.photoIndex + 1})`, 'Her fotoğrafa ayrı müzik ve konum')}
          </div>
      );
  }

  setCustomScope(scope) {
      if (scope === this.customScope()) return;
      if (scope === 'photo') {
          // Mevcut ortak değer her fotoğrafın başlangıç değeri olur
          this.photoData[this.photoIndex] = this.snapshot();
          this.photoData = this.photoData.map((d) => (d ? { ...d, customMusic: this.customMusic(), customGps: this.customGps() } : d));
      }
      this.customScope(scope);
      m.redraw();
  }

  /** Gönderiye yazılacak müzik/konum; fotoğrafa özelse fotoğraf sırasıyla dizi */
  customPayload() {
      const data = { music: this.customMusic(), gps: this.customGps(), perPhoto: null };
      if (this.isMulti() && this.customScope() === 'photo') {
          this.photoData[this.photoIndex] = this.snapshot();
          data.perPhoto = Array.from({ length: this.itemCount() }, (_, i) => {
              const d = this.photoData[i];
              return { music: (d && d.customMusic) || null, gps: (d && d.customGps) || null };
          });
          data.music = null; data.gps = null;
      }
      return data;
  }

  renderPhotoNav() {
      const n = this.itemCount();
      const i = this.photoIndex;
      const arrow = (dir) => {
          const target = i + dir;
          const disabled = target < 0 || target >= n;
          return (
              <button type="button" disabled={disabled} title={dir < 0 ? 'Önceki fotoğraf' : 'Sonraki fotoğraf'}
                  onclick={(e) => { e.stopPropagation(); this.navPhoto(target); }}
                  style={{
                      position: 'absolute', top: '50%', [dir < 0 ? 'left' : 'right']: '8px', transform: 'translateY(-50%)',
                      width: '34px', height: '34px', borderRadius: '50%', border: 'none', cursor: disabled ? 'default' : 'pointer',
                      background: 'rgba(255,255,255,0.92)', color: '#1e293b', boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
                      opacity: disabled ? 0.35 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                  <i className={dir < 0 ? 'fas fa-chevron-left' : 'fas fa-chevron-right'}></i>
              </button>
          );
      };
      return [
          arrow(-1),
          arrow(1),
          <span style={{ position: 'absolute', top: '8px', right: '8px', background: 'rgba(0,0,0,0.65)', color: '#fff', fontSize: '11px', fontWeight: 600, padding: '3px 9px', borderRadius: '10px', pointerEvents: 'none' }}>
              {i + 1} / {n}
          </span>
      ];
  }


  openCustomizeModal(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      const initialTab = typeof e === 'string' ? e : 'music';
      this.isConfirmed = true; // ModalManager AttributeModal'ı unmount ettiğinde onay uyarısı çıkmasını engelle
      
      const rawData = this.getRawData();
      const files = this.files;
      const session = this.session;
      const oncancel = this.oncancelCallback;
      const ongoback = this.ongobackCallback;
      const onsubmit = this.onsubmitCallback;
      const onskip = this.onskipCallback;
      const onInfo = this.onInfoCallback;

      const reopenAttributeModal = (customData) => {
          if (customData) {
              if (customData.music !== undefined) rawData.customMusic = customData.music;
              if (customData.gps !== undefined) rawData.customGps = customData.gps;
              if (customData.city) {
                  rawData.location = customData.city = mergePlace(rawData.location, customData.city);
                  if (session) session.resolvedCity = customData.city;
                  if (rawData.dynamicFields && typeof rawData.dynamicFields === 'object') {
                      rawData.dynamicFields.location = customData.city;
                  }
              }
              if (rawData.customScope === 'photo' && rawData.photoData && rawData.photoData[rawData.photoIndex]) {
                  rawData.photoData[rawData.photoIndex].customMusic = rawData.customMusic;
                  rawData.photoData[rawData.photoIndex].customGps = rawData.customGps;
                  if (customData.city) rawData.photoData[rawData.photoIndex].location = customData.city;
              }
          }
      const cachedTaxonomy = Array.isArray(this.taxonomy) ? this.taxonomy : [];
      const cachedCategorySchema = this.categorySchema || null;
      app.modal.show(AttributeModal, {
              initialValues: rawData,
              fromCustomize: true,
              cachedTaxonomy: cachedTaxonomy,
              cachedCategorySchema: cachedCategorySchema,
              files: files,
              session: session,
              editMode: this.editMode,
              post: this.attrs.post,
              editImages: this.editImages,
              editBlockCount: this.attrs.editBlockCount,
              onOpenTextEditor: this.attrs.onOpenTextEditor,
              oncancel: oncancel,
              ongoback: ongoback,
              onsubmit: onsubmit,
              onskip: onskip,
              onInfo: onInfo
          });
      };

      const kunyeLocation = (
          (this.location && this.location()) ||
          (this.city && this.city()) ||
          (this.dynamicFields && (this.dynamicFields.location || this.dynamicFields.city)) ||
          ''
      ).trim();

      app.modal.show(CustomizePostModal, {
          initialTab: typeof initialTab === 'string' ? initialTab : 'music',
          music: this.customMusic(),
          gps: this.customGps(),
          initialLocationText: kunyeLocation,
          onconfirm: (customData) => {
              reopenAttributeModal(customData);
          },
          onback: () => {
              reopenAttributeModal(null);
          }
      });
  }

  // === DİNAMİK FORM RENDER ===
  renderDynamicForm() {
      const fieldsConfig = typeof this.categorySchema.fields_config === 'string'
          ? JSON.parse(this.categorySchema.fields_config)
          : this.categorySchema.fields_config;

      if (!Array.isArray(fieldsConfig) || fieldsConfig.length === 0) return null;

      const brands = this.getSortedBrands();

      // Alanları 2'li satırlara böl
      const rows = [];
      for (let i = 0; i < fieldsConfig.length; i += 2) {
          rows.push(fieldsConfig.slice(i, i + 2));
      }

      return (
          <div>
              {rows.map((row, rowIdx) => (
                  <div key={rowIdx} style={{ display: 'flex', gap: '15px', marginBottom: rowIdx === rows.length - 1 ? '20px' : '0' }}>
                      {row.map(field => (
                          <div className="Form-group" style={{ flex: 1 }} key={field.key}>
                              <label>{field.label}{field.required && <span style={{ color: '#e74c3c' }}>*</span>}</label>
                              {this.renderDynamicField(field, brands)}
                          </div>
                      ))}
                  </div>
              ))}
          </div>
      );
  }

  renderDynamicField(field, brands) {
      const val = this.dynamicFields[field.key] || '';
      const inputStyle = { padding: '8px 12px', minHeight: '38px', lineHeight: 'normal' };

      if (field.type === 'taxonomy_select' && field.key === 'brand') {
          return this.isLoadingTaxonomy ? (
              <select className="FormControl" disabled style={{ ...inputStyle, background: '#f8f9fa', color: '#888' }}>
                  <option>Yükleniyor...</option>
              </select>
          ) : brands.length > 0 ? (
              <select className="FormControl" value={val} style={inputStyle} onchange={(e) => {
                  this.dynamicFields[field.key] = e.target.value;
                  this.brand(e.target.value);
                  this.model('');
                  this.dynamicFields['model'] = '';
                  this.updateModels(e.target.value);
              }}>
                  {brands.length > 1 && <option value="">-- {field.label} Seç --</option>}
                  {brands.map(b => <option value={b}>{b}</option>)}
              </select>
          ) : (
              <input className="FormControl" value={val} style={inputStyle}
                  oninput={e => { this.dynamicFields[field.key] = e.target.value; this.brand(e.target.value); }}
                  placeholder={`${field.label} giriniz`} />
          );
      }

      if (field.type === 'taxonomy_select' && (field.key === 'model' || field.parent === 'brand')) {
          return this.isLoadingTaxonomy ? (
              <select className="FormControl" disabled style={{ ...inputStyle, background: '#f8f9fa', color: '#888' }}>
                  <option>Yükleniyor...</option>
              </select>
          ) : brands.length > 0 ? (
              <ModelCombobox
                  value={val}
                  options={this.availableModels.map(mod => mod.model)}
                  disabled={!this.dynamicFields['brand']}
                  style={inputStyle}
                  placeholder={`${field.label} seçin veya yazın`}
                  onChange={nextVal => { this.dynamicFields[field.key] = nextVal; this.model(nextVal); }}
              />
          ) : (
              <input className="FormControl" value={val} style={inputStyle}
                  oninput={e => { this.dynamicFields[field.key] = e.target.value; this.model(e.target.value); }}
                  placeholder={`${field.label} giriniz`} />
          );
      }

      if (field.type === 'city_select') {
          return (
              <input list={`city-datalist-${field.key}`} className="FormControl" style={inputStyle}
                  placeholder="Şehir Seçin veya Yazın"
                  value={val}
                  onchange={e => {
                      this.dynamicFields[field.key] = e.target.value;
                      this.city(e.target.value);
                      if (e.target.value) this.loadRoutesForCity(e.target.value);
                  }}
                  oninput={e => { this.dynamicFields[field.key] = e.target.value; }}
              />
          );
      }

      if (field.type === 'route_select') {
          return (
              <input list={`route-datalist-${field.key}`} className="FormControl" style={inputStyle}
                  placeholder={this.isLoadingCityRoutes ? 'Hatlar yükleniyor...' : 'Hat Seçin veya Yazın'}
                  value={val}
                  disabled={this.isLoadingCityRoutes}
                  onchange={e => { this.dynamicFields[field.key] = e.target.value; this.route(e.target.value); }}
                  oninput={e => { this.dynamicFields[field.key] = e.target.value; }}
              />
          );
      }

      if (field.type === 'year') {
          return (
              <input className="FormControl" type="number" value={val || this.year()} style={inputStyle}
                  oninput={e => {
                      this.dynamicFields[field.key] = e.target.value;
                      this.year(e.target.value);
                  }} />
          );
      }

      // Varsayılan: text
      return (
          <input className="FormControl" value={val} style={inputStyle}
              oninput={e => { this.dynamicFields[field.key] = e.target.value; }}
              placeholder={field.label} />
      );
  }

  getRawData() {
      const base = {
          company: this.company(),
          plate: this.plate(),
          brand: this.brand(),
          model: this.model(),
          location: this.location(),
          year: this.year(),
          city: this.city(),
          route: this.route(),
          fleetCode: this.fleetCode(),
          customMusic: this.customMusic(),
          customGps: this.customGps(),
          customScope: this.customScope(),
      };
      // Dinamik alanları yalnızca aktif bir kategori şeması (dinamik form) kullanılıyorsa önceliklendir;
      // standart formdayken AI'nın dynamicFields'a yazdığı eski değerler kullanıcının düzenlemelerini ezmemeli!
      if (this.categorySchema && this.categorySchema.fields_config && this.dynamicFields) {
          base.dynamicFields = { ...this.dynamicFields };
          Object.keys(this.dynamicFields).forEach(key => {
              const v = this.dynamicFields[key];
              if (v !== undefined && v !== null && String(v).trim() !== '') {
                  base[key] = v;
              }
          });
      }
      // Çoklu açıklama durumu (Özelleştir / Info pencerelerinden dönüşte korunur)
      if (this.isMulti()) {
          this.photoData[this.photoIndex] = this.snapshot();
          base.captionMode = 'multi';
          base.photoIndex = this.photoIndex;
          base.photoData = JSON.parse(JSON.stringify(this.photoData));
          base.customPerPhoto = this.customPayload().perPhoto;
      }
      return base;
  }

  prepareData() {
    // Dinamik şema varsa şablon tabanlı çıktı üret
    if (this.categorySchema && this.categorySchema.output_template) {
        return this.prepareDynamicData();
    }

    const lines = [];

    if (this.isCityMode) {
        const brandVal = this.brand();
        const modelVal = this.model();
        let line1 = '';
        if (brandVal && modelVal) line1 = `${brandVal} ${modelVal}`;
        else if (brandVal) line1 = brandVal;
        else if (modelVal) line1 = modelVal;
        if (line1) lines.push(`- **${line1}**`);

        const fleetVal = this.fleetCode();
        const plateVal = this.plate();
        let line2 = '';
        if (fleetVal && plateVal) line2 = `${fleetVal} | ${plateVal}`;
        else if (fleetVal) line2 = fleetVal;
        else if (plateVal) line2 = plateVal;
        if (line2) lines.push(`- **${line2}**`);

        const routeVal = this.route();
        let line3 = '';
        if (routeVal) {
            if (routeVal.includes(' | ')) {
                line3 = routeVal;
            } else {
                const dashIndex = routeVal.indexOf(' - ');
                if (dashIndex !== -1) {
                    const code = routeVal.substring(0, dashIndex).trim();
                    const name = routeVal.substring(dashIndex + 3).trim();
                    line3 = `${code} | ${name}`;
                } else {
                    line3 = routeVal;
                }
            }
        }
        if (line3) lines.push(`- **${line3}**`);

        // Şehir içinde semt önemlidir: "Kadıköy - İstanbul" merkez ilçede de tam yazılır
        const locVal = cityKunyePlace(this.location(), this.city());
        let yearVal = this.year();
        if (yearVal) yearVal = "'" + yearVal.toString().slice(-2);
        let line4 = '';
        if (locVal && yearVal) line4 = `${locVal} / ${yearVal}`;
        else if (locVal) line4 = locVal;
        else if (yearVal) line4 = yearVal;
        if (line4) lines.push(`- **${line4}**`);

        return lines.length > 0 ? lines.join('\n') : null;
    }

    const firmVal = this.company();
    const plateVal = this.plate();
    let line1 = '';
    if (firmVal && plateVal) line1 = `${firmVal} | ${plateVal}`;
    else if (firmVal) line1 = firmVal;
    else if (plateVal) line1 = plateVal;
    if (line1) lines.push(`- **${line1}**`);

    const brandVal = this.brand();
    const modelVal = this.model();
    let line2 = '';
    if (brandVal && modelVal) line2 = `${brandVal} ${modelVal}`;
    else if (brandVal) line2 = brandVal;
    else if (modelVal) line2 = modelVal;
    if (line2) lines.push(`- **${line2}**`);

    const rawLocVal = this.location();
    if (this.attrs.session && rawLocVal && String(rawLocVal).trim()) {
        this.attrs.session.locationName = String(rawLocVal).trim();
    }
    // Harita pini için tam metin korunur; künyede merkez ilçede yalnız il ("Ankara"), uzak ilçe,
    // terminal ve tesiste tamamı ("Polatlı - Ankara") yazılır. Hangi ilçenin merkez sayıldığı panelde (Çekim yerleri) belirlenir.
    const SPOT_TO_CITY = {
        asti: 'Ankara', kizilay: 'Ankara', ulus: 'Ankara', sihhiye: 'Ankara', esenboga: 'Ankara', konutkent: 'Ankara',
        hosdere: 'İstanbul', hadimkoy: 'İstanbul', harem: 'İstanbul', alibeykoy: 'İstanbul', eminonu: 'İstanbul', taksim: 'İstanbul',
        mecidiyekoy: 'İstanbul', dudullu: 'İstanbul', izotas: 'İzmir', alsancak: 'İzmir',
    };
    let locVal = rawLocVal;
    if (rawLocVal) {
        const spot = SPOT_TO_CITY[foldName(String(rawLocVal).split(/\s+[-–]\s+|,/)[0])];
        const known = kunyePlace(rawLocVal);
        if (known) locVal = known;
        else if (spot) locVal = spot;
        else if (/\s-\s|,/.test(rawLocVal) && !names.place.length) locVal = String(rawLocVal).split(/\s+-\s+|,/).pop().trim(); // liste inmedi: eskisi gibi il
        else if (!/\s-\s|,/.test(rawLocVal) && this.attrs.session && this.attrs.session.resolvedCity) locVal = this.attrs.session.resolvedCity;
    }
    let yearVal = this.year();
    if (yearVal) yearVal = "'" + yearVal.toString().slice(-2);

    let line3 = '';
    if (locVal && yearVal) line3 = `${locVal} / ${yearVal}`;
    else if (locVal) line3 = locVal;
    else if (yearVal) line3 = yearVal;
    if (line3) lines.push(`- **${line3}**`);

    return lines.length > 0 ? lines.join('\n') : null;
  }

  prepareDynamicData() {
      const template = this.categorySchema.output_template;
      const values = { ...this.dynamicFields };

      // Mevcut stream'lerden de değer al (eğer dynamicFields'te yoksa)
      if (!values.company && this.company()) values.company = this.company();
      if (!values.plate && this.plate()) values.plate = this.plate();
      if (!values.brand && this.brand()) values.brand = this.brand();
      if (!values.model && this.model()) values.model = this.model();
      if (!values.location && this.location()) values.location = this.location();
      if (!values.year && this.year()) values.year = this.year();
      if (!values.city && this.city()) values.city = this.city();
      if (!values.route && this.route()) values.route = this.route();
      if (!values.fleetCode && this.fleetCode()) values.fleetCode = this.fleetCode();

      // Şablondaki değişkenleri değerlerle değiştir
      let result = template;
      Object.keys(values).forEach(key => {
          const val = String(values[key] || '').trim();
          if (key === 'year' && val) {
              result = result.replace(new RegExp(`'\\{${key}\\}`, 'g'), "'" + val.slice(-2));
          }
          result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), val);
      });

      // Boş placeholder'ları temizle
      result = result.replace(/\{[a-z_]+\}/gi, '');
      // Boş ayırıcıları temizle
      result = result.replace(/\|\s*\*\*/g, '**').replace(/\*\*\s*\|/g, '**');
      // Tamamen boş satırları kaldır
      const lines = result.split('\n').filter(l => {
          const cleaned = l.replace(/[-*\s]/g, '');
          return cleaned.length > 0;
      });

      return lines.length > 0 ? lines.join('\n') : null;
  }

  /** Onayda yazım standardı: kullanıcının yazdığı "Varan Turizm" de "Varan" olur (çoklu açıklamada her fotoğraf) */
  applyCanon() {
      const fix = (s) => { ['company', 'brand', 'model', 'location'].forEach((f) => { if (s[f]) s[f] = canonValue(f, s[f]); }); return s; };
      (this.photoData || []).forEach((s) => s && fix(s));
      const cur = fix(this.snapshot());
      this.company(cur.company || ''); this.brand(cur.brand || ''); this.model(cur.model || ''); this.location(cur.location || '');
  }

  submit(e) {
    e.preventDefault();
    if (this.saving) return;
    this.isConfirmed = true;
    if (!this.editMode) this.learnAlias();
    this.applyCanon();
    // Birden Çok Açıklama: fotoğraf sırasıyla künye dizisi; Tek: tek künye metni
    const resultText = this.isMulti() ? this.buildPerPhotoTexts(true) : this.wrapKunye(this.prepareData(), true);
    const customData = this.customPayload();
    if (!this.editMode && window.__framioActiveQuickShare && typeof window.__framioActiveQuickShare.onKunyeConfirmed === 'function') {
      window.__framioActiveQuickShare.onKunyeConfirmed({
        brand: String((this.brand && this.brand()) || '').trim(),
        model: String((this.model && this.model()) || '').trim(),
        company: String((this.company && this.company()) || '').trim(),
        plate: String((this.plate && this.plate()) || '').trim(),
        year: (this.year && this.year()) ? Number(this.year()) : null,
      });
    }
    if (this.onsubmitCallback) {
      const ret = this.onsubmitCallback(resultText, customData);
      if (this.editMode && ret && typeof ret.then === 'function') {
        this.saving = true;
        m.redraw();
        ret.then(() => {
          this.saving = false;
          app.modal.close();
        }).catch(() => {
          this.saving = false;
          this.isConfirmed = false;
          m.redraw();
        });
        return;
      }
    }
    app.modal.close();
  }

  /** Kesin olmayan modelde listenin başına gelecek adaylar (seçili markanınkiler) */
  likelyModels() {
      const v = this.aiVehicle;
      if (!v) return [];
      // Seri kesin, beygir okunmadı ("Actros L MP6"): beygir seçenekleri öne gelir
      return (v.sure ? v.variants || [] : v.options).filter((o) => o.brand === this.brand() && o.model).map((o) => o.model);
  }

  likelyBrands() {
      const v = this.aiVehicle;
      return v && !v.sure ? [...new Set(v.options.map((o) => o.brand).filter(Boolean))] : [];
  }

  /**
   * Künye onaylandığında yapay zekânın tahmini ile üyenin yazdığı sunucuya bildirilir; tutan da tutmayan da
   * öğrenilir ve sonraki fotoğrafta hemen kullanılır. Tahmin ilk fotoğrafa aittir.
   */
  learnAlias() {
      const raw = this.aiRaw || {};
      const guess = (this.aiVehicle && this.aiVehicle.guess) || '';
      const own = this.isMulti() && this.photoIndex > 0 ? this.photoData[0] : null;
      const val = (k) => String((own ? own[k] : this[k]()) || '').trim();
      if (!guess && !raw.model && !this.aiPlaceGuess) return;
      const discussion = !window.__framioActiveQuickShare && app.current && typeof app.current.get === 'function' ? app.current.get('discussion') : null;
      app.request({
          method: 'POST',
          url: app.forum.attribute('apiUrl') + '/framio-media/ai-alias',
          body: { guess, ai_brand: raw.brand || '', ai_model: raw.model || '', brand: val('brand'), model: val('model'), place_guess: this.aiPlaceGuess || '', location: val('location'), city: val('city'), tag_slug: (this._currentTagSlugs || [])[0] || '', discussion_id: discussion ? discussion.id() : '' },
          errorHandler: () => {},
      }).catch(() => {});
  }

  goToInfo(e) {
      e.preventDefault();
      this.isConfirmed = true;
      const resultText = this.isMulti() ? this.buildPerPhotoTexts(false) : this.wrapKunye(this.prepareData(), false);
      const rawData = this.getRawData();
      if (this.onInfoCallback) this.onInfoCallback(resultText, rawData);
  }

  skip() {
      this.isConfirmed = true;
      const customData = this.customPayload();
      if (this.onskipCallback) this.onskipCallback(customData);
      app.modal.close();
  }

  cancel(e) {
      if(e) e.preventDefault();
      if (this.editMode) {
          this.isConfirmed = true;
          app.modal.close();
          return;
      }
      if (!this.isConfirmed) {
          if (confirm("Yükleme İptal Edilip İmza Seçimine Geri Dönülecektir. Onaylıyor Musunuz?")) {
              this.isConfirmed = true;
              if (this.ongobackCallback) this.ongobackCallback();
              app.modal.close();
          }
      }
  }
}


