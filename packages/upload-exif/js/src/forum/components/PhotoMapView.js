import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import { loadMapLibre, OPENFREEMAP_STYLE, setMapPitchMode, setSatelliteLayer } from '../utils/loadMapLibre';

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

/**
 * 2D / 3D Fotoğraf Haritası bileşeni (MapLibre GL JS + OpenFreeMap Liberty).
 * - Performans: Görünür alan (bbox) sorgusu + yerleşik GeoJSON kümeleme (clustering)
 * - Hem Kullanıcı Profili (username/userId filtresi) hem Keşfet sayfası (tüm site) için çalışır.
 */
export default class PhotoMapView extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.map = null;
    this.popup = null;
    this.is3D = Boolean(this.attrs.default3D);
    this.isSatellite = false;
    this.loading = true;
    this.error = null;
    this.total = 0;
    this.searchQuery = '';
    this.fetchTimer = null;
    this.lastBboxKey = '';
    this.hasFittedInitial = false;
  }

  view() {
    const height = this.attrs.height || '540px';
    const placeholder = this.attrs.username
      ? 'Konum veya başlık ara…'
      : 'Şehir, konum, fotoğrafçı veya araç ara…';

    return (
      <div className="FramioPhotoMap" style={{ position: 'relative', width: '100%', height, borderRadius: '14px', overflow: 'hidden', border: '1px solid var(--control-bg, #e2e7f0)', background: 'var(--body-bg, #f4f6fa)' }}>
        <div
          className="FramioPhotoMap-canvas"
          style={{ width: '100%', height: '100%' }}
          oncreate={(v) => this.initMap(v.dom)}
        />

        {/* Üst Araç Çubuğu: Arama + Sayaç */}
        <div className="FramioPhotoMap-topbar" style={{ position: 'absolute', top: '12px', left: '12px', right: '12px', display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', pointerEvents: 'none', zIndex: 5 }}>
          <form
            onsubmit={(e) => {
              e.preventDefault();
              this.fetchPoints(true);
            }}
            style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', background: 'rgba(255,255,255,0.95)', border: '1px solid rgba(15,22,35,0.12)', borderRadius: '10px', padding: '4px 10px', boxShadow: '0 4px 16px rgba(15,22,35,0.12)', maxWidth: '300px', width: '100%' }}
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

          <div style={{ pointerEvents: 'auto', background: 'rgba(255,255,255,0.95)', color: '#0F1623', border: '1px solid rgba(15,22,35,0.12)', borderRadius: '10px', padding: '6px 12px', fontSize: '12.5px', fontWeight: 600, boxShadow: '0 4px 16px rgba(15,22,35,0.12)' }}>
            <i className="fas fa-camera" style={{ color: '#1456D6', marginRight: '6px' }} />
            {this.loading ? 'Yükleniyor…' : `${this.total} fotoğraf`}
          </div>

          <div style={{ pointerEvents: 'auto', marginLeft: 'auto', display: 'flex', gap: '6px' }}>
            <button
              type="button"
              onclick={() => this.toggleSatellite()}
              style={{
                background: this.isSatellite ? '#059669' : 'rgba(255,255,255,0.95)',
                color: this.isSatellite ? '#fff' : '#0F1623',
                border: '1px solid rgba(15,22,35,0.12)',
                borderRadius: '10px',
                padding: '6px 12px',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 4px 16px rgba(15,22,35,0.12)',
              }}
              title="Uydu / Harita görünümü"
            >
              <i className="fas fa-satellite" style={{ marginRight: '5px' }} />
              {this.isSatellite ? 'Uydu Açık' : 'Uydu'}
            </button>
            <button
              type="button"
              onclick={() => this.toggle3D()}
              style={{
                background: this.is3D ? '#1456D6' : 'rgba(255,255,255,0.95)',
                color: this.is3D ? '#fff' : '#0F1623',
                border: '1px solid rgba(15,22,35,0.12)',
                borderRadius: '10px',
                padding: '6px 12px',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 4px 16px rgba(15,22,35,0.12)',
              }}
              title="2D / 3D görünüm geçişi"
            >
              <i className="fas fa-cube" style={{ marginRight: '5px' }} />
              {this.is3D ? '3D Açık' : '2D'}
            </button>
          </div>
        </div>

        {this.error && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(15,22,35,0.7)', color: '#fff', padding: '20px', textAlign: 'center', zIndex: 10 }}>
            {this.error}
          </div>
        )}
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
    setSatelliteLayer(this.map, this.isSatellite, 'framio-clusters');
    m.redraw();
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
            center: [35.2433, 38.9637], // Türkiye merkezi
            zoom: 5.4,
            pitch: this.is3D ? 55 : 0,
            bearing: this.is3D ? -17 : 0,
            maxPitch: 80,
            attributionControl: false,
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
          this.setupLayers();
          this.fetchPoints(true);
        });

        this.map.on('moveend', () => {
          clearTimeout(this.fetchTimer);
          this.fetchTimer = setTimeout(() => this.fetchPoints(false), 250);
        });
      })
      .catch(() => {
        this.error = 'Harita kütüphanesi yüklenemedi.';
        this.loading = false;
        m.redraw();
      });
  }

  registerVehicleIcons() {
    if (!this.map) return;
    const makeIcon = (bg, drawGlyph) => {
      const s = 64;
      const c = document.createElement('canvas');
      c.width = c.height = s;
      const g = c.getContext('2d');
      // Dış beyaz halka + renkli rozet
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
        // Otobüs ön/yan silueti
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
        // Kamyon / TIR silueti
        g.fillRect(15, 22, 20, 15);
        g.beginPath();
        g.moveTo(35, 26);
        g.lineTo(44, 26);
        g.lineTo(48, 31);
        g.lineTo(48, 37);
        g.lineTo(35, 37);
        g.closePath();
        g.fill();
        g.fillStyle = '#D97706';
        g.fillRect(38, 28, 6, 4);
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(22, 40, 4, 0, Math.PI * 2);
        g.arc(41, 40, 4, 0, Math.PI * 2);
        g.fill();
      }),
      'icon-train': makeIcon('#059669', (g) => {
        // Tren / Tramvay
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
        // Uçak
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
        // Vapur / Gemi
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
        // Genel fotoğraf makinesi
        g.beginPath();
        g.roundRect(17, 23, 30, 20, 4);
        g.fill();
        g.fillRect(25, 19, 14, 5);
        g.fillStyle = '#E11D48';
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

    // Küme daireleri
    this.map.addLayer({
      id: 'framio-clusters',
      type: 'circle',
      source: 'framio-photos',
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': [
          'step',
          ['get', 'point_count'],
          '#2563EB',
          15,
          '#1D4ED8',
          50,
          '#0F3BA8',
        ],
        'circle-radius': ['step', ['get', 'point_count'], 18, 15, 23, 50, 29],
        'circle-stroke-width': 2.5,
        'circle-stroke-color': '#ffffff',
      },
    });

    // Küme sayıları (OpenFreeMap Liberty fontu ile uyumlu)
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

    // Tekil fotoğraf pinleri (araç türüne göre ikon)
    this.map.addLayer({
      id: 'framio-unclustered-point',
      type: 'symbol',
      source: 'framio-photos',
      filter: ['!', ['has', 'point_count']],
      layout: {
        'icon-image': ['concat', 'icon-', ['coalesce', ['get', 'vehicle_type'], 'camera']],
        'icon-size': 0.95,
        'icon-allow-overlap': true,
      },
    });

    // Kümeye (mavi daire veya sayıya) tıklayınca bölgeye otomatik yakınlaş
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
          this.map.easeTo({
            center: coords,
            zoom: targetZoom,
            duration: 500,
          });
        })
        .catch(() => {
          this.map.easeTo({
            center: coords,
            zoom: Math.min(this.map.getZoom() + 2.5, 16),
            duration: 500,
          });
        });
    };

    this.map.on('click', 'framio-clusters', handleClusterClick);
    this.map.on('click', 'framio-cluster-count', handleClusterClick);

    // Tekil pine tıklayınca fotoğraf kartını aç
    this.map.on('click', 'framio-unclustered-point', (e) => {
      const feature = e.features && e.features[0];
      if (!feature) return;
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
      const html = `
        <div style="width:230px;font-family:inherit;color:#0F1623;">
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
            <a href="${esc(targetUrl)}" style="color:#1456D6;font-weight:600;text-decoration:none;">Gönderiye Git &rarr;</a>
          </div>
          <div style="margin-top:6px;padding-top:5px;border-top:1px dashed #eef1f6;display:flex;justify-content:flex-end;">
            <a href="https://www.mapillary.com/app/?lat=${encodeURIComponent(p.lat)}&lng=${encodeURIComponent(p.lon)}&z=17" target="_blank" rel="noopener" style="font-size:11.5px;color:#059669;font-weight:600;text-decoration:none;">
              <i class="fas fa-street-view"></i> Sokak Görünümü (Mapillary)
            </a>
          </div>
        </div>
      `;

      this.popup = new window.maplibregl.Popup({ offset: 14, maxWidth: '260px' })
        .setLngLat(coords)
        .setHTML(html)
        .addTo(this.map);
    });

    ['framio-clusters', 'framio-unclustered-point'].forEach((layer) => {
      this.map.on('mouseenter', layer, () => {
        this.map.getCanvas().style.cursor = 'pointer';
      });
      this.map.on('mouseleave', layer, () => {
        this.map.getCanvas().style.cursor = '';
      });
    });
  }

  fetchPoints(force = false) {
    if (!this.map) return;
    const q = this.searchQuery.trim();
    const params = { limit: 1000 };
    if (this.attrs.username) params.username = this.attrs.username;
    if (this.attrs.userId) params.user_id = this.attrs.userId;
    if (q) params.q = q;

    // Arama yapıldığında tüm haritada ara ve sonuçlara odaklan; arama yokken bbox kullan
    if (this.hasFittedInitial && !q) {
      const b = this.map.getBounds();
      const bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]
        .map((n) => n.toFixed(4))
        .join(',');
      const key = `${bbox}|${q}|${params.username || ''}`;
      if (!force && key === this.lastBboxKey) return;
      this.lastBboxKey = key;
      params.bbox = bbox;
    }

    this.loading = true;
    m.redraw();

    app
      .request({
        method: 'GET',
        url: app.forum.attribute('apiUrl') + '/framio-media/map',
        params,
      })
      .then((res) => {
        const src = this.map && this.map.getSource('framio-photos');
        const features = (res && res.features) || [];
        this.total = res && typeof res.total === 'number' ? res.total : features.length;
        if (src) {
          src.setData({ type: 'FeatureCollection', features });
        }

        if ((!this.hasFittedInitial && this.attrs.username) || (force && q)) {
          if (features.length === 1) {
            this.map.flyTo({ center: features[0].geometry.coordinates, zoom: 13, duration: 600 });
          } else if (features.length > 1) {
            const bounds = new window.maplibregl.LngLatBounds();
            features.forEach((f) => bounds.extend(f.geometry.coordinates));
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
