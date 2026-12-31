/**
 * filo.ulasimarsiv.com ile ortak MapLibre GL JS (4.7.1) + OpenFreeMap (2D/3D) yükleyici.
 */

export const MAPLIBRE_CSS = 'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.min.css';
export const MAPLIBRE_JS = 'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.min.js';
export const OPENFREEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

let loadPromise = null;

export function loadMapLibre() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (loadPromise) return loadPromise;

  loadPromise = new Promise((resolve, reject) => {
    if (!document.getElementById('framio-maplibre-css')) {
      const link = document.createElement('link');
      link.id = 'framio-maplibre-css';
      link.rel = 'stylesheet';
      link.href = MAPLIBRE_CSS;
      document.head.appendChild(link);
    }

    const existing = document.getElementById('framio-maplibre-js');
    if (existing) {
      const timer = setInterval(() => {
        if (window.maplibregl) {
          clearInterval(timer);
          resolve(window.maplibregl);
        }
      }, 60);
      setTimeout(() => {
        clearInterval(timer);
        if (!window.maplibregl) reject(new Error('MapLibre timeout'));
      }, 15000);
      return;
    }

    const script = document.createElement('script');
    script.id = 'framio-maplibre-js';
    script.src = MAPLIBRE_JS;
    script.async = true;
    script.onload = () => {
      if (window.maplibregl) resolve(window.maplibregl);
      else reject(new Error('MapLibre loaded but global missing'));
    };
    script.onerror = () => reject(new Error('MapLibre script failed to load'));
    document.head.appendChild(script);
  });

  // İnmeyen kütüphane sonraki denemede baştan istensin
  loadPromise.catch(() => {
    loadPromise = null;
    const failed = document.getElementById('framio-maplibre-js');
    if (failed) failed.remove();
  });

  return loadPromise;
}

export function setMapPitchMode(map, is3D) {
  if (!map) return;
  try {
    map.easeTo({
      pitch: is3D ? 55 : 0,
      bearing: is3D ? -17 : 0,
      duration: 500,
    });
  } catch (e) {}
}

/**
 * Ücretsiz Esri World Imagery uydu katmanını + şeffaf yol (Transportation) ve
 * yer/ilçe adı (Boundaries & Places) hibrit etiket katmanlarını ekler / açıp kapatır.
 */
export function setSatelliteLayer(map, enabled, beforeLayerId = null) {
  if (!map) return;
  try {
    const layers = [
      {
        srcId: 'framio-esri-satellite-src',
        layerId: 'framio-esri-satellite-layer',
        tile: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Imagery &copy; Esri',
      },
      {
        srcId: 'framio-esri-transport-src',
        layerId: 'framio-esri-transport-layer',
        tile: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Roads &copy; Esri',
      },
      {
        srcId: 'framio-esri-labels-src',
        layerId: 'framio-esri-labels-layer',
        tile: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        attribution: 'Labels &copy; Esri',
      },
    ];

    const vis = enabled ? 'visible' : 'none';
    layers.forEach((cfg) => {
      if (!map.getSource(cfg.srcId)) {
        map.addSource(cfg.srcId, {
          type: 'raster',
          tiles: [cfg.tile],
          tileSize: 256,
          maxzoom: 19,
          attribution: cfg.attribution,
        });
      }
      if (!map.getLayer(cfg.layerId)) {
        const layerDef = {
          id: cfg.layerId,
          type: 'raster',
          source: cfg.srcId,
          layout: { visibility: vis },
        };
        if (beforeLayerId && map.getLayer(beforeLayerId)) {
          map.addLayer(layerDef, beforeLayerId);
        } else {
          map.addLayer(layerDef);
        }
      } else {
        map.setLayoutProperty(cfg.layerId, 'visibility', vis);
      }
    });
  } catch (e) {}
}
