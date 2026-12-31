import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import { loadMapLibre, OPENFREEMAP_STYLE, setMapPitchMode, setSatelliteLayer } from '../utils/loadMapLibre';
import { CLUSTER, PIN, collapseAttribution, isModernMap, modernMapOptions, modernMapView, modernPopupHtml, turkishLabels } from '../utils/modernMap';

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

const VEHICLE_CHIPS = [
  { key: '', label: 'Tümü', icon: 'fas fa-globe' },
  { key: 'bus', label: 'Otobüs', icon: 'fas fa-bus' },
  { key: 'truck', label: 'Kamyon/TIR', icon: 'fas fa-truck' },
  { key: 'train', label: 'Tren', icon: 'fas fa-train' },
  { key: 'plane', label: 'Uçak', icon: 'fas fa-plane' },
  { key: 'ship', label: 'Vapur', icon: 'fas fa-ship' },
];

const DATE_CHIPS = [
  { days: 0, label: 'Tümü' },
  { days: 7, label: 'Son 7 Gün' },
  { days: 30, label: 'Bu Ay' },
];

/**
 * 2D / 3D / Uydu / Isı Haritası Fotoğraf Haritası bileşeni (MapLibre GL JS + OpenFreeMap Liberty).
 * - Hızlı araç türü ve tarih filtre çipleri
 * - GPS "Yakınımdaki Çekimler" butonu
 * - Yoğunluk (Heatmap) modu
 * - Şehir & fotoğraf istatistik şeridi
 * - Tam ekran modu + alt kaydırılabilir fotoğraf şeridi
 */
