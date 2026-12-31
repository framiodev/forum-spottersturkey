import app from 'flarum/forum/app';
import { OPENFREEMAP_STYLE } from './loadMapLibre';

/**
 * Fotoğraf haritasının yeni tasarımı (Framio Custom Homepage → "Yeni tasarım" açıkken, 768px ve üstü).
 * Kapalıyken ve telefonda PhotoMapView'in özgün görünümü çalışır.
 */
export const isModernMap = () => app.forum.attribute('framioNewDesign') === '1';

const isDark = () => String(document.documentElement.dataset.theme || '').startsWith('dark');

/** new maplibregl.Map ayarlarına eklenir */
export const modernMapOptions = () => ({
  style: isDark() ? 'https://tiles.openfreemap.org/styles/dark' : OPENFREEMAP_STYLE,
  // Sayfa kaydırılırken harita tekerleği yakalamasın
  cooperativeGestures: true,
  locale: {
    'CooperativeGesturesHandler.WindowsHelpText': 'Haritayı yakınlaştırmak için Ctrl tuşuna basılı tutup kaydırın',
    'CooperativeGesturesHandler.MacHelpText': 'Haritayı yakınlaştırmak için ⌘ tuşuna basılı tutup kaydırın',
    'CooperativeGesturesHandler.MobileHelpText': 'Haritayı iki parmağınızla kaydırın',
    'NavigationControl.ZoomIn': 'Yakınlaştır',
    'NavigationControl.ZoomOut': 'Uzaklaştır',
    'NavigationControl.ResetBearing': 'Kuzeye çevir',
    'AttributionControl.ToggleAttribution': 'Harita kaynakları',
    'Popup.Close': 'Kapat',
  },
});

/** Yer adları iki dilde alt alta yazılmasın: Türkçesi, yoksa Latin harflisi. Koyu haritada adlar okunur parlaklığa çıkar. */
export function turkishLabels(map) {
  const dark = isDark();
  map.getStyle().layers.forEach((layer) => {
    const field = layer.layout && layer.layout['text-field'];
    if (!field || !/name/.test(JSON.stringify(field))) return;
    map.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:tr'], ['get', 'name:latin'], ['get', 'name']]);
    if (!dark) return;
    map.setPaintProperty(layer.id, 'text-color', /^place|country/.test(layer.id) ? '#c9ced8' : '#8d94a1');
    map.setPaintProperty(layer.id, 'text-halo-color', '#101216');
  });
}

/** Kaynak yazısı açık başlar ve haritanın altını kapatır; (i) düğmesine toplanır */
export function collapseAttribution(map) {
  const el = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
  if (!el) return;
  el.classList.remove('maplibregl-compact-show');
  el.removeAttribute('open');
}

export const PIN = '#1d2128';
export const CLUSTER = ['step', ['get', 'point_count'], '#c62828', 15, '#a50000', 50, '#7a0000'];

const DATES = [
  [0, 'Tüm zamanlar'],
  [7, 'Son 7 gün'],
  [30, 'Son 30 gün'],
];

const number = (n) => Number(n || 0).toLocaleString('tr-TR');

