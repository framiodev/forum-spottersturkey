import Modal from "flarum/common/components/Modal";
import Button from "flarum/common/components/Button";
import app from "flarum/forum/app";
import { loadMapLibre, OPENFREEMAP_STYLE, setMapPitchMode, setSatelliteLayer } from "../utils/loadMapLibre";

export default class CustomizePostModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);

    this.activeTab = this.attrs.initialTab || "music"; // "music" | "location"

    // Mevcut veya seçili veriler
    this.selectedMusic = this.attrs.music ? { ...this.attrs.music } : null;
    this.selectedGps = this.attrs.gps ? { ...this.attrs.gps } : null;

    // Şarkı kesit ayarları (Instagram tarzı: Başlangıç ve Bitiş sn)
    this.audioDuration = 30; // varsayılan önizleme süresi
    this.startOffset = (this.selectedMusic && this.selectedMusic.start_offset) ? Number(this.selectedMusic.start_offset) : 0;
    this.clipDuration = (this.selectedMusic && this.selectedMusic.clip_duration) ? Number(this.selectedMusic.clip_duration) : 15;

    // Müzik Arama Durumu
    this.searchQuery = "";
    this.searchResults = [];
    this.isSearching = false;
    this.searchTimeout = null;

    // Ses Önizleme (Audio)
    this.previewAudio = null;
    this.playingTrackId = null;
    this.previewCurrentTime = 0;
    this.previewTimer = null;

    // Harita Durumu (MapLibre GL JS 2D/3D)
    this.mapInstance = null;
    this.mapMarker = null;
    this.is3D = false;
    this.isSatellite = false;
    this.locating = false;
    this.initialLocationText = (this.attrs.initialLocationText || "").trim();
    this.mapSearchQuery = this.initialLocationText;
    this.isGeocoding = false;
    this.geocodeTimer = null;
    this.searchSuggestions = [];
    this.resolvedCity = "";
    this.recentLocations = this.loadRecentLocations();
    this.mapElement = null;

    // Başlangıç koordinatları
    this.currentLat = this.selectedGps ? Number(this.selectedGps.lat) : (this.attrs.initialGps?.lat ? Number(this.attrs.initialGps.lat) : 39.9208);
    this.currentLon = this.selectedGps ? Number(this.selectedGps.lon) : (this.attrs.initialGps?.lon ? Number(this.attrs.initialGps.lon) : 32.8541);
    this.hasPinnedLocation = Boolean(this.selectedGps || (this.attrs.initialGps && this.attrs.initialGps.lat));

    if (this.activeTab === "music") {
      this.loadDefaultMusic();
    }
  }

  className() {
    return "CustomizePostModal Modal--medium";
  }

  title() {
    return (
      <span className="CustomizePostModal-titleWrapper">
        {this.attrs.onback && (
          <button
            type="button"
            className="Button Button--icon Button--link CustomizePostModal-backBtn"
            onclick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              this.handleBack();
            }}
            title="Künye Ekranına Geri Dön"
          >
            <i className="fas fa-arrow-left"></i>
          </button>
        )}
        <span>Gönderiyi Özelleştir (Müzik & Konum)</span>
      </span>
    );
  }

  handleBack() {
    this.stopPreview();
    if (this.attrs.onback) {
      this.attrs.onback();
    } else {
      app.modal.close();
    }
  }

  hide() {
    this.stopPreview();
    if (this.attrs.onback) {
      this.attrs.onback();
    } else {
      app.modal.close();
    }
  }

  loadDefaultMusic() {
    this.isSearching = true;
    app.request({
      method: "GET",
      url: app.forum.attribute("apiUrl") + "/framio-media/music/search",
      params: { q: "Türkiye En Çok Dinlenenler" },
    }).then((res) => {
      this.searchResults = res.data || [];
    }).catch(() => {
      this.searchResults = [];
    }).finally(() => {
      this.isSearching = false;
      m.redraw();
    });
  }

  onMusicSearchInput(val) {
    this.searchQuery = val;
    if (this.searchTimeout) clearTimeout(this.searchTimeout);

    if (!val || val.trim().length < 2) {
      if (this.activeTab === "music") {
      this.loadDefaultMusic();
    }
      return;
    }

    this.isSearching = true;
    this.searchTimeout = setTimeout(() => {
      app.request({
        method: "GET",
        url: app.forum.attribute("apiUrl") + "/framio-media/music/search",
        params: { q: val.trim() },
      }).then((res) => {
        this.searchResults = res.data || [];
      }).catch(() => {
        this.searchResults = [];
      }).finally(() => {
        this.isSearching = false;
        m.redraw();
      });
    }, 350);
  }

  togglePreview(track, e, playFromOffset = false) {
    if (e) e.stopPropagation();

    if (this.playingTrackId === track.id && !playFromOffset) {
      this.stopPreview();
      return;
    }

    this.stopPreview();

    if (!track.preview_url) return;

    this.previewAudio = new Audio(track.preview_url);
    this.playingTrackId = track.id;
    this.previewAudio.volume = 0.85;

    const start = playFromOffset ? this.startOffset : 0;
    const duration = playFromOffset ? this.clipDuration : 30;

    this.previewAudio.addEventListener("loadedmetadata", () => {
      if (this.previewAudio.duration && !isNaN(this.previewAudio.duration)) {
        this.audioDuration = Math.floor(this.previewAudio.duration);
        m.redraw();
      }
    });

    this.previewAudio.currentTime = start;
    this.previewCurrentTime = start;

    this.previewAudio.ontimeupdate = () => {
      if (!this.previewAudio) return;
      this.previewCurrentTime = this.previewAudio.currentTime;
      if (playFromOffset && this.previewAudio.currentTime >= (start + duration)) {
        // Döngüsel veya durdur
        this.previewAudio.currentTime = start;
      }
      m.redraw();
    };

    this.previewAudio.onended = () => {
      this.stopPreview();
    };

    this.previewAudio.onerror = () => {
      this.stopPreview();
    };

    this.previewAudio.play().catch(() => {
      this.stopPreview();
    });

    m.redraw();
  }

  stopPreview() {
    if (this.previewAudio) {
      try {
        this.previewAudio.pause();
        this.previewAudio.currentTime = 0;
      } catch (err) {}
      this.previewAudio = null;
    }
    this.playingTrackId = null;
    this.previewCurrentTime = 0;
    m.redraw();
  }

  selectMusic(track) {
    this.selectedMusic = {
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      preview_url: track.preview_url,
      cover_url: track.cover_url,
      start_offset: 0,
      clip_duration: 15,
    };
    this.startOffset = 0;
    this.clipDuration = 15;
    this.audioDuration = 30;
    this.togglePreview(this.selectedMusic, null, true);
    m.redraw();
  }

  removeMusic() {
    this.selectedMusic = null;
    this.startOffset = 0;
    this.stopPreview();
    m.redraw();
  }

  updateStartOffset(val) {
    this.startOffset = Number(val);
    if (this.selectedMusic) {
      this.selectedMusic.start_offset = this.startOffset;
    }
    if (this.previewAudio && this.playingTrackId === this.selectedMusic.id) {
      this.previewAudio.currentTime = this.startOffset;
    } else if (this.selectedMusic) {
      this.togglePreview(this.selectedMusic, null, true);
    }
    m.redraw();
  }

  updateClipDuration(val) {
    this.clipDuration = Number(val);
    if (this.selectedMusic) {
      this.selectedMusic.clip_duration = this.clipDuration;
    }
    m.redraw();
  }

  // --- HARİTA YÖNETİMİ (MapLibre GL JS 2D/3D) ---
  initMapLibre(element) {
    if (!element) return;
    this.mapElement = element;
    loadMapLibre()
      .then(() => {
        if (!element.isConnected) return;
        this.mountMap(element);
      })
      .catch(() => {
        app.alerts.show({ type: "error" }, "Harita kütüphanesi yüklenemedi.");
      });
  }

  toggle3D() {
    this.is3D = !this.is3D;
    setMapPitchMode(this.mapInstance, this.is3D);
    m.redraw();
  }

  toggleSatellite() {
    this.isSatellite = !this.isSatellite;
    setSatelliteLayer(this.mapInstance, this.isSatellite);
    m.redraw();
  }

  locateMe() {
    if (!navigator.geolocation) {
      app.alerts.show({ type: "error" }, "Tarayıcınız konum servisini desteklemiyor.");
      return;
    }
    this.locating = true;
    m.redraw();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.locating = false;
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        this.setCoordinates(lat, lon, "manual");
        if (this.mapInstance) {
          this.mapInstance.flyTo({ center: [lon, lat], zoom: 15, duration: 600 });
          this.placeOrMoveMarker(lat, lon);
        }
        m.redraw();
      },
      () => {
        this.locating = false;
        app.alerts.show({ type: "error" }, "Konum alınamadı. Lütfen konum iznini kontrol edin.");
        m.redraw();
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  placeOrMoveMarker(lat, lon) {
    if (!this.mapInstance || !window.maplibregl) return;
    if (this.mapMarker) {
      this.mapMarker.setLngLat([lon, lat]);
    } else {
      this.mapMarker = new window.maplibregl.Marker({ draggable: true, color: "#E11D48" })
        .setLngLat([lon, lat])
        .addTo(this.mapInstance);
      this.mapMarker.on("dragend", () => {
        const pos = this.mapMarker.getLngLat();
        this.setCoordinates(pos.lat, pos.lng, "manual");
      });
    }
  }

  mountMap(element) {
    if (!element || !window.maplibregl) return;

    if (this.mapInstance) {
      try {
        this.mapInstance.remove();
      } catch (err) {}
      this.mapInstance = null;
      this.mapMarker = null;
    }

    const zoomLevel = this.hasPinnedLocation ? 14 : 5.5;
    this.mapInstance = new window.maplibregl.Map({
      container: element,
      style: OPENFREEMAP_STYLE,
      center: [this.currentLon, this.currentLat],
      zoom: zoomLevel,
      pitch: this.is3D ? 55 : 0,
      bearing: this.is3D ? -17 : 0,
      maxPitch: 80,
      attributionControl: false,
    });

    this.mapInstance.addControl(new window.maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
    this.mapInstance.addControl(
      new window.maplibregl.AttributionControl({
        compact: true,
        customAttribution:
          '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      })
    );

    if (this.hasPinnedLocation) {
      this.placeOrMoveMarker(this.currentLat, this.currentLon);
    } else if (this.initialLocationText) {
      // Künye'de yazılan çekim yerinden temel pini otomatik yerleştir
      this.geocodeAndPin(this.initialLocationText, "kunye", true);
    }

    this.mapInstance.on("click", (e) => {
      const lat = e.lngLat.lat;
      const lon = e.lngLat.lng;
      this.setCoordinates(lat, lon, "manual");
      this.placeOrMoveMarker(lat, lon);
    });

    setTimeout(() => {
      if (this.mapInstance) this.mapInstance.resize();
    }, 250);
  }

  setCoordinates(lat, lon, source = "manual") {
    this.currentLat = Number(lat.toFixed(6));
    this.currentLon = Number(lon.toFixed(6));
    this.selectedGps = { lat: this.currentLat, lon: this.currentLon, source };
    this.hasPinnedLocation = true;
    this.reverseGeocodeCity(this.currentLat, this.currentLon);
    m.redraw();
  }

  reverseGeocodeCity(lat, lon) {
    fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=10&addressdetails=1`, {
      headers: { "Accept-Language": "tr" },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const addr = data && data.address;
        if (!addr) return;
        const rawCity = addr.province || addr.state || addr.city || addr.town || "";
        const cleanCity = String(rawCity).replace(/\s+İli$/i, "").trim();
        if (cleanCity) {
          this.resolvedCity = cleanCity;
          this.mapSearchQuery = cleanCity;
          m.redraw();
        }
      })
      .catch(() => {});
  }

  geocodeAndPin(queryText, source = "manual", silent = false) {
    const q = (queryText || "").trim();
    if (q.length < 2) return;

    this.isGeocoding = true;
    m.redraw();

    // Sunucu PHP worker'larını (503 EP limiti) meşgul etmemek için doğrudan tarayıcıdan Nominatim sorgula
    const cleanQ = q.replace(/\s*[\-\/|,•]+\s*/g, ", ");
    fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=tr&q=${encodeURIComponent(cleanQ)}`, {
      headers: { "Accept-Language": "tr" },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data) && data.length > 0 && data[0].lat && data[0].lon) {
          const lat = parseFloat(data[0].lat);
          const lon = parseFloat(data[0].lon);
          this.setCoordinates(lat, lon, source);

          if (this.mapInstance) {
            this.mapInstance.flyTo({ center: [lon, lat], zoom: 13, duration: 600 });
            this.placeOrMoveMarker(lat, lon);
          }
        } else if (!silent) {
          app.alerts.show({ type: "error" }, "Konum bulunamadı. Lütfen haritadan elle tıklayarak pinleyin.");
        }
      })
      .catch(() => {
        if (!silent) {
          app.alerts.show({ type: "error" }, "Konum arama servisine erişilemedi.");
        }
      })
      .finally(() => {
        this.isGeocoding = false;
        m.redraw();
      });
  }

  fetchPhotonSuggestions(queryText) {
    const q = (queryText || "").trim();
    if (q.length < 2) {
      this.searchSuggestions = [];
      m.redraw();
      return;
    }
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5&bbox=25.5,35.5,45.0,42.5`;
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const feats = (data && data.features) || [];
        this.searchSuggestions = feats
          .map((f) => {
            const p = f.properties || {};
            const coords = (f.geometry && f.geometry.coordinates) || [];
            if (coords.length < 2) return null;
            const city = String(p.state || p.city || p.county || "").replace(/\s+İli$/i, "").trim();
            const title = p.name || p.street || p.district || city;
            const sub = [p.district, p.county, city].filter((x, i, arr) => x && x !== title && arr.indexOf(x) === i).join(", ");
            return {
              title: title || q,
              sub,
              city,
              lon: Number(coords[0]),
              lat: Number(coords[1]),
            };
          })
          .filter(Boolean);
        m.redraw();
      })
      .catch(() => {
        this.searchSuggestions = [];
      });
  }

  selectSuggestion(item) {
    if (!item) return;
    this.searchSuggestions = [];
    this.mapSearchQuery = item.city ? `${item.title} - ${item.city}` : item.title;
    if (item.city) this.resolvedCity = item.city;
    this.setCoordinates(item.lat, item.lon, "manual");
    if (this.mapInstance) {
      this.mapInstance.flyTo({ center: [item.lon, item.lat], zoom: 14, duration: 600 });
      this.placeOrMoveMarker(item.lat, item.lon);
    }
    m.redraw();
  }

  searchLocationOnMap(e) {
    if (e) e.preventDefault();
    this.searchSuggestions = [];
    this.geocodeAndPin(this.mapSearchQuery, "manual", false);
  }

  removeGps() {
    this.selectedGps = null;
    this.hasPinnedLocation = false;
    if (this.mapMarker) {
      this.mapMarker.remove();
      this.mapMarker = null;
    }
    m.redraw();
  }

  loadRecentLocations() {
    try {
      const raw = localStorage.getItem("framio_recent_map_locations");
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.slice(0, 5) : [];
    } catch (e) {
      return [];
    }
  }

  saveRecentLocation(label, lat, lon) {
    try {
      const cleanLabel = (label || `${lat}, ${lon}`).trim();
      const normLabel = cleanLabel.toLocaleLowerCase("tr");
      const list = this.loadRecentLocations().filter(
        (x) =>
          String(x.label || "").trim().toLocaleLowerCase("tr") !== normLabel &&
          (Math.abs(Number(x.lat) - lat) > 0.002 || Math.abs(Number(x.lon) - lon) > 0.002)
      );
      list.unshift({ label: cleanLabel.slice(0, 40), lat, lon });
      const next = list.slice(0, 5);
      localStorage.setItem("framio_recent_map_locations", JSON.stringify(next));
      this.recentLocations = next;
    } catch (e) {}
  }

  selectRecentLocation(item) {
    if (!item) return;
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    this.mapSearchQuery = item.label || "";
    this.setCoordinates(lat, lon, "manual");
    if (this.mapInstance) {
      this.mapInstance.flyTo({ center: [lon, lat], zoom: 14, duration: 500 });
      this.placeOrMoveMarker(lat, lon);
    }
  }

  confirmSettings() {
    this.stopPreview();
    if (this.selectedMusic) {
      this.selectedMusic.start_offset = this.startOffset;
      this.selectedMusic.clip_duration = this.clipDuration;
    }
    if (this.selectedGps && this.selectedGps.lat && this.selectedGps.lon) {
      this.saveRecentLocation(
        this.mapSearchQuery || this.initialLocationText,
        this.selectedGps.lat,
        this.selectedGps.lon
      );
    }
    if (this.attrs.onconfirm) {
      this.attrs.onconfirm({
        music: this.selectedMusic,
        gps: this.selectedGps,
        city: this.resolvedCity || null,
      });
    }
    // Eğer onback yoksa (örneğin daha önceden paylaşılmış gönderiyi düzenleme durumu), modal kapatılır
    if (!this.attrs.onback) {
      app.modal.close();
    }
  }

  onremove(vnode) {
    this.stopPreview();
    if (this.mapInstance) {
      try {
        this.mapInstance.remove();
      } catch (e) {}
      this.mapInstance = null;
    }
    super.onremove(vnode);
  }

  content() {
    const maxOffset = Math.max(0, this.audioDuration - this.clipDuration);

    return (
      <div className="CustomizePostModal-body">
        {/* ÜST SEKME MENÜSÜ */}
        <div className="CustomizePostModal-tabs">
          <button
            type="button"
            className={`CustomizeTab-btn ${this.activeTab === "music" ? "active" : ""}`}
            onclick={() => {
              this.activeTab = "music";
            }}
          >
            <i className="fas fa-music"></i> Gönderi Müziği
            {this.selectedMusic && <span className="tab-badge">1</span>}
          </button>
          <button
            type="button"
            className={`CustomizeTab-btn ${this.activeTab === "location" ? "active" : ""}`}
            onclick={() => {
              this.activeTab = "location";
              setTimeout(() => {
                if (this.mapInstance) {
                  this.mapInstance.resize();
                } else if (this.mapElement) {
                  this.initLeafletMap(this.mapElement);
                }
              }, 150);
            }}
          >
            <i className="fas fa-map-marker-alt"></i> Çekim Konumu
            {this.selectedGps && <span className="tab-badge">1</span>}
          </button>
        </div>

        {/* 1. SEKME: MÜZİK */}
        <div
          className="CustomizeTab-content"
          style={{ display: this.activeTab === "music" ? "block" : "none" }}
        >
          {/* Seçili Müzik Varsa Üstte Göster & Instagram Tarzı Kesit / Dalga Çubuğu */}
          {this.selectedMusic ? (
            <div className="Customize-selected-music-wrapper">
              <div className="Customize-selected-music">
                <img src={this.selectedMusic.cover_url} alt="" className="c-music-cover" />
                <div className="c-music-info">
                  <div className="c-music-title">{this.selectedMusic.title}</div>
                  <div className="c-music-artist">{this.selectedMusic.artist}</div>
                </div>
                <div className="c-music-actions">
                  <button
                    type="button"
                    className="c-music-playbtn"
                    onclick={(e) => this.togglePreview(this.selectedMusic, e, true)}
                    title="Kesiti Dinle"
                  >
                    <i className={this.playingTrackId === this.selectedMusic.id ? "fas fa-pause" : "fas fa-play"}></i>
                  </button>
                  <button
                    type="button"
                    className="c-music-removebtn"
                    onclick={this.removeMusic.bind(this)}
                    title="Müziği Kaldır"
                  >
                    <i className="fas fa-times"></i> Kaldır
                  </button>
                </div>
              </div>

              {/* INSTAGRAM TARZI ŞARKI KESİTİ AYARI (Audio Trimmer) */}
              <div className="Customize-audio-trimmer">
                <div className="trimmer-header">
                  <span className="trimmer-title">
                    <i className="fas fa-sliders-h"></i> Şarkı Başlangıç ve Süre Ayarı (Instagram Tarzı)
                  </span>
                  <span className="trimmer-values">
                    {this.startOffset} sn - {this.startOffset + this.clipDuration} sn ({this.clipDuration} sn)
                  </span>
                </div>

                {/* Görsel Dalga ve İlerleme Çizgisi */}
                <div className="trimmer-visual-track">
                  <div className="trimmer-wave-bars">
                    {[40, 65, 85, 55, 95, 75, 45, 80, 100, 70, 50, 90, 85, 60, 75, 95, 65, 50, 80, 100, 70, 90, 60, 45].map((h, i) => (
                      <span
                        key={i}
                        className="trim-bar"
                        style={{
                          height: `${h}%`,
                          opacity: (i / 24) >= (this.startOffset / (this.audioDuration || 30)) && (i / 24) <= ((this.startOffset + this.clipDuration) / (this.audioDuration || 30)) ? 1 : 0.35,
                        }}
                      ></span>
                    ))}
                  </div>
                  <input
                    type="range"
                    className="trimmer-range"
                    min="0"
                    max={maxOffset}
                    step="1"
                    value={this.startOffset}
                    oninput={(e) => this.updateStartOffset(e.target.value)}
                  />
                </div>

                <div className="trimmer-options">
                  <label className="trimmer-duration-label">
                    <span>Süre:</span>
                    <select
                      className="trimmer-select"
                      value={this.clipDuration}
                      onchange={(e) => this.updateClipDuration(e.target.value)}
                    >
                      <option value="5">5 Saniye</option>
                      <option value="10">10 Saniye</option>
                      <option value="15">15 Saniye (Varsayılan)</option>
                      <option value="20">20 Saniye</option>
                      <option value="30">30 Saniye (Tam Önizleme)</option>
                    </select>
                  </label>
                  <span className="trimmer-hint">Kaydırıcıyı hareket ettirerek şarkının başlamasını istediğiniz yeri seçin.</span>
                </div>
              </div>
            </div>
          ) : null}

          {/* Arama Alanı */}
          <div className="Customize-search-box">
            <i className="fas fa-search search-icon"></i>
            <input
              type="text"
              className="FormControl Customize-input"
              placeholder="Instagram gibi: Şarkı veya sanatçı adı yazın..."
              value={this.searchQuery}
              oninput={(e) => this.onMusicSearchInput(e.target.value)}
            />
            {this.isSearching && <i className="fas fa-spinner fa-spin search-spinner"></i>}
          </div>

          {/* Arama Sonuçları */}
          <div className="Customize-music-list">
            {this.searchResults.length === 0 && !this.isSearching ? (
              <div className="Customize-empty-hint">
                <i className="fas fa-music"></i>
                <p>Şarkı veya sanatçı adı arayarak dilediğiniz müziği ekleyin.</p>
              </div>
            ) : (
              this.searchResults.map((track) => {
                const isPlaying = this.playingTrackId === track.id;
                const isSelected = this.selectedMusic && this.selectedMusic.id === track.id;

                return (
                  <div
                    className={`Customize-music-item ${isSelected ? "selected" : ""}`}
                    onclick={() => this.selectMusic(track)}
                  >
                    <div className="c-track-cover-wrap">
                      <img src={track.cover_url} alt="" className="c-track-cover" />
                      <button
                        type="button"
                        className="c-track-hover-play"
                        onclick={(e) => this.togglePreview(track, e)}
                      >
                        <i className={isPlaying ? "fas fa-pause" : "fas fa-play"}></i>
                      </button>
                    </div>

                    <div className="c-track-details">
                      <div className="c-track-title">{track.title}</div>
                      <div className="c-track-artist">{track.artist}</div>
                    </div>

                    <div className="c-track-right">
                      {isSelected ? (
                        <span className="c-track-selected-tag">
                          <i className="fas fa-check"></i> Seçildi
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="Button Button--link c-track-select-btn"
                          onclick={(e) => {
                            e.stopPropagation();
                            this.selectMusic(track);
                          }}
                        >
                          Seç
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* 2. SEKME: KONUM / HARİTA */}
        <div
          className="CustomizeTab-content"
          style={{ display: this.activeTab === "location" ? "block" : "none" }}
        >
          <div className="Customize-map-instructions">
            <i className="fas fa-info-circle"></i>
            <span>
              Fotoğrafın çekildiği yeri haritada arayın veya doğrudan haritaya tıklayarak pini bırakın.
              {this.hasPinnedLocation && (
                <strong style={{ marginLeft: "5px", color: "#27ae60" }}>
                  (Konum: {this.currentLat}, {this.currentLon})
                </strong>
              )}
            </span>
            {this.hasPinnedLocation && (
              <button
                type="button"
                className="Button Button--link"
                style={{ marginLeft: "auto", color: "#e74c3c" }}
                onclick={this.removeGps.bind(this)}
              >
                <i className="fas fa-trash"></i> Konumu Kaldır
              </button>
            )}
          </div>

          {/* Son Kullanılan Konumlar (Tek Tıkla Seç) */}
          {this.recentLocations && this.recentLocations.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "8px", alignItems: "center" }}>
              <span style={{ fontSize: "11.5px", color: "#677386", fontWeight: 600 }}>Son konumlar:</span>
              {this.recentLocations.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onclick={() => this.selectRecentLocation(item)}
                  style={{
                    border: "1px solid #d8e0ec",
                    background: "#f4f7fb",
                    color: "#0F1623",
                    borderRadius: "999px",
                    padding: "3px 10px",
                    fontSize: "11.5px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <i className="fas fa-map-pin" style={{ color: "#1456D6", marginRight: "4px" }} />
                  {item.label}
                </button>
              ))}
            </div>
          )}

          {/* Yer Arama (Photon Anında Önerili Autocomplete) */}
          <div style={{ position: "relative" }}>
            <form className="Customize-map-search" onsubmit={this.searchLocationOnMap.bind(this)}>
              <input
                type="text"
                className="FormControl Customize-input"
                placeholder="Şehir, ilçe, otogar, tesis veya cadde adı arayın..."
                value={this.mapSearchQuery}
                oninput={(e) => {
                  this.mapSearchQuery = e.target.value;
                  clearTimeout(this.geocodeTimer);
                  if (this.mapSearchQuery.trim().length >= 2) {
                    this.geocodeTimer = setTimeout(() => {
                      this.fetchPhotonSuggestions(this.mapSearchQuery);
                    }, 300);
                  } else {
                    this.searchSuggestions = [];
                  }
                }}
              />
              <Button
                type="submit"
                className="Button Button--primary"
                loading={this.isGeocoding}
                disabled={!this.mapSearchQuery}
              >
                Haritada Bul
              </Button>
            </form>
            {this.searchSuggestions && this.searchSuggestions.length > 0 && (
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: "100%",
                  zIndex: 30,
                  background: "#fff",
                  border: "1px solid #d8e0ec",
                  borderRadius: "10px",
                  boxShadow: "0 10px 28px rgba(15,22,35,0.18)",
                  marginTop: "4px",
                  overflow: "hidden",
                }}
              >
                {this.searchSuggestions.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onclick={() => this.selectSuggestion(item)}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      border: "none",
                      borderBottom: idx < this.searchSuggestions.length - 1 ? "1px solid #eef1f6" : "none",
                      background: "#fff",
                      padding: "8px 12px",
                      cursor: "pointer",
                      color: "#0F1623",
                    }}
                  >
                    <div style={{ fontSize: "13px", fontWeight: 600 }}>
                      <i className="fas fa-map-marker-alt" style={{ color: "#1456D6", marginRight: "6px" }} />
                      {item.title}
                    </div>
                    {item.sub && (
                      <div style={{ fontSize: "11.5px", color: "#677386", marginLeft: "18px" }}>{item.sub}</div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Harita Konteyneri (2D/3D + Uydu) */}
          <div style={{ position: "relative" }}>
            <div style={{ position: "absolute", top: "10px", right: "10px", zIndex: 5, display: "flex", gap: "6px" }}>
              <button
                type="button"
                onclick={() => this.locateMe()}
                title="Konumuma Git (GPS)"
                style={{
                  background: this.locating ? "#0284C7" : "rgba(255,255,255,0.95)",
                  color: this.locating ? "#fff" : "#0F1623",
                  border: "1px solid rgba(15,22,35,0.15)",
                  borderRadius: "8px",
                  padding: "5px 9px",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                  boxShadow: "0 3px 10px rgba(15,22,35,0.15)",
                }}
              >
                <i className={this.locating ? "fas fa-spinner fa-spin" : "fas fa-crosshairs"} />
              </button>
              <button
                type="button"
                onclick={() => this.toggleSatellite()}
                style={{
                  background: this.isSatellite ? "#059669" : "rgba(255,255,255,0.95)",
                  color: this.isSatellite ? "#fff" : "#0F1623",
                  border: "1px solid rgba(15,22,35,0.15)",
                  borderRadius: "8px",
                  padding: "5px 10px",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                  boxShadow: "0 3px 10px rgba(15,22,35,0.15)",
                }}
              >
                <i className="fas fa-satellite" style={{ marginRight: "4px" }} />
                {this.isSatellite ? "Uydu Açık" : "Uydu"}
              </button>
              <button
                type="button"
                onclick={() => this.toggle3D()}
                style={{
                  background: this.is3D ? "#1456D6" : "rgba(255,255,255,0.95)",
                  color: this.is3D ? "#fff" : "#0F1623",
                  border: "1px solid rgba(15,22,35,0.15)",
                  borderRadius: "8px",
                  padding: "5px 10px",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                  boxShadow: "0 3px 10px rgba(15,22,35,0.15)",
                }}
              >
                <i className="fas fa-cube" style={{ marginRight: "4px" }} />
                {this.is3D ? "3D Açık" : "2D"}
              </button>
            </div>
            <div
              className="Customize-map-container"
              oncreate={(vnode) => this.initMapLibre(vnode.dom)}
            ></div>
          </div>
        </div>

        {/* ALT AKSİYON BUTONLARI */}
        <div className="CustomizePostModal-footer">
          <div className="footer-summary">
            {this.selectedMusic && (
              <span className="summary-tag music">
                <i className="fas fa-music"></i> {this.selectedMusic.title} ({this.startOffset}s-{this.startOffset + this.clipDuration}s)
              </span>
            )}
            {this.selectedGps && (
              <span className="summary-tag gps">
                <i className="fas fa-map-marker-alt"></i> Konum Belirlendi
              </span>
            )}
          </div>
          <div className="footer-buttons">
            <Button
              className="Button"
              onclick={() => this.handleBack()}
            >
              Vazgeç
            </Button>
            <Button className="Button Button--primary" onclick={this.confirmSettings.bind(this)}>
              <i className="fas fa-check" style={{ marginRight: "6px" }}></i> Tamamla ve Kaydet
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
