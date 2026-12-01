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
 * Ücretsiz Esri World Imagery uydu katmanını ekler / açıp kapatır.
 */
export function setSatelliteLayer(map, enabled, beforeLayerId = null) {
  if (!map) return;
  try {
    const srcId = 'framio-esri-satellite-src';
    const layerId = 'framio-esri-satellite-layer';

    if (!map.getSource(srcId)) {
      map.addSource(srcId, {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        maxzoom: 19,
        attribution: 'Imagery &copy; Esri',
      });
    }

    if (!map.getLayer(layerId)) {
      const layerDef = {
        id: layerId,
        type: 'raster',
        source: srcId,
        layout: { visibility: enabled ? 'visible' : 'none' },
      };
      if (beforeLayerId && map.getLayer(beforeLayerId)) {
        map.addLayer(layerDef, beforeLayerId);
      } else {
        map.addLayer(layerDef);
      }
    } else {
      map.setLayoutProperty(layerId, 'visibility', enabled ? 'visible' : 'none');
    }
  } catch (e) {}
}