/** view(): this = PhotoMapView */
export function modernMapView(vehicleChips) {
  const vehicles = vehicleChips.filter((c) => c.key === '' || this.vehicleCounts[c.key] > 0);
  const filtered = this.daysFilter > 0 || this.verifiedOnly;

  const tool = (icon, label, onclick, active, extra = {}) => (
    <button type="button" className={active ? 'is-active' : ''} title={label} aria-label={label} onclick={onclick} {...extra}>
      <i className={'icon ' + icon} aria-hidden="true"></i>
    </button>
  );
  const choice = (label, active, onclick, type = 'radio') => (
    <li>
      <button type="button" role={'menuitem' + type} aria-checked={active ? 'true' : 'false'} onclick={onclick}>
        <span>{label}</span>
        {active ? <i className="icon fas fa-check" aria-hidden="true"></i> : null}
      </button>
    </li>
  );
  const menu = (name) => () => (this.menu = this.menu === name ? null : name);
  const layer = (satellite, heat) => () => {
    if (this.isSatellite !== satellite) this.toggleSatellite();
    if (this.isHeatmap !== heat) this.toggleHeatmap();
  };

  return (
    <div className={'PhotoMap' + (this.isFullscreen ? ' is-fullscreen' : '')}>
      <div className="PhotoMap-frame" style={{ height: this.isFullscreen ? '100vh' : this.attrs.height || '540px' }}>
        <div className="PhotoMap-canvas" oncreate={(v) => this.initMap(v.dom)} />

        <div className="PhotoMap-top">
          <form
            className="PhotoMap-search"
            onsubmit={(e) => {
              e.preventDefault();
              this.fetchPoints(true);
            }}
          >
            <i className="icon fas fa-search" aria-hidden="true"></i>
            <input
              type="text"
              aria-label="Haritada ara"
              placeholder={this.attrs.username ? 'Yer ya da araç ara' : 'Şehir, yer, araç ya da fotoğrafçı ara'}
              value={this.searchQuery}
              oninput={(e) => {
                this.searchQuery = e.target.value;
                clearTimeout(this.fetchTimer);
                this.fetchTimer = setTimeout(() => this.fetchPoints(true), 350);
              }}
            />
            {this.searchQuery
              ? tool('fas fa-times', 'Aramayı temizle', () => {
                  this.searchQuery = '';
                  this.fetchPoints(true);
                })
              : null}
          </form>

          {vehicles.length > 2 ? (
            <div className="PhotoMap-segments" role="group" aria-label="Araç türü">
              {vehicles.map((c) => (
                <button
                  type="button"
                  className={this.vehicleFilter === c.key ? 'is-active' : ''}
                  aria-pressed={this.vehicleFilter === c.key ? 'true' : 'false'}
                  onclick={() => {
                    this.vehicleFilter = c.key;
                    this.applyClientFilters();
                  }}
                >
                  {c.label}
                  {c.key ? <small>{number(this.vehicleCounts[c.key])}</small> : null}
                </button>
              ))}
            </div>
          ) : null}

          <div className="PhotoMap-tools">
            <div className="PhotoMap-menu">
              {tool('fas fa-sliders-h', 'Filtreler', menu('filter'), filtered, { 'aria-expanded': this.menu === 'filter' ? 'true' : 'false' })}
              {this.menu === 'filter' ? (
                <ul role="menu">
                  {DATES.map(([days, label]) =>
                    choice(label, this.daysFilter === days, () => {
                      this.daysFilter = days;
                      this.applyClientFilters();
                    })
                  )}
                  <li role="separator"></li>
                  {choice(
                    'Yalnız konumu kesin olanlar',
                    this.verifiedOnly,
                    () => {
                      this.verifiedOnly = !this.verifiedOnly;
                      this.applyClientFilters();
                    },
                    'checkbox'
                  )}
                </ul>
              ) : null}
            </div>
            <div className="PhotoMap-menu">
              {tool('fas fa-layer-group', 'Harita görünümü', menu('layer'), this.isSatellite || this.isHeatmap || this.is3D, {
                'aria-expanded': this.menu === 'layer' ? 'true' : 'false',
              })}
              {this.menu === 'layer' ? (
                <ul role="menu">
                  {choice('Harita', !this.isSatellite && !this.isHeatmap, layer(false, false))}
                  {choice('Uydu', this.isSatellite && !this.isHeatmap, layer(true, false))}
                  {choice('Yoğunluk', this.isHeatmap, layer(false, true))}
                  <li role="separator"></li>
                  {choice('Eğik bakış (3B)', this.is3D, () => this.toggle3D(), 'checkbox')}
                </ul>
              ) : null}
            </div>
            {tool(this.locating ? 'fas fa-spinner fa-spin' : 'fas fa-location-arrow', 'Yakınımdaki fotoğraflar', () => this.locateMe(), this.locating)}
            {tool(this.isFullscreen ? 'fas fa-compress' : 'fas fa-expand', this.isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran', () => this.toggleFullscreen())}
          </div>
        </div>

        {this.movingPin ? <div className="PhotoMap-move">{this.movePinBar()}</div> : null}

        <div className="PhotoMap-bottom">
          {this.loading ? (
            <span className="PhotoMap-count">Yükleniyor…</span>
          ) : this.visibleFeatures.length ? (
            <button type="button" className="PhotoMap-count" aria-expanded={this.showStrip ? 'true' : 'false'} onclick={() => (this.showStrip = !this.showStrip)}>
              {this.showStrip ? 'Fotoğrafları gizle' : 'Bu alandaki ' + number(this.visibleFeatures.length) + ' noktayı göster'}
            </button>
          ) : (
            <span className="PhotoMap-count">{this.total ? 'Bu alanda fotoğraf yok' : 'Konumu bilinen fotoğraf bulunamadı'}</span>
          )}
          {this.showStrip && this.visibleFeatures.length ? (
            <div className="PhotoMap-strip">
              {this.visibleFeatures.slice(0, 25).map((f) => {
                const p = f.properties || {};
                return (
                  <button type="button" key={p.id} title={p.title || p.location_name || ''} onclick={() => this.focusFeature(f)}>
                    <img src={p.thumb || p.url} alt="" loading="lazy" />
                    <strong>{p.title || p.location_name || p.display_name}</strong>
                    <small>{p.location_name || p.display_name}</small>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {this.error ? <div className="PhotoMap-error"><div style={{ textAlign: 'center' }}><p>{this.error}</p>{this.retry ? <button type="button" className="Button Button--primary" style={{ padding: '9px 16px', color: '#fff', background: 'var(--primary-color)', borderRadius: 0 }} onclick={this.retry}>Yeniden dene</button> : null}</div></div> : null}
      </div>
    </div>
  );
}

/** Noktaya tıklayınca açılan kart */
export function modernPopupHtml(p, esc) {
  const base = app.forum.attribute('baseUrl');
  const post = p.post_url || p.url || p.thumb;
  const admin = app.session.user && app.session.user.isAdmin && app.session.user.isAdmin();
  const count = Number(p.photo_count);
  return `
    <a class="PhotoMapCard-photo" href="${esc(post)}">
      <img src="${esc(p.thumb || p.url)}" alt="" loading="lazy" />
      ${count > 1 ? `<span><i class="icon fas fa-clone"></i> ${count}</span>` : ''}
    </a>
    <div class="PhotoMapCard-text">
      ${p.title ? `<a href="${esc(post)}"><strong>${esc(p.title)}</strong></a>` : ''}
      <p>${esc(p.location_name || '')}${p.location_name && p.username ? '<br>' : ''}${
        p.username ? `Fotoğraf: <a href="${esc(base + '/u/' + encodeURIComponent(p.username))}">${esc(p.display_name || p.username)}</a>` : ''
      }</p>
      <div>
        <a href="${esc(post)}">Konuya git</a>
        <a href="https://www.mapillary.com/app/?lat=${encodeURIComponent(p.lat)}&lng=${encodeURIComponent(p.lon)}&z=17" target="_blank" rel="noopener">Sokak görünümü</a>
        ${admin ? '<button type="button" class="framio-move-pin-btn">Konumu değiştir</button>' : ''}
      </div>
    </div>`;
}
