import app from 'flarum/forum/app';
import { brand } from '../brand';
import ShareModal from '../components/ShareModal';
import Studio from './Studio';
import * as E from './engine';
import * as T from './templates';
import { AccountPick, FeedPicker, When, isPast, whenLabel } from './util';

/** Hikâye stüdyosunun ekranı (yeni tasarım). Davranış Studio.js, çizim engine.js, şablonlar templates.js. */

const PANELS = [['Şablon', 'fas fa-table-cells-large'], ['Öge', 'fas fa-shapes'], ['Yazı', 'fas fa-font'], ['Fotoğraf', 'fas fa-image'], ['Zemin', 'fas fa-fill-drip'], ['Katman', 'fas fa-layer-group']];
const COLORS = ['#ffffff', '#0e1116', '#a50020', '#ffd84d', '#1673b8', '#14603a'];
const TYPE_ICON = { text: 'fas fa-font', photo: 'fas fa-image', logo: 'fas fa-star', exif: 'fas fa-camera', shape: 'fas fa-shapes' };

/** Küçük sayfa görüntüsü; yalnız içeriği değişince yeniden çizilir */
const Mini = {
  oncreate(v) { this.go(v); },
  onupdate(v) { this.go(v); },
  go({ attrs, dom }) {
    if (this.last === attrs.stamp && this.page === attrs.page) return;
    this.last = attrs.stamp;
    this.page = attrs.page;
    E.draw(dom, attrs.page, { width: attrs.width || 240 });
  },
  view: () => <canvas width="240" height="427" aria-hidden="true"></canvas>,
};