export default class PhotoMapView extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.map = null;
    this.popup = null;
    this.containerEl = null;
    this.is3D = Boolean(this.attrs.default3D);
    this.isSatellite = false;
    this.isHeatmap = false;
    this.isFullscreen = false;
    this.showStrip = false;
    this.locating = false;
    this.loading = true;
    this.error = null;
    this.total = 0;
    this.stats = null;
    this.allFeatures = [];
    this.features = [];
    this.visibleFeatures = [];
    this.vehicleCounts = {};
    this.searchQuery = '';
    this.vehicleFilter = '';
    this.daysFilter = 0;
    this.verifiedOnly = false;
    this.movingPin = null;
    this.moveMarker = null;
    this.moveQuery = '';
    this.searchingMove = false;
    this.savingMove = false;
    this.fetchTimer = null;
    this.stripTimer = null;
    this.hasFittedInitial = false;
    this.modern = isModernMap();
    this.menu = null; // yeni tasarım: açık menü ('filter' | 'layer')
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    if (!this.modern) return;
    // Menü dışarı tıklayınca ya da Esc ile kapanır; Esc tam ekrandan da çıkarır
    this.onOutside = (e) => {
      const esc = e.type === 'keydown' && e.key === 'Escape';
      if (this.menu && (esc || (e.type === 'click' && !e.target.closest('.PhotoMap-menu')))) this.menu = null;
      else if (esc && this.isFullscreen) return this.toggleFullscreen();
      else return;
      m.redraw();
    };
    document.addEventListener('click', this.onOutside);
    document.addEventListener('keydown', this.onOutside);
  }

  view() {
    if (this.modern) return modernMapView.call(this, VEHICLE_CHIPS);

    const height = this.isFullscreen ? '100vh' : (this.attrs.height || '540px');
    const placeholder = this.attrs.username
      ? 'Konum veya başlık ara…'
      : 'Şehir, konum, fotoğrafçı veya araç ara…';

    const chipStyle = (active, activeColor = '#1456D6') => ({
      border: active ? `1px solid ${activeColor}` : '1px solid rgba(15,22,35,0.10)',
      background: active ? activeColor : 'rgba(255,255,255,0.88)',
      backdropFilter: 'blur(10px)',
      WebkitBackdropFilter: 'blur(10px)',
      color: active ? '#fff' : '#1f2937',
      borderRadius: '999px',
      padding: '5px 11px',
      fontSize: '11.5px',
      fontWeight: 600,
      cursor: 'pointer',
      whiteSpace: 'nowrap',
      boxShadow: active ? `0 4px 12px ${activeColor}44` : '0 2px 8px rgba(15,22,35,0.08)',
      transition: 'all 0.16s ease',
    });

    const btnStyle = (active, activeColor = '#1456D6') => ({
      background: active ? activeColor : 'rgba(255,255,255,0.88)',
      backdropFilter: 'blur(10px)',
      WebkitBackdropFilter: 'blur(10px)',
      color: active ? '#fff' : '#0F1623',
      border: active ? `1px solid ${activeColor}` : '1px solid rgba(15,22,35,0.10)',
      borderRadius: '10px',
      padding: '6px 11px',
      fontSize: '12px',
      fontWeight: 700,
      cursor: 'pointer',
      boxShadow: active ? `0 4px 14px ${activeColor}44` : '0 4px 14px rgba(15,22,35,0.10)',
      whiteSpace: 'nowrap',
      transition: 'all 0.16s ease',
    });

    const activeVehicleChips = VEHICLE_CHIPS.filter(
      (c) => c.key === '' || (this.vehicleCounts[c.key] || 0) > 0
    );

    return (
      <div className="FramioPhotoMap-wrapper">
        {/* İstatistik Şeridi (Profil ve Keşfet) */}
        {this.stats && (this.stats.total_photos > 0 || this.stats.cities_count > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', marginBottom: '8px', fontSize: '12.5px', color: 'var(--muted-color, #556070)' }}>
            <span>
              <i className="fas fa-city" style={{ color: '#1456D6', marginRight: '5px' }} />
              <strong>{this.stats.cities_count}</strong> farklı bölge
            </span>
            <span>·</span>
            <span>
              <i className="fas fa-images" style={{ color: '#059669', marginRight: '5px' }} />
              <strong>{this.stats.total_photos}</strong> fotoğraf
            </span>
            {this.stats.top_city && (
              <span>
                · <i className="fas fa-trophy" style={{ color: '#D97706', marginRight: '4px' }} />
                En çok: <strong>{this.stats.top_city.name}</strong> ({this.stats.top_city.count})
              </span>
            )}
          </div>
        )}

        <div
          className="FramioPhotoMap"
          oncreate={(v) => { this.containerEl = v.dom; }}
          style={{
            position: this.isFullscreen ? 'fixed' : 'relative',
            inset: this.isFullscreen ? 0 : 'auto',
            zIndex: this.isFullscreen ? 9999 : 'auto',
            width: '100%',
            height,
            borderRadius: this.isFullscreen ? 0 : '14px',
            overflow: 'hidden',
            border: this.isFullscreen ? 'none' : '1px solid var(--control-bg, #e2e7f0)',
            background: 'var(--body-bg, #f4f6fa)',
          }}
        >
          <div
            className="FramioPhotoMap-canvas"
            style={{ width: '100%', height: '100%' }}
            oncreate={(v) => this.initMap(v.dom)}
          />

          {/* Üst Araç Çubuğu: Arama + Sayaç + Mod Butonları */}
          <div className="FramioPhotoMap-topbar" style={{ position: 'absolute', top: '10px', left: '10px', right: '10px', display: 'flex', flexDirection: 'column', gap: '7px', pointerEvents: 'none', zIndex: 5 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px', alignItems: 'center' }}>
              <form
                onsubmit={(e) => {
                  e.preventDefault();
                  this.fetchPoints(true);
                }}
                style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', background: 'rgba(255,255,255,0.95)', border: '1px solid rgba(15,22,35,0.12)', borderRadius: '10px', padding: '4px 10px', boxShadow: '0 4px 14px rgba(15,22,35,0.12)', maxWidth: '270px', width: '100%' }}
              >
                <i className="fas fa-search" style={{ color: '#677386', marginRight: '8px', fontSize: '13px' }} />
                <input
                  type="text"
                  value={this.searchQuery}
                  placeholder={placeholder}
                  oninput={(e) => {
                    this.searchQuery = e.target.value;
                    clearTimeout(this.fetchTimer);
                    this.fetchTimer = setTimeout(() => this.fetchPoints(true), 350);
                  }}
                  style={{ border: 'none', outline: 'none', background: 'transparent', fontSize: '13px', color: '#0F1623', width: '100%' }}
                />
                {this.searchQuery && (
                  <button
                    type="button"
                    onclick={() => {
                      this.searchQuery = '';
                      this.fetchPoints(true);
                    }}
                    style={{ border: 'none', background: 'transparent', color: '#677386', cursor: 'pointer', padding: '0 2px' }}
                  >
                    <i className="fas fa-times" />
                  </button>
                )}
              </form>

              <div style={{ pointerEvents: 'auto', background: 'rgba(255,255,255,0.95)', color: '#0F1623', border: '1px solid rgba(15,22,35,0.12)', borderRadius: '10px', padding: '6px 10px', fontSize: '12px', fontWeight: 600, boxShadow: '0 4px 14px rgba(15,22,35,0.12)' }}>
                <i className="fas fa-camera" style={{ color: '#1456D6', marginRight: '5px' }} />
                {this.loading ? 'Yükleniyor…' : `${this.total} nokta`}
              </div>

              <div style={{ pointerEvents: 'auto', marginLeft: 'auto', display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onclick={() => this.locateMe()}
                  style={btnStyle(this.locating, '#0284C7')}
                  title="Yakınımdaki çekimlere git"
                >
                  <i className={this.locating ? 'fas fa-spinner fa-spin' : 'fas fa-crosshairs'} />
                </button>
                <button
                  type="button"
                  onclick={() => this.toggleHeatmap()}
                  style={btnStyle(this.isHeatmap, '#E11D48')}
                  title="Yoğunluk (Isı Haritası)"
                >
                  <i className="fas fa-fire" style={{ marginRight: '4px' }} />
                  Isı
                </button>
                <button
                  type="button"
                  onclick={() => this.toggleSatellite()}
                  style={btnStyle(this.isSatellite, '#059669')}
                  title="Uydu / Harita görünümü"
                >
                  <i className="fas fa-satellite" style={{ marginRight: '4px' }} />
                  Uydu
                </button>
                <button
                  type="button"
                  onclick={() => this.toggle3D()}
                  style={btnStyle(this.is3D, '#1456D6')}
                  title="2D / 3D görünüm geçişi"
                >
                  <i className="fas fa-cube" style={{ marginRight: '4px' }} />
                  {this.is3D ? '3D' : '2D'}
                </button>
                <button
                  type="button"
                  onclick={() => this.toggleFullscreen()}
                  style={btnStyle(this.isFullscreen, '#111827')}
                  title={this.isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
                >
                  <i className={this.isFullscreen ? 'fas fa-compress' : 'fas fa-expand'} />
                </button>
              </div>
            </div>

            {/* Hızlı Araç Türü ve Tarih Filtre Çipleri (Dinamik — sadece sitede mevcut türler gösterilir) */}
            <div style={{ pointerEvents: 'auto', display: 'flex', gap: '5px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none', alignItems: 'center' }}>
              {activeVehicleChips.length > 2 && activeVehicleChips.map((c) => (
                <button
                  type="button"
                  onclick={() => {
                    this.vehicleFilter = c.key;
                    this.applyClientFilters();
                  }}
                  style={chipStyle(this.vehicleFilter === c.key, '#1456D6')}
                >
                  <i className={c.icon} style={{ marginRight: '4px' }} />
                  {c.label}
                  {c.key !== '' && this.vehicleCounts[c.key] ? ` (${this.vehicleCounts[c.key]})` : ''}
                </button>
              ))}
              {activeVehicleChips.length > 2 && (
                <span style={{ width: '1px', height: '18px', background: 'rgba(15,22,35,0.18)', margin: '0 2px', flexShrink: 0 }} />
              )}
              {DATE_CHIPS.map((d) => (
                <button
                  type="button"
                  onclick={() => {
                    this.daysFilter = d.days;
                    this.applyClientFilters();
                  }}
                  style={chipStyle(this.daysFilter === d.days, '#059669')}
                >
                  {d.label}
                </button>
              ))}
              <span style={{ width: '1px', height: '18px', background: 'rgba(15,22,35,0.18)', margin: '0 2px', flexShrink: 0 }} />
              <button
                type="button"
                onclick={() => {
                  this.verifiedOnly = !this.verifiedOnly;
                  this.applyClientFilters();
                }}
                style={chipStyle(this.verifiedOnly, '#7C3AED')}
                title="Yalnızca manuel, EXIF GPS veya AI ile nokta atışı doğrulanmış pinleri göster"
              >
                <i className="fas fa-check-circle" style={{ marginRight: '4px' }} />
                Doğrulanmış
              </button>
            </div>
            {/* Admin Konum Değiştir Çubuğu (Elle konum ara + haritada sürükle-bırak) */}
            {this.movingPin && this.movePinBar()}
          </div>

          {/* Alt Kaydırılabilir Fotoğraf Şeridi (Varsayılan kapalı, tek tıkla açılan şık cam şerit) */}
          {this.visibleFeatures.length > 0 && (
            <div style={{ position: 'absolute', left: '12px', right: '54px', bottom: '12px', zIndex: 5, pointerEvents: 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: this.showStrip ? '6px' : '0' }}>
                <button
                  type="button"
                  onclick={() => { this.showStrip = !this.showStrip; m.redraw(); }}
                  style={{
                    pointerEvents: 'auto',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    border: '1px solid rgba(15,22,35,0.10)',
                    background: 'rgba(255,255,255,0.92)',
                    backdropFilter: 'blur(12px)',
                    WebkitBackdropFilter: 'blur(12px)',
                    color: '#0F1623',
                    borderRadius: '999px',
                    padding: '6px 13px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 4px 16px rgba(15,22,35,0.14)',
                    transition: 'all 0.16s ease',
                  }}
                >
                  <i className={this.showStrip ? 'fas fa-times' : 'fas fa-images'} style={{ color: '#1456D6', fontSize: '12px' }} />
                  {this.showStrip ? 'Şeridi Kapat' : `Bölgedeki Fotoğraflar (${this.visibleFeatures.length})`}
                </button>
              </div>
              {this.showStrip && (
                <div style={{
                  pointerEvents: 'auto',
                  display: 'flex',
                  gap: '10px',
                  overflowX: 'auto',
                  padding: '8px',
                  background: 'rgba(255,255,255,0.90)',
                  backdropFilter: 'blur(16px)',
                  WebkitBackdropFilter: 'blur(16px)',
                  border: '1px solid rgba(15,22,35,0.10)',
                  borderRadius: '14px',
                  boxShadow: '0 10px 30px rgba(15,22,35,0.18)',
                  scrollbarWidth: 'thin',
                }}>
                  {this.visibleFeatures.slice(0, 25).map((f) => {
                    const p = f.properties || {};
                    return (
                      <div
                        key={p.id}
                        onclick={() => this.focusFeature(f)}
                        style={{
                          flex: '0 0 auto',
                          width: '132px',
                          cursor: 'pointer',
                          borderRadius: '10px',
                          overflow: 'hidden',
                          background: '#fff',
                          border: '1px solid rgba(15,22,35,0.08)',
                          boxShadow: '0 2px 8px rgba(15,22,35,0.08)',
                        }}
                        title={p.title || p.location_name || ''}
                      >
                        <div style={{ position: 'relative' }}>
                          <img src={p.thumb || p.url} style={{ width: '100%', height: '74px', objectFit: 'cover', display: 'block' }} loading="lazy" />
                          {Number(p.photo_count) > 1 && (
                            <span style={{ position: 'absolute', top: '4px', right: '4px', background: 'rgba(15,22,35,0.75)', color: '#fff', fontSize: '10px', fontWeight: 700, padding: '1px 5px', borderRadius: '5px' }}>
                              +{Number(p.photo_count) - 1}
                            </span>
                          )}
                        </div>
                        <div style={{ padding: '5px 7px' }}>
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#0F1623', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {p.location_name || p.title || p.display_name}
                          </div>
                          {p.display_name && (
                            <div style={{ fontSize: '10px', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: '1px' }}>
                              {p.display_name}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {this.error && (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(15,22,35,0.7)', color: '#fff', padding: '20px', textAlign: 'center', zIndex: 10 }}>
              <div>
                <p style={{ margin: '0 0 12px' }}>{this.error}</p>
                {this.retry ? <button type="button" className="Button Button--primary" onclick={this.retry}>Yeniden dene</button> : null}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  movePinBar() {
    return (
      <div style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', background: 'rgba(15,22,35,0.94)', backdropFilter: 'blur(12px)', color: '#fff', borderRadius: '12px', padding: '8px 12px', fontSize: '12px', boxShadow: '0 8px 24px rgba(0,0,0,0.32)', border: '1px solid rgba(255,255,255,0.12)' }}>
        <span style={{ whiteSpace: 'nowrap' }}>
          <i className="fas fa-map-pin" style={{ color: '#F43F5E', marginRight: '6px' }} />
          <strong>#{this.movingPin.id}</strong>
        </span>
        <form
          onsubmit={(e) => {
            e.preventDefault();
            this.searchMoveLocation();
          }}
          style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: '1 1 210px', maxWidth: '300px' }}
        >
          <input
            type="text"
            value={this.moveQuery}
            placeholder="Konum yaz (örn: AŞTİ, Bursa Otogar…)"
            oninput={(e) => { this.moveQuery = e.target.value; }}
            style={{ flex: 1, minWidth: 0, background: 'rgba(255,255,255,0.12)', color: '#fff', border: '1px solid rgba(255,255,255,0.22)', borderRadius: '7px', padding: '4px 8px', fontSize: '12px', outline: 'none' }}
          />
          <button
            type="submit"
            disabled={this.searchingMove}
            style={{ background: '#2563EB', color: '#fff', border: 'none', borderRadius: '7px', padding: '4px 9px', fontWeight: 700, cursor: 'pointer', fontSize: '11.5px', whiteSpace: 'nowrap' }}
          >
            {this.searchingMove ? '…' : 'Bul'}
          </button>
        </form>
        <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.72)' }}>
          veya kırmızı pini sürükleyin
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: '5px' }}>
          <button
            type="button"
            disabled={this.savingMove}
            onclick={() => this.saveMovePin()}
            style={{ background: '#10B981', color: '#fff', border: 'none', borderRadius: '7px', padding: '4px 11px', fontWeight: 700, cursor: 'pointer', fontSize: '12px' }}
          >
            {this.savingMove ? 'Kaydediliyor…' : 'Kaydet'}
          </button>
          <button
            type="button"
            disabled={this.savingMove}
            onclick={() => this.cancelMovePin()}
            style={{ background: 'rgba(255,255,255,0.16)', color: '#fff', border: 'none', borderRadius: '7px', padding: '4px 9px', fontWeight: 600, cursor: 'pointer', fontSize: '12px' }}
          >
            İptal
          </button>
        </div>
      </div>
    );
  }

  toggle3D() {
    this.is3D = !this.is3D;
    setMapPitchMode(this.map, this.is3D);
    m.redraw();
  }

  toggleSatellite() {
    this.isSatellite = !this.isSatellite;
    setSatelliteLayer(this.map, this.isSatellite, 'framio-heatmap');
    m.redraw();
  }

  toggleHeatmap() {
    this.isHeatmap = !this.isHeatmap;
    if (this.map) {
      try {
        if (this.map.getLayer('framio-heatmap')) {
          this.map.setLayoutProperty('framio-heatmap', 'visibility', this.isHeatmap ? 'visible' : 'none');
        }
        ['framio-clusters', 'framio-cluster-count', 'framio-unclustered-point'].forEach((id) => {
          if (this.map.getLayer(id)) {
            this.map.setLayoutProperty(id, 'visibility', this.isHeatmap ? 'none' : 'visible');
          }
        });
      } catch (e) {}
    }
    m.redraw();
  }

  toggleFullscreen() {
    this.isFullscreen = !this.isFullscreen;
    if (this.modern && this.map && this.map.cooperativeGestures) this.map.cooperativeGestures[this.isFullscreen ? 'disable' : 'enable']();
    m.redraw();
    setTimeout(() => {
      if (this.map) this.map.resize();
    }, 120);
  }

  locateMe() {
    if (!navigator.geolocation) {
      app.alerts.show({ type: 'error' }, 'Tarayıcınız konum servisini desteklemiyor.');
      return;
    }
    this.locating = true;
    m.redraw();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.locating = false;
        if (this.map) {
          this.map.flyTo({
            center: [pos.coords.longitude, pos.coords.latitude],
            zoom: 12.5,
            duration: 700,
          });
        }
        m.redraw();
      },
      () => {
        this.locating = false;
        app.alerts.show({ type: 'error' }, 'Konum alınamadı. Lütfen konum iznini kontrol edin.');
        m.redraw();
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  }

  focusFeature(feature) {
    if (!this.map || !feature || !feature.geometry) return;
    const coords = feature.geometry.coordinates;
    if (this.modern) {
      // Kart noktanın üstünde açılır: şerit kapanır, nokta alta yakın durur
      this.showStrip = false;
      this.map.flyTo({ center: coords, zoom: Math.max(this.map.getZoom(), 14), offset: [0, 140], duration: 600 });
      this.openFeaturePopup(feature);
      return;
    }
    this.map.flyTo({ center: coords, zoom: Math.max(this.map.getZoom(), 14), duration: 600 });
    this.openFeaturePopup(feature);
  }

  openFeaturePopup(feature) {
    const coords = feature.geometry.coordinates.slice();
    const p = feature.properties || {};

    if (this.popup) this.popup.remove();

    const profileUrl = p.username
      ? `${app.forum.attribute('baseUrl')}/u/${encodeURIComponent(p.username)}`
      : '#';

    const avatarHtml = p.avatar
      ? `<img src="${esc(p.avatar)}" style="width:22px;height:22px;border-radius:50%;object-fit:cover;margin-right:6px;" />`
      : '';

    const targetUrl = p.post_url || p.url || p.thumb;
    const countBadge = Number(p.photo_count) > 1
      ? `<span style="position:absolute;top:6px;right:6px;background:rgba(15,22,35,0.82);color:#fff;font-size:11px;font-weight:700;padding:2px 7px;border-radius:6px;"><i class="fas fa-images"></i> ${Number(p.photo_count)}</span>`
      : '';
    const html = this.modern ? modernPopupHtml(p, esc) : `
      <div style="width:248px;font-family:inherit;color:#0F1623;">
        <a href="${esc(targetUrl)}" style="position:relative;display:block;border-radius:8px;overflow:hidden;margin-bottom:8px;background:#111;">
          <img src="${esc(p.thumb || p.url)}" style="width:100%;height:135px;object-fit:cover;display:block;" loading="lazy" />
          ${countBadge}
        </a>
        ${p.location_name ? `<div style="font-size:12px;font-weight:700;color:#1456D6;margin-bottom:4px;"><i class="fas fa-map-marker-alt"></i> ${esc(p.location_name)}</div>` : ''}
        ${p.title ? `<div style="font-size:12.5px;font-weight:600;margin-bottom:6px;line-height:1.3;">${esc(p.title)}</div>` : ''}
        <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;color:#556070;border-top:1px solid #eef1f6;padding-top:6px;">
          <a href="${profileUrl}" style="display:flex;align-items:center;text-decoration:none;color:#0F1623;font-weight:600;">
            ${avatarHtml}<span>${esc(p.display_name || p.username || 'Üye')}</span>
          </a>
          <a href="${esc(targetUrl)}" style="color:#1456D6;font-weight:600;text-decoration:none;white-space:nowrap;">Gönderiye Git &rarr;</a>
        </div>
        <div style="margin-top:7px;padding-top:6px;border-top:1px dashed #eef1f6;display:flex;justify-content:space-between;align-items:center;gap:6px;">
          ${(app.session && app.session.user && app.session.user.isAdmin && app.session.user.isAdmin())
            ? `<button type="button" class="framio-move-pin-btn" style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;background:#FFF1F2;color:#E11D48;border:1px solid #FECDD3;border-radius:7px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;"><i class="fas fa-map-pin"></i> Konumu Değiştir</button>`
            : '<span></span>'}
          <a href="https://www.mapillary.com/app/?lat=${encodeURIComponent(p.lat)}&lng=${encodeURIComponent(p.lon)}&z=17" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap;background:#ECFDF5;color:#059669;border:1px solid #A7F3D0;border-radius:7px;padding:4px 8px;font-size:11px;font-weight:700;text-decoration:none;">
            <i class="fas fa-street-view"></i> Sokak Görünümü
          </a>
        </div>
      </div>
    `;

    this.popup = new window.maplibregl.Popup({ offset: 14, maxWidth: '300px', ...(this.modern ? { anchor: 'bottom', className: 'PhotoMapCard', focusAfterOpen: false } : {}) })
      .setLngLat(coords)
      .setHTML(html)
      .addTo(this.map);

    const popupEl = this.popup.getElement && this.popup.getElement();
    const moveBtn = popupEl && popupEl.querySelector('.framio-move-pin-btn');
    if (moveBtn) {
      moveBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        this.startMovePin(p, coords);
      });
    }
  }

  startMovePin(p, coords) {
    if (!this.map || !window.maplibregl) return;
    if (this.popup) this.popup.remove();
    if (this.moveMarker) this.moveMarker.remove();

    const startLon = Number(p.raw_lon || coords[0]);
    const startLat = Number(p.raw_lat || coords[1]);
    this.movingPin = { id: Number(p.id), lat: startLat, lon: startLon, location_name: p.location_name || '' };
    this.moveQuery = p.location_name || '';
    this.searchingMove = false;
    this.moveMarker = new window.maplibregl.Marker({ draggable: true, color: '#E11D48' })
      .setLngLat([startLon, startLat])
      .addTo(this.map);

    this.moveMarker.on('dragend', () => {
      const pos = this.moveMarker.getLngLat();
      if (this.movingPin) {
        this.movingPin.lat = pos.lat;
        this.movingPin.lon = pos.lng;
        m.redraw();
      }
    });
    m.redraw();
  }

  searchMoveLocation() {
    const q = (this.moveQuery || '').trim();
    if (!q || !this.movingPin || !this.map) return;
    this.searchingMove = true;
    m.redraw();

    app.request({
      method: 'GET',
      url: app.forum.attribute('apiUrl') + '/framio-media/map',
      params: { geocode: 1, q },
    }).then((res) => {
      if (res && res.found && res.lat && res.lon) {
        const lat = Number(res.lat);
        const lon = Number(res.lon);
        this.movingPin.lat = lat;
        this.movingPin.lon = lon;
        this.movingPin.location_name = q;
        if (this.moveMarker) {
          this.moveMarker.setLngLat([lon, lat]);
        }
        this.map.flyTo({ center: [lon, lat], zoom: 15, duration: 700 });
      } else {
        app.alerts.show({ type: 'error' }, `"${q}" için konum bulunamadı.`);
      }
    }).catch(() => {
      app.alerts.show({ type: 'error' }, 'Konum araması sırasında hata oluştu.');
    }).finally(() => {
      this.searchingMove = false;
      m.redraw();
    });
  }

  cancelMovePin() {
    if (this.moveMarker) {
      this.moveMarker.remove();
      this.moveMarker = null;
    }
    this.movingPin = null;
    this.moveQuery = '';
    this.searchingMove = false;
    this.savingMove = false;
    m.redraw();
  }

  saveMovePin() {
    if (!this.movingPin || this.savingMove) return;
    this.savingMove = true;
    m.redraw();

    const typedName = (this.moveQuery || '').trim();
    app.request({
      method: 'POST',
      url: app.forum.attribute('apiUrl') + '/framio-media/admin-map-backfill',
      body: {
        mode: 'move_pin',
        id: this.movingPin.id,
        lat: this.movingPin.lat,
        lon: this.movingPin.lon,
        location_name: typedName || this.movingPin.location_name || '',
      },
    }).then((res) => {
      app.alerts.show({ type: 'success' }, (res && res.message) || 'Pin konumu güncellendi.');
      this.cancelMovePin();
      this.fetchPoints(true, true);
    }).catch(() => {
      this.savingMove = false;
      app.alerts.show({ type: 'error' }, 'Pin kaydedilirken hata oluştu.');
      m.redraw();
    });
  }

  initMap(container) {
    if (!container) return;
    loadMapLibre()
      .then((maplibregl) => {
        if (!container.isConnected) return;
        try {
          this.map = new maplibregl.Map({
            container,
            style: OPENFREEMAP_STYLE,
            center: [35.2433, 38.9637],
            zoom: 5.4,
            pitch: this.is3D ? 55 : 0,
            bearing: this.is3D ? -17 : 0,
            maxPitch: 80,
            attributionControl: false,
            ...(this.modern ? modernMapOptions() : {}),
          });
        } catch (e) {
          this.error = 'Harita için tarayıcıda WebGL desteği gerekli.';
          this.loading = false;
          m.redraw();
          return;
        }

        this.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
        this.map.addControl(
          new maplibregl.AttributionControl({
            compact: true,
            customAttribution:
              '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
          })
        );

        this.map.on('load', () => {
          if (this.modern) {
            turkishLabels(this.map);
            collapseAttribution(this.map);
          }
          this.setupLayers();
          this.fetchPoints(true);
        });

        this.map.on('moveend', () => {
          clearTimeout(this.stripTimer);
          this.stripTimer = setTimeout(() => this.updateVisibleStrip(), 120);
        });
      })
      .catch(() => {
        this.error = 'Harita yüklenemedi. İnternet bağlantınızı kontrol edin.';
        this.loading = false;
        this.isFullscreen = false;
        this.retry = () => {
          this.error = null;
          this.retry = null;
          this.loading = true;
          this.initMap(container);
        };
        m.redraw();
      });
  }

  registerVehicleIcons() {
    if (!this.map) return;
    const makeIcon = (color, drawGlyph) => {
      const bg = this.modern ? PIN : color;
      const s = 64;
      const c = document.createElement('canvas');
      c.width = c.height = s;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(32, 32, 28, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = bg;
      g.beginPath();
      g.arc(32, 32, 23, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2.6;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      drawGlyph(g);
      return g.getImageData(0, 0, s, s);
    };

    const icons = {
      'icon-bus': makeIcon('#1456D6', (g) => {
        g.beginPath();
        g.roundRect(19, 18, 26, 24, 5);
        g.stroke();
        g.fillRect(22, 22, 20, 9);
        g.beginPath();
        g.arc(24, 37, 2.2, 0, Math.PI * 2);
        g.arc(40, 37, 2.2, 0, Math.PI * 2);
        g.fill();
        g.fillRect(22, 42, 4, 4);
        g.fillRect(38, 42, 4, 4);
      }),
      'icon-truck': makeIcon('#D97706', (g) => {
        g.fillRect(15, 22, 20, 15);
        g.beginPath();
        g.moveTo(35, 26);
        g.lineTo(44, 26);
        g.lineTo(48, 31);
        g.lineTo(48, 37);
        g.lineTo(35, 37);
        g.closePath();
        g.fill();
        g.fillStyle = this.modern ? PIN : '#D97706';
        g.fillRect(38, 28, 6, 4);
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(22, 40, 4, 0, Math.PI * 2);
        g.arc(41, 40, 4, 0, Math.PI * 2);
        g.fill();
      }),
      'icon-train': makeIcon('#059669', (g) => {
        g.beginPath();
        g.roundRect(21, 17, 22, 24, 6);
        g.stroke();
        g.fillRect(24, 21, 16, 8);
        g.beginPath();
        g.moveTo(22, 46);
        g.lineTo(27, 41);
        g.moveTo(42, 46);
        g.lineTo(37, 41);
        g.stroke();
      }),
      'icon-plane': makeIcon('#0284C7', (g) => {
        g.beginPath();
        g.moveTo(32, 16);
        g.lineTo(36, 28);
        g.lineTo(48, 34);
        g.lineTo(48, 38);
        g.lineTo(36, 35);
        g.lineTo(35, 43);
        g.lineTo(40, 46);
        g.lineTo(40, 48);
        g.lineTo(32, 46);
        g.lineTo(24, 48);
        g.lineTo(24, 46);
        g.lineTo(29, 43);
        g.lineTo(28, 35);
        g.lineTo(16, 38);
        g.lineTo(16, 34);
        g.lineTo(28, 28);
        g.closePath();
        g.fill();
      }),
      'icon-ship': makeIcon('#0D9488', (g) => {
        g.fillRect(24, 20, 16, 8);
        g.beginPath();
        g.moveTo(16, 30);
        g.lineTo(48, 30);
        g.lineTo(43, 41);
        g.lineTo(21, 41);
        g.closePath();
        g.fill();
      }),
      'icon-camera': makeIcon('#E11D48', (g) => {
        g.beginPath();
        g.roundRect(17, 23, 30, 20, 4);
        g.fill();
        g.fillRect(25, 19, 14, 5);
        g.fillStyle = this.modern ? PIN : '#E11D48';
        g.beginPath();
        g.arc(32, 33, 6, 0, Math.PI * 2);
        g.fill();
      }),
    };

    Object.keys(icons).forEach((name) => {
      if (!this.map.hasImage(name)) {
        this.map.addImage(name, icons[name], { pixelRatio: 2 });
      }
    });
  }

  setupLayers() {
    if (!this.map) return;

    this.registerVehicleIcons();

    this.map.addSource('framio-photos', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
      cluster: true,
      clusterMaxZoom: 14,
      clusterRadius: 48,
    });

    this.map.addSource('framio-photos-raw', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });

    // Isı Haritası (Heatmap) katmanı
    this.map.addLayer({
      id: 'framio-heatmap',
      type: 'heatmap',
      source: 'framio-photos-raw',
      layout: { visibility: this.isHeatmap ? 'visible' : 'none' },
      paint: {
        'heatmap-weight': ['coalesce', ['get', 'photo_count'], 1],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 4, 1, 13, 3],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 4, 18, 12, 32],
        'heatmap-opacity': 0.85,
        'heatmap-color': [
          'interpolate',
          ['linear'],
          ['heatmap-density'],
          0, 'rgba(37,99,235,0)',
          0.2, 'rgba(59,130,246,0.55)',
          0.45, 'rgba(16,185,129,0.75)',
          0.7, 'rgba(245,158,11,0.88)',
          1, 'rgba(225,29,72,0.95)',
        ],
      },
    });

    // Küme daireleri
    this.map.addLayer({
      id: 'framio-clusters',
      type: 'circle',
      source: 'framio-photos',
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': this.modern ? CLUSTER : ['step', ['get', 'point_count'], '#2563EB', 15, '#1D4ED8', 50, '#0F3BA8'],
        'circle-radius': ['step', ['get', 'point_count'], 18, 15, 23, 50, 29],
        'circle-stroke-width': this.modern ? 2 : 2.5,
        'circle-stroke-color': '#ffffff',
      },
    });

    // Küme sayıları
    this.map.addLayer({
      id: 'framio-cluster-count',
      type: 'symbol',
      source: 'framio-photos',
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'text-allow-overlap': true,
      },
      paint: {
        'text-color': '#ffffff',
      },
    });

    // Tekil fotoğraf pinleri (araç türüne göre ikon — yakınlaştırınca asla kaybolmaz)
    this.map.addLayer({
      id: 'framio-unclustered-point',
      type: 'symbol',
      source: 'framio-photos',
      filter: ['!', ['has', 'point_count']],
      layout: {
        'icon-image': ['concat', 'icon-', ['coalesce', ['get', 'vehicle_type'], 'camera']],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 5, 0.72, 11, 0.94, 16, 1.16],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });

    const handleClusterClick = (e) => {
      const features = this.map.queryRenderedFeatures(e.point, { layers: ['framio-clusters', 'framio-cluster-count'] });
      if (!features.length) return;
      const f = features[0];
      const clusterId = f.properties && f.properties.cluster_id;
      const coords = f.geometry && f.geometry.coordinates;
      const source = this.map.getSource('framio-photos');
      if (!source || clusterId == null || !coords) return;

      Promise.resolve(source.getClusterExpansionZoom(clusterId))
        .then((zoom) => {
          const targetZoom = Math.min(Math.max((Number(zoom) || this.map.getZoom() + 2) + 0.5, this.map.getZoom() + 2), 17);
          this.map.easeTo({ center: coords, zoom: targetZoom, duration: 500 });
        })
        .catch(() => {
          this.map.easeTo({ center: coords, zoom: Math.min(this.map.getZoom() + 2.5, 16), duration: 500 });
        });
    };

    this.map.on('click', 'framio-clusters', handleClusterClick);
    this.map.on('click', 'framio-cluster-count', handleClusterClick);

    this.map.on('click', 'framio-unclustered-point', (e) => {
      const feature = e.features && e.features[0];
      if (!feature) return;
      this.openFeaturePopup(feature);
      if (this.modern) this.map.easeTo({ center: feature.geometry.coordinates, offset: [0, 140], duration: 400 });
    });

    ['framio-clusters', 'framio-cluster-count', 'framio-unclustered-point'].forEach((layer) => {
      this.map.on('mouseenter', layer, () => {
        this.map.getCanvas().style.cursor = 'pointer';
      });
      this.map.on('mouseleave', layer, () => {
        this.map.getCanvas().style.cursor = '';
      });
    });
  }

  updateVisibleStrip() {
    if (!this.map) return;
    const b = this.map.getBounds();
    const west = b.getWest();
    const east = b.getEast();
    const south = b.getSouth();
    const north = b.getNorth();
    this.visibleFeatures = this.features.filter((f) => {
      const c = f && f.geometry && f.geometry.coordinates;
      if (!c) return false;
      return c[0] >= west && c[0] <= east && c[1] >= south && c[1] <= north;
    });
    m.redraw();
  }

  applyClientFilters() {
    const now = Date.now();
    const minTs = this.daysFilter > 0 ? now - this.daysFilter * 86400 * 1000 : 0;
    const verifiedSources = { manual: true, exif: true, ai: true, scene: true };

    const filtered = this.allFeatures.filter((f) => {
      const p = f.properties || {};
      if (this.vehicleFilter && p.vehicle_type !== this.vehicleFilter) return false;
      if (this.verifiedOnly && !verifiedSources[p.location_source]) return false;
      if (minTs > 0 && p.created_at) {
        const ts = Date.parse(String(p.created_at).replace(' ', 'T'));
        if (!Number.isNaN(ts) && ts < minTs) return false;
      }
      return true;
    });

    this.features = filtered;
    this.total = filtered.length;

    const fc = { type: 'FeatureCollection', features: filtered };
    const src = this.map && this.map.getSource('framio-photos');
    const rawSrc = this.map && this.map.getSource('framio-photos-raw');
    if (src) src.setData(fc);
    if (rawSrc) rawSrc.setData(fc);

    this.updateVisibleStrip();
  }

  fetchPoints(force = false, nocache = false) {
    if (!this.map) return;
    const q = this.searchQuery.trim();
    const params = { limit: 2000 };
    if (this.attrs.username) params.username = this.attrs.username;
    if (this.attrs.userId) params.user_id = this.attrs.userId;
    if (q) params.q = q;
    if (nocache) params.nocache = 1;

    this.loading = true;
    m.redraw();

    app
      .request({
        method: 'GET',
        url: app.forum.attribute('apiUrl') + '/framio-media/map',
        params,
      })
      .then((res) => {
        const features = (res && res.features) || [];
        this.allFeatures = features;
        if (res && res.stats) {
          this.stats = res.stats;
        }
        // Sitede gerçekten mevcut araç türlerini dinamik say (Vapur/Tren/Uçak yoksa gizle)
        const vCounts = {};
        features.forEach((f) => {
          const vt = (f.properties && f.properties.vehicle_type) || 'camera';
          vCounts[vt] = (vCounts[vt] || 0) + 1;
        });
        this.vehicleCounts = vCounts;
        if (this.vehicleFilter && !vCounts[this.vehicleFilter]) {
          this.vehicleFilter = '';
        }

        this.applyClientFilters();

        if ((!this.hasFittedInitial && this.attrs.username) || (force && q)) {
          if (this.features.length === 1) {
            this.map.flyTo({ center: this.features[0].geometry.coordinates, zoom: 13, duration: 600 });
          } else if (this.features.length > 1) {
            const bounds = new window.maplibregl.LngLatBounds();
            this.features.forEach((f) => bounds.extend(f.geometry.coordinates));
            this.map.fitBounds(bounds, { padding: 55, maxZoom: 13, duration: 600 });
          }
        }
        this.hasFittedInitial = true;
      })
      .catch(() => {})
      .finally(() => {
        this.loading = false;
        m.redraw();
      });
  }

  onremove(vnode) {
    clearTimeout(this.fetchTimer);
    clearTimeout(this.stripTimer);
    if (this.onOutside) {
      document.removeEventListener('click', this.onOutside);
      document.removeEventListener('keydown', this.onOutside);
    }
    if (this.popup) {
      try {
        this.popup.remove();
      } catch (e) {}
      this.popup = null;
    }
    if (this.map) {
      try {
        this.map.remove();
      } catch (e) {}
      this.map = null;
    }
    super.onremove(vnode);
  }
}