const icon = (name) => <i className={name}></i>;
const seg = (list, cur, pick) => <div className="Sh-seg">{list.map(([k, name]) => <button type="button" className={cur === k ? 'is-on' : ''} onclick={() => pick(k)}>{name}</button>)}</div>;
const slider = (name, value, min, max, step, show, on) => (
  <label className="St-slide"><span>{name}<b>{show(value)}</b></span>
    <input type="range" min={min} max={max} step={step} value={value} oninput={(e) => { on(Number(e.target.value)); }} /></label>
);
const drag = (s, fn) => ({ draggable: true, ondragstart: (e) => { s.carried = fn; e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', 'parça'); e.redraw = false; }, ondragend: () => { s.carried = null; } });

const colors = (s, value, pick, none) => (
  <div className="St-colors">
    {none ? <button type="button" className={'St-none' + (value ? '' : ' is-on')} title={none} aria-label={none} onclick={() => pick(null)}></button> : null}
    {[...COLORS, ...E.palette(s.lib().photos[0]).slice(0, 5)].map((c) => <button type="button" className={'St-c' + (value === c ? ' is-on' : '')} style={{ '--c': c }} title={c} aria-label={'Renk ' + c} onclick={() => pick(c)}></button>)}
    <label className="St-any" title="Başka renk"><input type="color" aria-label="Başka renk" value={value || '#ffffff'} oninput={(e) => pick(e.target.value)} /></label>
  </div>
);

/* ── Araç çubuğu ── */

const pop = (s, key, label, body, cls) => (
  <span className={'St-tool' + (s.pop === key ? ' is-open' : '')}>
    <button type="button" data-pop aria-expanded={String(s.pop === key)} onclick={() => (s.pop = s.pop === key ? null : key)}>{label}</button>
    {s.pop === key ? <div className={'St-pop ' + (cls || '')}>{body()}</div> : null}
  </span>
);

const fontMenu = (s, el) => pop(s, 'font', [el.font || 'Exo 2', icon('fas fa-chevron-down')], () => {
  const groups = {};
  E.fontList().forEach((f) => { (groups[f.category] = groups[f.category] || []).push(f.name); });
  return Object.keys(groups).map((g) => [<h5>{g}</h5>, groups[g].map((f) => <button type="button" className={'St-f' + (f === el.font ? ' is-on' : '')} style={{ '--f': `"${f}"` }} onclick={() => { s.pop = null; s.set({ font: f }); E.loadFont(f).then(() => { s.set({}, 'font'); }); }}>{f}</button>)]);
}, 'St-fonts');

const sizer = (s, el) => {
  const text = el.type === 'text';
  const now = Math.round(text ? el.size : (el.w / E.W) * 100);
  return (
    <span className="St-size" title="Boyut">
      <button type="button" aria-label="Küçült" onclick={() => s.resizeTo(text ? Math.max(12, now - 4) / now : 0.95)}>{icon('fas fa-minus')}</button>
      <input type="text" inputmode="numeric" aria-label="Boyut" value={text ? now : '%' + now} onchange={(e) => { const v = parseInt(e.target.value.replace(/\D/g, ''), 10); if (v) s.resizeTo(v / now); }} />
      <button type="button" aria-label="Büyüt" onclick={() => s.resizeTo(text ? (now + 4) / now : 1.05)}>{icon('fas fa-plus')}</button>
    </span>
  );
};

const dot = (c) => <i className={'St-dot' + (c ? ' St-c' : ' is-none')} style={c ? { '--c': c } : {}}></i>;
const colorTool = (s, key, name, value, set, none) => pop(s, key, name ? [<span>{name}</span>, dot(value)] : dot(value), () => colors(s, value, set, none));

const placeMenu = (s) => pop(s, 'konum', 'Konum', () => [
  <h5>Sırası</h5>,
  <div className="St-two"><button type="button" onclick={() => s.order('front')}>En öne</button><button type="button" onclick={() => s.order(1)}>Öne</button><button type="button" onclick={() => s.order(-1)}>Arkaya</button><button type="button" onclick={() => s.order('back')}>En arkaya</button></div>,
  <h5>Sayfaya hizala</h5>,
  <div className="St-two">{[['left', 'Sola'], ['top', 'Üste'], ['centerX', 'Yatay orta'], ['centerY', 'Dikey orta'], ['right', 'Sağa'], ['bottom', 'Alta']].map(([k, n]) => <button type="button" onclick={() => s.align(k)}>{n}</button>)}</div>,
  slider('Açı', s.el.rot || 0, -180, 180, 1, (v) => v + '°', (v) => s.set({ rot: v }, 'aci')),
]);

const fade = (s, el) => pop(s, 'saydam', 'Saydamlık', () => slider('Görünürlük', Math.round((el.op == null ? 1 : el.op) * 100), 5, 100, 1, (v) => '%' + v, (v) => s.set({ op: v / 100 }, 'op')));

const ends = (s, el) => [
  <u></u>,
  <button type="button" title={el.lock ? 'Kilidini aç' : 'Kilitle'} aria-label={el.lock ? 'Kilidini aç' : 'Kilitle'} aria-pressed={String(!!el.lock)} onclick={() => s.set({ lock: !el.lock })}>{icon(el.lock ? 'fas fa-lock' : 'fas fa-lock-open')}</button>,
  <button type="button" title="Çoğalt (Ctrl D)" aria-label="Çoğalt" onclick={() => s.duplicate()}>{icon('far fa-clone')}</button>,
  <button type="button" title="Sil (Delete)" aria-label="Sil" onclick={() => s.remove()}>{icon('fas fa-trash-can')}</button>,
];

const FRAMES = [['none', 'Çerçevesiz'], ['polaroid', 'Polaroid'], ['polaroid_tape', 'Bantlı polaroid'], ['tape_corners', 'Köşeden bantlı'], ['film', 'Film şeridi']];
const EFFECTS = [[null, 'Düz'], ['soft', 'Yumuşak gölge'], ['strong', 'Güçlü gölge'], ['outline', 'Dış çizgi'], ['hollow', 'İçi boş']];
const list = (items, cur, pick) => items.map(([k, n]) => <button type="button" className={cur === k || (!cur && (k === null || k === 'none' || k === 0)) ? 'is-on' : ''} onclick={() => pick(k)}>{n}</button>);

const aligns = { left: ['center', 'fas fa-align-left', 'Sola yaslı'], center: ['right', 'fas fa-align-center', 'Ortalı'], right: ['left', 'fas fa-align-right', 'Sağa yaslı'] };

const TOOLS = {
  text: (s, el) => {
    const a = aligns[el.align || 'left'];
    const single = (E.fontList().find((f) => f.name === el.font) || {}).hasBold === false;
    return [
      fontMenu(s, el), <u></u>, sizer(s, el), <u></u>,
      el.bg ? colorTool(s, 'etiket', 'Zemin', el.bg, (c) => s.set({ bg: c }, 'bg')) : null,
      colorTool(s, 'renk', el.bg ? 'Yazı' : '', el.color, (c) => s.set({ color: c }, 'renk')),
      <button type="button" className={el.weight >= 700 ? 'is-on' : ''} disabled={single} title={single ? 'Bu yazı tipinin kalını yok' : 'Kalın'} aria-label="Kalın" aria-pressed={String(el.weight >= 700)} onclick={() => s.set({ weight: el.weight >= 700 ? 400 : 800 })}><b>K</b></button>,
      <button type="button" className={el.upper ? 'is-on' : ''} title="Büyük harf" aria-label="Büyük harf" aria-pressed={String(!!el.upper)} onclick={() => s.set({ upper: !el.upper })}>AA</button>,
      <button type="button" title={a[2]} aria-label={'Hizalama: ' + a[2]} onclick={() => s.set({ align: a[0] })}>{icon(a[1])}</button>, <u></u>,
      pop(s, 'aralik', 'Aralık', () => [slider('Harf', Math.round((el.ls || 0) * 100), -8, 40, 1, (v) => v, (v) => s.set({ ls: v / 100 }, 'ls')), slider('Satır', Math.round((el.lh || 1.15) * 100), 80, 200, 5, (v) => v / 100, (v) => s.set({ lh: v / 100 }, 'lh'))]),
      pop(s, 'efekt', 'Efekt', () => [list(EFFECTS, el.fx, (k) => s.set({ fx: k })), <h5>Yazının zemini</h5>, colors(s, el.bg, (c) => s.set({ bg: c }, 'bg'), 'Zeminsiz'), <h5>Çerçeve çizgisi</h5>, colors(s, el.border, (c) => s.set({ border: c }, 'cizgi'), 'Çizgisiz')]),
      fade(s, el), placeMenu(s), ends(s, el),
    ];
  },
  photo: (s, el) => [
    <button type="button" className={s.replacing ? 'is-on' : ''} onclick={() => { s.replacing = s.replacing ? null : el.id; s.panel = 'Fotoğraf'; }}>Değiştir</button>, <u></u>, sizer(s, el), <u></u>,
    pop(s, 'cerceve', 'Çerçeve', () => list(FRAMES, el.frame, (k) => s.set({ frame: k }))),
    pop(s, 'kose', 'Köşe', () => list([[0, 'Keskin'], [12, 'Az yuvarlak'], [24, 'Yuvarlak'], [36, 'Çok yuvarlak']], el.radius || 0, (k) => s.set({ radius: k, frame: 'none' }))),
    pop(s, 'kenar', 'Kenarlık', () => [slider('Kalınlık', el.border || 0, 0, 40, 1, (v) => v, (v) => s.set({ border: v }, 'kenar')), colors(s, el.borderColor || '#ffffff', (c) => s.set({ borderColor: c, border: el.border || 8 }, 'kenarRenk'))]),
    pop(s, 'golge', 'Gölge', () => list([['none', 'Gölgesiz'], ['soft', 'Yumuşak'], ['deep', 'Derin']], el.shadow || 'none', (k) => s.set({ shadow: k }))), <u></u>,
    pop(s, 'isik', 'Işık ve renk', () => [
      slider('Parlaklık', el.bright || 100, 50, 150, 1, (v) => v - 100, (v) => s.set({ bright: v }, 'isik')), slider('Kontrast', el.contrast || 100, 50, 150, 1, (v) => v - 100, (v) => s.set({ contrast: v }, 'kontrast')), slider('Doygunluk', el.sat || 100, 1, 200, 1, (v) => v - 100, (v) => s.set({ sat: v }, 'doygun')),
      <button type="button" onclick={() => s.set({ bright: 100, contrast: 100, sat: 100 })}>Eski haline döndür</button>]),
    pop(s, 'cevir', 'Çevir', () => [<button type="button" className={el.flipX ? 'is-on' : ''} onclick={() => s.set({ flipX: !el.flipX })}>Yatay</button>, <button type="button" className={el.flipY ? 'is-on' : ''} onclick={() => s.set({ flipY: !el.flipY })}>Dikey</button>]), <u></u>,
    fade(s, el), placeMenu(s), ends(s, el),
  ],
  logo: (s, el) => [sizer(s, el), <u></u>, colorTool(s, 'renk', 'Renk', el.tint, (c) => s.set({ tint: c }, 'renk'), 'Kendi rengi'), <u></u>, fade(s, el), placeMenu(s), ends(s, el)],
  exif: (s, el) => [
    fontMenu(s, el), <u></u>, sizer(s, el), <u></u>, colorTool(s, 'renk', '', el.color, (c) => s.set({ color: c }, 'renk')),
    pop(s, 'gorunum', 'Görünüm', () => list([['glass', 'Buzlu cam'], ['solid', 'Dolu'], ['line', 'Çizgili'], ['plain', 'Zeminsiz']], el.look, (k) => s.set({ look: k }))),
    pop(s, 'bilgi', 'Bilgiler', () => [['camera', 'Kamera'], ['lens', 'Lens'], ['shutter', 'Enstantane'], ['aperture', 'Diyafram'], ['iso', 'ISO'], ['focal', 'Odak']].map(([k, n]) => <label className="St-field">{n}<input type="text" value={el.data[k] || ''} oninput={(e) => s.set({ data: { ...el.data, [k]: e.target.value } }, 'bilgi')} /></label>)),
    fade(s, el), placeMenu(s), ends(s, el),
  ],
  shape: (s, el) => [
    sizer(s, el), <u></u>, colorTool(s, 'renk', 'Renk', el.color, (c) => s.set({ color: c }, 'renk')),
    el.kind === 'frame' ? pop(s, 'kalin', 'Kalınlık', () => slider('Çizgi', Math.round(el.stroke || 8), 2, 60, 1, (v) => v, (v) => s.set({ stroke: v }, 'kalin'))) : el.kind === 'line' ? pop(s, 'kalin', 'Kalınlık', () => slider('Çizgi', Math.round(el.h), 2, 60, 1, (v) => v, (v) => s.set({ h: v }, 'kalin'))) : null,
    fade(s, el), placeMenu(s), ends(s, el),
  ],
};

function toolbar(s) {
  const el = s.el;
  if (el) return TOOLS[el.type](s, el);
  return [
    <span className="St-name">{s.pages.length > 1 ? `${s.i + 1}. sayfa` : 'Sayfa'}</span>, <u></u>,
    colorTool(s, 'zemin', 'Zemin', s.page.bg.type === 'color' ? s.page.bg.color : null, (c) => s.bg({ type: 'color', color: c }, 'zemin')), <u></u>,
    <button type="button" onclick={() => s.copyPage()}>Sayfayı çoğalt</button>,
    s.pages.length > 1 ? <button type="button" onclick={() => s.removePage()}>Sayfayı sil</button> : null,
    s.resumed || !s.untouched ? <button type="button" onclick={() => s.restart()}>Baştan başla</button> : null,
  ];
}

/* ── Paneller ── */

const addPhotos = (s) => (
  <div className="St-pair">
    <label className="St-soft">Bilgisayardan<input type="file" multiple accept="image/jpeg,image/png,image/webp" onchange={(e) => { const f = Array.from(e.target.files); e.target.value = ''; if (f.length) s.addFiles(f); }} /></label>
    <button type="button" className="St-soft" onclick={() => (s.picking = true)}>Forumdan</button>
  </div>
);

const PANEL = {
  'Şablon'(s) {
    const lib = s.lib();
    if (!lib.photos.length) return [<p className="St-lead">Hikâyenize bir fotoğraf ekleyin, şablonlar onunla hazırlansın.</p>, addPhotos(s)];
    const list = T.TEMPLATES.filter((t) => T.usable(t, lib));
    const stamp = lib.photos.slice(0, 3).join() + JSON.stringify(lib.info) + JSON.stringify(lib.exif) + lib.logo + s.assets;
    if (s.tplStamp !== stamp) { s.tplStamp = stamp; s.tpl = list.map((t) => T.make(t, lib)); }
    return [
      s.resumed ? <p className="St-lead">Kaldığınız yerden devam ediyorsunuz. <button type="button" className="Sh-link" onclick={() => s.restart()}>Baştan başla</button></p> : null,
      <h4>Hazır şablonlar</h4>,
      <div className="St-templates">{list.map((t, n) => <button type="button" onclick={() => s.useTemplate(t)}><Mini page={s.tpl[n]} stamp={stamp} /><span>{t.name}</span></button>)}</div>,
    ];
  },
  'Öge'(s) {
    const lib = s.lib();
    const { info, exif } = lib;
    const facts = [['Firma', info.company, 800], ['Plaka', info.plate, 800], ['Model', info.model, 400], ['Yer', info.city, 400], ['Hat', info.route, 400], ['Fotoğrafçı', lib.author, 400]].filter((f) => f[1]);
    const putText = (n, v, w) => (at) => { s.add(T.makeText(s.page, v, { name: n, size: 64, weight: w }, at)); m.redraw(); };
    const putLogo = (tint, src) => (at) => { s.add(T.makeLogo(s.page, src, tint, at)); m.redraw(); };
    return [
      <h4>Fotoğrafın bilgileri<span>Tıkla ya da sürükle</span></h4>,
      <div className="St-parts">
        {facts.map(([n, v, w]) => { const f = putText(n, v, w); return <button type="button" title={n} style={{ fontWeight: w }} {...drag(s, f)} onclick={() => f()}>{v}</button>; })}
        {lib.hasExif ? (() => { const f = (at) => { s.add(T.makeExif(s.page, lib, at)); m.redraw(); }; return <button type="button" className="is-wide" {...drag(s, f)} onclick={() => f()}>{[exif.shutter, exif.aperture, exif.iso && 'ISO ' + exif.iso, exif.focal].filter(Boolean).map((v) => <span>{v}</span>)}</button>; })() : null}
      </div>,
      <h4>Etiketler</h4>,
      <div className="St-parts">
        {T.LABELS.map(([v, o]) => { const f = (at) => { s.add(T.makeLabel(s.page, v, o, at)); m.redraw(); }; return <button type="button" className={o.border ? 'is-outline' : 'St-c'} style={{ '--c': o.bg, '--t': o.color, fontWeight: 700 }} {...drag(s, f)} onclick={() => f()}>{v}</button>; })}
      </div>,
      lib.logo ? [<h4>Logo</h4>,
        <div className="St-parts is-logo">
          {[['#ffffff', lib.logo, ''], ['#0e1116', lib.logo, 'is-light']].concat(s.colorLogo ? [[null, s.colorLogo, 'is-light']] : []).map(([t, src, c]) => { const f = putLogo(t, src); return <button type="button" className={c} aria-label="Logo ekle" {...drag(s, f)} onclick={() => f()}><img src={src} alt="" draggable={false} style={{ filter: t === '#ffffff' ? 'brightness(0) invert(1)' : t ? 'brightness(0)' : '' }} /></button>; })}
        </div>] : null,
      <h4>Çizgi ve şekil</h4>,
      <div className="St-shapes">
        {[['line', 'Çizgi'], ['rect', 'Kare'], ['frame', 'Çerçeve'], ['circle', 'Daire'], ['arrow', 'Ok']].map(([k, n]) => { const f = (at) => { s.add(T.makeShape(s.page, k, at)); m.redraw(); }; return <button type="button" title={n} aria-label={n} {...drag(s, f)} onclick={() => f()}>{k === 'arrow' ? icon('fas fa-arrow-right') : <i className={'is-' + k}></i>}</button>; })}
      </div>,
    ];
  },
  'Yazı'(s) {
    const { info } = s.lib();
    if (!s.stylesAsked) { s.stylesAsked = true; T.STYLES.forEach(([f]) => E.loadFont(f)); }
    const put = (v, o, edit) => (at) => { s.add(T.makeText(s.page, v, o, at), { edit }); m.redraw(); };
    return [
      <div className="St-adds">
        {[['Başlık ekle', 'Başlık', { name: 'Başlık', size: 104, weight: 800 }], ['Alt başlık ekle', 'Alt başlık', { name: 'Alt başlık', size: 64, weight: 600 }], ['Küçük yazı ekle', 'Yazı', { size: 42 }]].map(([n, v, o]) => { const f = put(v, o, true); return <button type="button" className="St-soft" {...drag(s, f)} onclick={() => f()}>{n}</button>; })}
      </div>,
      <h4>Hazır yazılar<span>Tıkla ya da sürükle</span></h4>,
      <div className="St-parts is-style">
        {T.STYLES.map(([font, key, sample, o]) => {
          const v = (key && info[key]) || sample;
          const f = put(v, { ...o, font, weight: o.weight || 400 });
          return <button type="button" className="St-f" style={{ '--f': `"${font}"`, fontWeight: o.weight || 400 }} {...drag(s, f)} onclick={() => f()}><span>{v}</span></button>;
        })}
      </div>,
      <p className="St-lead">Yazıyı değiştirmek için sayfada üstüne çift tıklayın.</p>,
    ];
  },
  'Fotoğraf'(s) {
    const el = s.el && s.el.type === 'photo' ? s.el : null;
    const count = s.page.els.filter((e) => e.type === 'photo').length;
    return [
      s.replacing ? <p className="St-lead">Seçtiğiniz fotoğraf, sayfadakinin yerine geçecek. <button type="button" className="Sh-link" onclick={() => (s.replacing = null)}>Vazgeç</button></p> : null,
      addPhotos(s),
      s.images.length ? <h4>Fotoğraflar</h4> : null,
      <div className="St-photos">{s.images.map((u) => { const f = (at) => s.usePhoto(u, at); return <button type="button" className={el && el.src === u ? 'is-on' : ''} aria-label="Fotoğrafı ekle" {...drag(s, f)} onclick={() => f()}><img src={E.displayUrl(u)} loading="lazy" alt="" draggable={false} /></button>; })}</div>,
      s.images.length ? [<h4>Yerleşim</h4>,
        <div className="St-layouts">{T.LAYOUTS.map((rows) => {
          const need = T.layoutCount(rows);
          return <button type="button" disabled={s.images.length < need || count > need} title={s.images.length < need ? `${need} fotoğraf gerekiyor` : `${need} fotoğraf`} aria-label={`${need} fotoğraflı yerleşim`} onclick={() => s.useLayout(rows)}>{rows.map((n) => <span>{Array.from({ length: n }, () => <i></i>)}</span>)}</button>;
        })}</div>] : null,
    ];
  },
  'Zemin'(s) {
    const bg = s.page.bg;
    const src = s.lib().photos[0];
    const pal = E.palette(src);
    const swatch = (c) => <button type="button" className={'St-c' + (bg.type === 'color' && bg.color === c ? ' is-on' : '')} style={{ '--c': c }} aria-label={'Zemin ' + c} onclick={() => s.bg({ type: 'color', color: c })}></button>;
    const site = (s.p.backgrounds || []).filter((b) => (b.type === 'image' || b.type === 'video') && (b.url || b.file));
    return [
      pal.length ? [<h4>Fotoğraftaki renkler</h4>, <div className="St-swatches">{pal.map(swatch)}</div>] : null,
      <h4>Renkler</h4>,
      <div className="St-swatches">{['#0e1116', '#a50020', '#1e3a8a', '#14532d', '#ffd84d', '#f3f4f6', '#ffffff'].map(swatch)}<label className="St-any" title="Başka renk"><input type="color" aria-label="Başka renk" value={bg.color || '#0e1116'} oninput={(e) => s.bg({ type: 'color', color: e.target.value }, 'zemin')} /></label></div>,
      src ? [<h4>Fotoğraftan</h4>,
        <div className="St-photoBg">
          <button type="button" className={bg.type === 'blur' ? 'is-on' : ''} onclick={() => s.bg({ type: 'blur', src })}><span><img src={E.displayUrl(src)} alt="" /></span>Bulanık</button>
          <button type="button" className={bg.type === 'gradient' ? 'is-on' : ''} onclick={() => s.bg({ type: 'gradient', color: pal[0] || '#3a4352', color2: '#0e1116' })}><span className="St-c" style={{ '--c': `linear-gradient(${pal[0] || '#3a4352'}, #0e1116)` }}></span>Renk geçişi</button>
        </div>] : null,
      bg.type === 'gradient' ? [<h4>Geçişin renkleri</h4>, <div className="St-pair"><label className="St-soft">Üst<input type="color" value={bg.color} oninput={(e) => s.bg({ ...bg, color: e.target.value }, 'gecis')} /></label><label className="St-soft">Alt<input type="color" value={bg.color2} oninput={(e) => s.bg({ ...bg, color2: e.target.value }, 'gecis')} /></label></div>] : null,
      site.length ? [<h4>Sitenin zeminleri</h4>,
        <div className="St-siteBg">{site.map((b) => { const u = s.p.getAbsoluteAssetUrl(b.url || '/assets/backgrounds/' + b.file); return <button type="button" className={bg.src === u ? 'is-on' : ''} title={b.name} aria-label={b.name} onclick={() => s.bg({ type: b.type, src: u, color: '#0e1116' })}>{b.type === 'video' ? [<video src={u} muted preload="metadata"></video>, icon('fas fa-play')] : <img src={u} loading="lazy" alt="" />}</button>; })}</div>] : null,
    ];
  },
  'Katman'(s) {
    const els = s.page.els.slice().reverse();
    return [
      els.length ? null : <p className="St-lead">Bu sayfada henüz bir şey yok.</p>,
      <div className="St-layers">
        {els.map((el) => (
          <div className={['St-layer', el.id === s.sel ? 'is-on' : '', el.hide ? 'is-off' : '', s.over === el.id ? 'is-target' : ''].join(' ')} draggable={true}
            ondragstart={(e) => { s.layer = el.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', el.id); e.redraw = false; }}
            ondragover={(e) => { if (!s.layer) { e.redraw = false; return; } e.preventDefault(); if (s.over === el.id) e.redraw = false; else s.over = el.id; }}
            ondrop={(e) => { e.preventDefault(); if (s.layer) s.moveLayer(s.layer, el.id); s.layer = s.over = null; }}
            ondragend={() => { s.layer = s.over = null; }}>
            <i className="fas fa-grip-vertical"></i>
            <button type="button" className="St-layerName" onclick={() => { s.select(el.id); s.paint(); }}>
              {el.type === 'photo' ? <img src={E.displayUrl(el.src)} alt="" draggable={false} /> : <em>{icon(TYPE_ICON[el.type])}</em>}
              <span>{el.type === 'text' ? el.text.replace(/\n/g, ' ') : el.name}</span>
            </button>
            <button type="button" aria-label={el.lock ? 'Kilidini aç' : 'Kilitle'} title={el.lock ? 'Kilidini aç' : 'Kilitle'} onclick={() => { s.select(el.id); s.set({ lock: !el.lock }); }}>{icon(el.lock ? 'fas fa-lock' : 'fas fa-lock-open')}</button>
            <button type="button" aria-label={el.hide ? 'Göster' : 'Gizle'} title={el.hide ? 'Göster' : 'Gizle'} onclick={() => { s.select(el.id); s.set({ hide: !el.hide }); }}>{icon(el.hide ? 'far fa-eye-slash' : 'far fa-eye')}</button>
          </div>
        ))}
      </div>,
      els.length > 1 ? <p className="St-lead">Üstteki parça önde durur. Sırayı sürükleyerek değiştirin.</p> : null,
    ];
  },
  Canva(s) {
    const p = s.p;
    const st = p.canvaStatus || {};
    const on = st.brand_connected || st.connected || st.user_connected;
    const made = p.canvaCurrentDesign;
    const links = String(app.forum.attribute('framio-social-share.canva_template_links') || '').split('\n').map((l) => { const [name, ...u] = l.split('|'); return [name.trim(), u.join('|').trim()]; }).filter(([n, u]) => n && /^https?:\/\//.test(u));
    return [
      <p className="St-lead">Tasarımınızı Canva’ya gönderin, orada bitirip buraya geri alın.</p>,
      <div className="Sh-row"><span>Hesap</span>{st.loading ? <b>Bakılıyor</b> : on ? <b>{brand().name}, bağlı</b> : <button type="button" className="Sh-link" onclick={() => p.connectCanva('brand')}>Canva hesabını bağla</button>}</div>,
      <button type="button" className="Sh-go" disabled={!on || p.canvaCreating || !s.page.els.length} onclick={() => s.toCanva('page')}>{p.canvaCreating ? 'Canva’ya gönderiliyor' : 'Bu sayfayı Canva’da aç'}</button>,
      <button type="button" className="St-soft" disabled={!on || p.canvaCreating || !s.images.length} onclick={() => s.toCanva('photo')}>Yalnız fotoğrafı gönder</button>,
      made ? [
        <h4>Canva’daki tasarımınız</h4>,
        <a className="St-soft" href={made.edit_url} target="_blank" rel="noopener noreferrer">Düzenlemeye devam et</a>,
        <div className="St-pair">
          <button type="button" className="St-soft" disabled={p.canvaExporting} onclick={() => s.fromCanva('png')}>{p.canvaExporting && p.canvaExportFormat === 'png' ? 'Alınıyor' : 'Sayfa olarak al'}</button>
          <button type="button" className="St-soft" disabled={p.canvaExporting} onclick={() => s.fromCanva('mp4')}>{p.canvaExporting && p.canvaExportFormat === 'mp4' ? 'Hazırlanıyor' : 'Video olarak al'}</button>
        </div>,
        p.canvaExportedImage && p.canvaExportedFormat === 'mp4' ? <div className="St-video"><video src={p.canvaExportedImage} controls muted loop playsinline></video><a className="St-soft" href={p.canvaExportedImage} download={brand().handle + '_canva_hikaye.mp4'} target="_blank" rel="noopener noreferrer">Videoyu indir</a></div> : null,
      ] : null,
      links.length ? [<h4>Kurumsal şablonlar</h4>, links.map(([n, u]) => <a className="Sh-row" href={u} target="_blank" rel="noopener noreferrer"><span>{n}</span>{icon('fas fa-arrow-up-right-from-square')}</a>)] : null,
    ];
  },
};

/* ── Sayfa alanı ── */

function stage(s) {
  const el = s.el;
  // Küçük yazıda kenar tutamaçları yazıyı örter
  const side = el && ((el.type === 'text' && el.h >= 90) || (el.type === 'shape' && el.kind !== 'arrow'));
  return (
    <div className="St-stage" onpointerdown={(e) => { if (e.target === e.currentTarget) { s.select(null); s.pop = null; s.paint(); } }}
      ondragover={(e) => { e.redraw = false; if (s.carried || Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files')) e.preventDefault(); }}
      ondrop={(e) => { e.preventDefault(); e.stopPropagation(); s.dropPart(e); }}>
      <div className="St-page" style={{ '--zoom': s.zoom / 100 }}>
        <canvas className="St-canvas" width="1080" height="1920" aria-label="Hikâye sayfası"
          oncreate={(v) => { s.canvas = v.dom; s.paint(); }} onremove={() => { s.canvas = null; }}
          onpointerdown={(e) => s.press(e)}
          onpointermove={(e) => { e.redraw = false; if (e.buttons) return; const at = s.point(e); const h = E.hit(s.page, at.x, at.y); e.currentTarget.style.cursor = h ? (h.lock ? 'default' : 'move') : 'default'; }}
          ondblclick={(e) => { const at = s.point(e); const h = E.hit(s.page, at.x, at.y); if (!h) return; s.select(h.id); if (h.type === 'text') s.edit(); else if (h.type === 'photo') { s.panel = 'Fotoğraf'; s.replacing = h.id; } }}></canvas>
        {s.safe ? <div className="St-safe" style={{ top: 0, height: (E.SAFE.top / E.H) * 100 + '%' }}><span>Profil çubuğu burayı örter</span></div> : null}
        {s.safe ? <div className="St-safe" style={{ bottom: 0, height: (1 - E.SAFE.bottom / E.H) * 100 + '%' }}><span>Mesaj alanı burayı örter</span></div> : null}
        <div className="St-guide is-x" hidden oncreate={(v) => (s.gx = v.dom)}></div>
        <div className="St-guide is-y" hidden oncreate={(v) => (s.gy = v.dom)}></div>
        <div className={'St-frame' + (el && el.lock ? ' is-locked' : '')} oncreate={(v) => { s.frame = v.dom; s.follow(); }} onupdate={() => s.follow()}>
          {el && !el.lock && s.editing !== el.id ? [
            [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => <i className="St-grip" style={{ left: x < 0 ? 0 : '100%', top: y < 0 ? 0 : '100%', cursor: x === y ? 'nwse-resize' : 'nesw-resize' }} onpointerdown={(e) => s.resizeFrom(e, x, y)}></i>),
            side ? [-1, 1].map((x) => <i className="St-grip is-side" style={{ left: x < 0 ? 0 : '100%', top: '50%' }} onpointerdown={(e) => s.resizeFrom(e, x, 0)}></i>) : null,
            side && el.type === 'shape' && el.kind !== 'line' ? [-1, 1].map((y) => <i className="St-grip is-flat" style={{ left: '50%', top: y < 0 ? 0 : '100%' }} onpointerdown={(e) => s.resizeFrom(e, 0, y)}></i>) : null,
            <i className="St-turn fas fa-rotate" title="Döndür" onpointerdown={(e) => s.rotateFrom(e)}></i>,
          ] : null}
          {el && s.editing === el.id ? <textarea className="St-write" aria-label="Yazı" spellcheck={false} value={el.text}
            oncreate={(v) => { s.area = v.dom; s.styleArea(el); v.dom.focus(); v.dom.select(); }} oninput={(e) => { s.typed(e.target.value); e.redraw = false; }} onblur={() => s.endEdit()}></textarea> : null}
        </div>
      </div>
    </div>
  );
}

function pageStrip(s) {
  return (
    <div className="St-pages">
      {s.pages.map((pg, i) => (
        <div className={['St-thumb', i === s.i ? 'is-on' : '', s.pageOver === i ? 'is-target' : ''].join(' ')} draggable={s.pages.length > 1}
          ondragstart={(e) => { s.pageDrag = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); e.redraw = false; }}
          ondragover={(e) => { if (s.pageDrag == null) { e.redraw = false; return; } e.preventDefault(); if (s.pageOver === i) e.redraw = false; else s.pageOver = i; }}
          ondrop={(e) => { if (s.pageDrag == null) return; e.preventDefault(); s.movePage(s.pageDrag, i); s.pageDrag = s.pageOver = null; }}
          ondragend={() => { s.pageDrag = s.pageOver = null; }}>
          <button type="button" aria-label={`${i + 1}. sayfaya geç`} aria-current={i === s.i ? 'true' : null} onclick={() => s.go(i)}><Mini page={pg} stamp={s.rev} width={200} /><span>{i + 1}. sayfa</span></button>
          {s.pages.length > 1 ? <button type="button" className="St-del" title="Sayfayı sil" aria-label={`${i + 1}. sayfayı sil`} onclick={() => s.removePage(i)}>{icon('fas fa-trash-can')}</button> : null}
        </div>
      ))}
      {s.pages.length < 10 ? <button type="button" className="St-addPage" onclick={() => s.addPage()}>Sayfa ekle</button> : null}
    </div>
  );
}

/* ── Üst çubuk ── */

const saveMenu = (s) => pop(s, 'indir', s.share.busy === 'Hazırlanıyor' ? 'Hazırlanıyor' : 'İndir', () => [
  s.page.bg.type === 'video' ? <button type="button" onclick={() => s.download('video')}>Video (5 saniye)</button> : null,
  <button type="button" onclick={() => s.download('jpg')}>{s.pages.length > 1 ? 'Bu sayfa, JPG' : 'JPG'}</button>,
  <button type="button" onclick={() => s.download('png')}>{s.pages.length > 1 ? 'Bu sayfa, PNG' : 'PNG'}</button>,
  s.pages.length > 1 ? <button type="button" onclick={() => s.download('all')}>Bütün sayfalar</button> : null,
  <button type="button" onclick={() => s.copy()}>Panoya kopyala</button>,
], 'is-right');

function sharePop(s) {
  const p = s.p;
  const x = s.share;
  const to = s.targets();
  const on = to.filter((t) => t.on);
  const pages = s.chosenPages();
  const meta = p.canPublishMetaStory() && p.accounts.length;
  const stop = !pages.length ? 'En az bir sayfa seçin' : !on.length ? 'Nereye paylaşacağınızı seçin' : isPast(x.when) ? 'Seçtiğiniz saat geçti' : pages.some((q) => !q.els.length && q.bg.type === 'color') ? 'Boş sayfayı doldurun ya da çıkarın' : '';
  return [
    <h3>Hikâyeyi paylaş</h3>,
    s.pages.length > 1 ? [<h5>Sayfalar</h5>, <div className="St-pick">{s.pages.map((pg, i) => { const off = x.off.includes(pg.id); return <button type="button" className={off ? '' : 'is-on'} aria-pressed={String(!off)} aria-label={`${i + 1}. sayfa`} onclick={() => { x.off = off ? x.off.filter((v) => v !== pg.id) : [...x.off, pg.id]; }}><Mini page={pg} stamp={s.rev} width={160} />{off ? null : icon('fas fa-check')}</button>; })}</div>] : null,
    <h5>Nereye</h5>,
    to.map((t) => <button type="button" className="St-target" role="switch" aria-checked={String(t.on)} disabled={t.k === 'site' && !!x.when} onclick={() => (x[t.k] = !x[t.k])}><i className={`${t.icon} is-${t.k}`}></i><span>{t.name}{t.note ? <small>{t.note}</small> : null}</span><u className={t.on ? 'is-on' : ''}></u></button>),
    meta && p.accounts.length > 1 ? <div className="St-account"><AccountPick accounts={p.accounts} index={p.selectedStoryAccountIndex} note="Instagram ve Facebook hesabı" onchange={(i) => { p.selectedStoryAccountIndex = i; x.done = {}; }} /></div> : null,
    meta ? <When value={x.when} open={x.open} ontoggle={() => (x.open = !x.open)} onchange={(v) => { x.when = v; if (!v) x.open = false; }} /> : null,
    pages.some((q) => q.bg.type === 'video') ? <p className="St-lead">Video zeminli sayfa, ağlarda fotoğraf olarak paylaşılır. Videosunu İndir’den alabilirsiniz.</p> : null,
    <button type="button" className="Sh-go" disabled={!!stop || !!x.busy} onclick={() => s.publish()}>{x.busy || stop || (x.when ? `${whenLabel(x.when)} için planla` : pages.length > 1 ? `${pages.length} sayfayı paylaş` : 'Paylaş')}</button>,
  ];
}

/** Hikâyenin telefonda görünüşü; sayfalar 5 saniyede bir ilerler */
class Preview {
  oninit({ attrs }) { this.i = attrs.s.i; }
  oncreate() { this.timer = setInterval(() => { this.t = (this.t || 0) + 1; if (this.t >= 5) this.step(1, true); m.redraw(); }, 1000); }
  onremove() { clearInterval(this.timer); }
  step(d, loop) { const n = this.s.pages.length; this.t = 0; this.i = loop ? (this.i + d) % n : Math.min(n - 1, Math.max(0, this.i + d)); }
  view({ attrs: { s } }) {
    this.s = s;
    const url = app.forum.attribute('logoUrl');
    return (
      <div className="St-preview" onclick={(e) => { if (e.target === e.currentTarget) s.preview = null; }}>
        <button type="button" className="Sh-x" aria-label="Önizlemeyi kapat" onclick={() => (s.preview = null)}>{icon('fas fa-times')}</button>
        <div className="St-phone">
          <div className="St-phonePage">
            <Mini page={s.pages[this.i]} stamp={s.rev + ':' + this.i} width={540} />
            <div className="St-phoneTop">
              <div>{s.pages.map((q, i) => <u className={i < this.i ? 'is-done' : i === this.i ? 'is-now' : ''}><i style={i === this.i ? { width: ((this.t || 0) + 1) * 20 + '%' } : {}}></i></u>)}</div>
              <p>{url ? <span className="Sh-logo" style={{ backgroundImage: `url("${url}")` }}></span> : null}<b>{brand().handle}</b><span>şimdi</span></p>
            </div>
            <button type="button" className="is-prev" aria-label="Önceki sayfa" onclick={() => this.step(-1)}></button>
            <button type="button" className="is-next" aria-label="Sonraki sayfa" onclick={() => this.step(1)}></button>
          </div>
          <div className="St-phoneBar"><span>Mesaj gönder</span>{icon('far fa-heart')}{icon('far fa-paper-plane')}</div>
        </div>
      </div>
    );
  }
}

export default class StudioView {
  oninit({ attrs }) { this.s = new Studio(attrs.p); }
  oncreate() { this.s.start(); }
  onremove() { this.s.stop(); }

  view({ attrs: { p } }) {
    const s = this.s;
    const panel = PANEL[s.panel] ? s.panel : 'Şablon';
    return (
      <div className="St-studio Sh-focus" tabindex="-1" oncreate={(v) => setTimeout(() => v.dom.isConnected && v.dom.focus({ preventScroll: true }), 60)}>
        <header className="St-bar">
          <div className="Sh-head">
            {p.attrs.canShare ? <button type="button" onclick={() => s.flush().then(() => app.modal.show(ShareModal, { ...p.attrs, canStory: true, initialState: p.attrs.shareState }))}>Gönderi</button> : null}
            <h2 className="is-on">Hikâye</h2>
          </div>
          <button type="button" title="Geri al (Ctrl Z)" aria-label="Geri al" disabled={!s.past.length} onclick={() => s.undo()}>{icon('fas fa-rotate-left')}</button>
          <button type="button" title="Yinele (Ctrl Y)" aria-label="Yinele" disabled={!s.next.length} onclick={() => s.redo()}>{icon('fas fa-rotate-right')}</button>
          <span className="St-saved" role="status">{{ yes: 'Taslağınız kaydedildi', wait: 'Kaydediliyor', no: 'Taslak bu tarayıcıda saklanamıyor' }[s.saved] || ''}</span>
          <button type="button" onclick={() => { s.endEdit(); s.pop = null; s.preview = true; }}>{icon('fas fa-play')}Önizle</button>
          {saveMenu(s)}
          <span className={'St-tool St-shareTool' + (s.pop === 'paylas' ? ' is-open' : '')}>
            <button type="button" className="Sh-go" data-pop aria-expanded={String(s.pop === 'paylas')} onclick={() => { s.endEdit(); s.pop = s.pop === 'paylas' ? null : 'paylas'; }}>Paylaş</button>
            {s.pop === 'paylas' ? <div className="St-pop St-share is-right">{sharePop(s)}</div> : null}
          </span>
          <button type="button" className="Sh-x" aria-label="Kapat" onclick={() => p.hide()}>{icon('fas fa-times')}</button>
        </header>
        <nav className="St-rail" aria-label="Araçlar">
          {PANELS.concat([['Canva', 'fas fa-palette']]).map(([n, i]) => <button type="button" className={n === panel ? 'is-on' : ''} aria-pressed={String(n === panel)} onclick={() => { s.panel = n; if (n !== 'Fotoğraf') s.replacing = null; }}>{icon(i)}{n}</button>)}
        </nav>
        <div className={'St-drawer is-' + (panel === 'Katman' ? 'layers' : 'plain')}>{s.booted ? m.fragment({ key: panel }, [PANEL[panel](s)]) : m.fragment({ key: 'bekle' }, [<p className="St-lead">Hazırlanıyor</p>])}</div>
        <div className="St-work">
          <div className="St-tools">{toolbar(s)}</div>
          {stage(s)}
          <footer className="St-foot">
            <button type="button" className={s.safe ? 'is-on' : ''} aria-pressed={String(s.safe)} onclick={() => (s.safe = !s.safe)}>Güvenli alan</button>
            <button type="button" className={s.guides ? 'is-on' : ''} aria-pressed={String(s.guides)} onclick={() => (s.guides = !s.guides)}>Hizalama çizgileri</button>
            <span><button type="button" aria-label="Uzaklaş" onclick={() => { s.zoom = Math.max(50, s.zoom - 10); setTimeout(() => s.paint()); }}>{icon('fas fa-minus')}</button><button type="button" title="Ekrana sığdır" onclick={() => { s.zoom = 100; }}>%{s.zoom}</button><button type="button" aria-label="Yakınlaş" onclick={() => { s.zoom = Math.min(250, s.zoom + 10); }}>{icon('fas fa-plus')}</button></span>
          </footer>
        </div>
        {pageStrip(s)}
        {s.picking ? <FeedPicker taken={s.images} onclose={() => (s.picking = false)} onpick={(u) => { s.picking = false; s.addUrls(u); }} /> : null}
        {s.preview ? <Preview s={s} /> : null}
      </div>
    );
  }
}
