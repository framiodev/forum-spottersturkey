import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import app from 'flarum/forum/app';
import StudioEngine from './StudioEngine';
import {
  DEFAULT_COLOR_SETTINGS,
  STUDIO_PRESETS,
  drawRgbHistogram,
} from './ColorPipeline';
import {
  applyUnsharpMask,
  applyEdgePreservingDenoise,
  applyLocalEnhance,
  applyLocalInpaint,
} from '../utils/imageEnhancer';

const STUDIO_CSS = `
  .Modal.FramioStudioModal {
    position: fixed !important;
    top: 50% !important;
    left: 50% !important;
    transform: translate(-50%, -50%) !important;
    width: 97vw !important;
    max-width: 1760px !important;
    height: 94vh !important;
    max-height: 94vh !important;
    margin: 0 !important;
    padding: 0 !important;
    z-index: 1060 !important;
  }
  .Modal.FramioStudioModal .Modal-content {
    width: 100% !important;
    height: 100% !important;
    display: flex !important;
    flex-direction: column !important;
    border-radius: 10px !important;
    overflow: hidden !important;
    background: #0e0e10 !important;
    border: 1px solid #27272a !important;
    box-shadow: 0 32px 100px rgba(0, 0, 0, 0.85) !important;
  }
  .Modal.FramioStudioModal .Modal-header,
  .Modal.FramioStudioModal .Modal-close {
    display: none !important;
  }
  .Modal.FramioStudioModal .Modal-body {
    padding: 0 !important;
    flex: 1 1 auto !important;
    display: flex !important;
    flex-direction: column !important;
    overflow: hidden !important;
    height: 100% !important;
  }
  .FS-Root {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    color: #e4e4e7;
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
    font-size: 12px;
  }
  .FS-TopBar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    height: 44px;
    padding: 0 14px;
    background: #141417;
    border-bottom: 1px solid #242429;
    flex-shrink: 0;
  }
  .FS-Brand {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
    font-size: 13px;
    color: #fafafa;
    letter-spacing: -0.01em;
  }
  .FS-DimBadge {
    font-size: 11px;
    font-weight: 500;
    color: #71717a;
    background: #1d1d21;
    border: 1px solid #27272a;
    padding: 2px 7px;
    border-radius: 4px;
    font-variant-numeric: tabular-nums;
  }
  .FS-TopMid {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .FS-IconBtn {
    border: 1px solid transparent;
    background: transparent;
    color: #a1a1aa;
    height: 28px;
    padding: 0 9px;
    border-radius: 6px;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    transition: background 0.12s ease, color 0.12s ease;
  }
  .FS-IconBtn:hover:not(:disabled) { background: #232329; color: #fafafa; }
  .FS-IconBtn.active { background: #2e2e36; border-color: #3f3f46; color: #fff; }
  .FS-IconBtn:disabled { opacity: 0.35; cursor: not-allowed; }
  .FS-ApplyBtn {
    background: #fafafa !important;
    color: #09090b !important;
    border: none !important;
    height: 28px !important;
    padding: 0 14px !important;
    border-radius: 6px !important;
    font-size: 12px !important;
    font-weight: 600 !important;
  }
  .FS-ApplyBtn:hover { background: #e4e4e7 !important; }
  .FS-CancelBtn {
    background: #1f1f24 !important;
    color: #d4d4d8 !important;
    border: 1px solid #2e2e35 !important;
    height: 28px !important;
    padding: 0 12px !important;
    border-radius: 6px !important;
    font-size: 12px !important;
    font-weight: 500 !important;
  }
  .FS-Body {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
  }
  .FS-ToolRail {
    width: 46px;
    flex-shrink: 0;
    background: #141417;
    border-right: 1px solid #242429;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 8px 0;
    gap: 4px;
    overflow-y: auto;
  }
  .FS-ToolItem {
    width: 34px;
    height: 34px;
    border-radius: 7px;
    border: 1px solid transparent;
    background: transparent;
    color: #a1a1aa;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    cursor: pointer;
    transition: all 0.12s ease;
  }
  .FS-ToolItem span { display: none; }
  .FS-ToolItem:hover { background: #232329; color: #fafafa; }
  .FS-ToolItem.active {
    background: #2b2b34;
    border-color: #3f3f46;
    color: #ffffff;
  }
  .FS-Stage {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    background: #0c0c0e;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 46px 20px 64px 20px;
    overflow: hidden;
    user-select: none;
  }
  .FS-ToolOptionsBar {
    position: absolute;
    top: 10px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 5px 12px;
    background: rgba(20, 20, 23, 0.92);
    border: 1px solid #27272a;
    border-radius: 8px;
    font-size: 11.5px;
    color: #d4d4d8;
    z-index: 15;
    backdrop-filter: blur(10px);
    flex-wrap: wrap;
    max-width: 94%;
  }
  .FS-CanvasBox {
    position: relative;
    display: inline-block;
    max-width: 100%;
    max-height: 100%;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.75);
    border: 1px solid #222227;
    overflow: hidden;
    background: #09090b;
  }
  .FS-MainCanvas,
  .FS-OverlayCanvas {
    display: block;
    max-width: 100%;
    max-height: calc(94vh - 160px);
    width: auto;
    height: auto;
  }
  .FS-OverlayCanvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    cursor: crosshair;
  }
  .FS-AiTaskBar {
    position: absolute;
    bottom: 14px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    background: rgba(20, 20, 24, 0.96);
    border: 1px solid #3f3f46;
    border-radius: 10px;
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.75);
    z-index: 20;
    flex-wrap: wrap;
    max-width: 94%;
  }
  .FS-PromptInput {
    width: 240px;
    max-width: 38vw;
    height: 28px;
    padding: 0 10px;
    border-radius: 6px;
    border: 1px solid #2e2e35;
    background: #0f0f12;
    color: #fafafa;
    font-size: 12px;
    outline: none;
  }
  .FS-PromptInput:focus { border-color: #71717a; }
  .FS-Inspector {
    width: 276px;
    flex-shrink: 0;
    background: #141417;
    border-left: 1px solid #242429;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .FS-InspectorTabs {
    display: flex;
    border-bottom: 1px solid #242429;
    background: #111114;
    flex-shrink: 0;
  }
  .FS-InspectorTab {
    flex: 1;
    border: none;
    background: transparent;
    color: #71717a;
    padding: 9px 4px;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    border-bottom: 2px solid transparent;
    transition: all 0.12s ease;
  }
  .FS-InspectorTab:hover { color: #d4d4d8; }
  .FS-InspectorTab.active {
    color: #fafafa;
    border-bottom-color: #fafafa;
    background: #18181c;
  }
  .FS-InspectorBody {
    flex: 1;
    overflow-y: auto;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .FS-InspectorBody::-webkit-scrollbar { width: 5px; }
  .FS-InspectorBody::-webkit-scrollbar-thumb { background: #27272a; border-radius: 3px; }
  .FS-GroupTitle {
    font-size: 10.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #71717a;
    margin-bottom: 8px;
    padding-top: 8px;
    border-top: 1px solid #202025;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .FS-GroupTitle:first-child { border-top: none; padding-top: 0; }
  .FS-HistCanvas {
    width: 100%;
    height: 62px;
    border-radius: 6px;
    border: 1px solid #242429;
    display: block;
    background: #0d0d10;
  }
  .FS-Presets {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5px;
  }
  .FS-PresetBtn {
    border: 1px solid #27272a;
    background: #1a1a1f;
    color: #a1a1aa;
    padding: 6px 8px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.12s ease;
  }
  .FS-PresetBtn:hover { background: #23232a; color: #fafafa; }
  .FS-PresetBtn.active {
    background: #fafafa;
    border-color: #fafafa;
    color: #09090b;
    font-weight: 600;
  }
  .FS-SliderRow {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 8px;
  }
  .FS-SliderHead {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: #a1a1aa;
  }
  .FS-SliderVal { color: #e4e4e7; font-weight: 500; font-variant-numeric: tabular-nums; }
  /* ArtCraft / LightCraft tarzı özel ince sürgü */
  .FS-Range {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 3px;
    border-radius: 2px;
    background: #2c2c33;
    outline: none;
    cursor: pointer;
  }
  .FS-Range::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: #fafafa;
    border: 1px solid #09090b;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.6);
    cursor: pointer;
    transition: transform 0.1s ease;
  }
  .FS-Range::-webkit-slider-thumb:hover { transform: scale(1.2); }
  .FS-Range::-moz-range-thumb {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: #fafafa;
    border: 1px solid #09090b;
    cursor: pointer;
  }
  .FS-LayerRow {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 6px;
    background: #1a1a1f;
    border: 1px solid #242429;
    cursor: pointer;
    margin-bottom: 5px;
  }
  .FS-LayerRow.active {
    background: #272730;
    border-color: #52525b;
  }
  .FS-BusyOverlay {
    position: absolute;
    inset: 0;
    background: rgba(12, 12, 14, 0.84);
    backdrop-filter: blur(4px);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    color: #fafafa;
    font-size: 13px;
    font-weight: 500;
    z-index: 40;
  }
`;

export default class FramioStudioModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    this.file = this.attrs.file;
    this.onSave = this.attrs.onSave;

    this.engine = new StudioEngine();
    this.colorSettings = { ...DEFAULT_COLOR_SETTINGS };
    this.activePreset = 'original';
    this.inspectorTab = 'adjust'; // 'adjust' | 'layers' | 'enhance'
    this.tool = 'select_brush';   // 'select_brush' | 'select_rect' | 'crop' | 'brush' | 'censor' | 'text'

    this.brushSize = 36;
    this.brushColor = '#ffffff';
    this.censorMode = 'mosaic'; // 'mosaic' | 'blur'
    this.maskBrushErase = true; // true = siyah (gizle), false = beyaz (aç)
    this.textInput = '';

    this.cropAspect = 'free'; // 'free' | '16:9' | '4:3' | '1:1' | '4:5'
    this.straightenDeg = 0;
    this.cropRect = null; // { x, y, w, h } in preview coords

    this.aiPrompt = '';
    this.hasSelection = false;
    this.showOriginal = false;
    this.isBusy = true;
    this.busyText = 'Fotoğraf yükleniyor…';
    this.isSaving = false;

    this.mainCanvas = null;
    this.overlayCanvas = null;
    this.histCanvas = null;
    this._drawing = false;
    this._startPt = null;
    this._renderTimer = null;
  }

  className() {
    return 'FramioStudioModal Modal--large';
  }

  title() {
    return 'Framio Studio';
  }

  async oncreate(vnode) {
    super.oncreate(vnode);
    try {
      await this.engine.loadFile(this.file);
      this.isBusy = false;
      this.busyText = '';
      m.redraw();
      setTimeout(() => this.renderCanvas(), 20);
    } catch (err) {
      this.isBusy = false;
      app.alerts.show({ type: 'error' }, 'Fotoğraf yüklenemedi: ' + err.message);
      m.redraw();
    }
  }

  scheduleRender() {
    clearTimeout(this._renderTimer);
    this._renderTimer = setTimeout(() => this.renderCanvas(), 30);
  }

  renderCanvas() {
    if (!this.mainCanvas || !this.engine.layers.length) return;
    this.engine.composite(this.mainCanvas, this.colorSettings, this.showOriginal, 1280);

    if (this.overlayCanvas) {
      if (this.overlayCanvas.width !== this.mainCanvas.width || this.overlayCanvas.height !== this.mainCanvas.height) {
        this.overlayCanvas.width = this.mainCanvas.width;
        this.overlayCanvas.height = this.mainCanvas.height;
      }
    }

    if (this.histCanvas && this.inspectorTab === 'adjust') {
      drawRgbHistogram(this.mainCanvas, this.histCanvas);
    }
  }

  clearOverlay() {
    if (!this.overlayCanvas) return;
    this.overlayCanvas.getContext('2d').clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    this.hasSelection = false;
    this.cropRect = null;
  }

  getPoint(e) {
    const rect = this.overlayCanvas.getBoundingClientRect();
    const sx = this.overlayCanvas.width / rect.width;
    const sy = this.overlayCanvas.height / rect.height;
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: (cx - rect.left) * sx, y: (cy - rect.top) * sy, scale: (sx + sy) / 2 };
  }

  toEngineCoords(pt) {
    const rx = this.engine.width / this.mainCanvas.width;
    const ry = this.engine.height / this.mainCanvas.height;
    return { x: pt.x * rx, y: pt.y * ry, scale: (rx + ry) / 2 };
  }

  onPointerDown(e) {
    if (this.isBusy || !this.overlayCanvas) return;
    e.preventDefault();
    const pt = this.getPoint(e);
    this._drawing = true;
    this._startPt = pt;

    if (this.tool === 'select_brush') {
      const ctx = this.overlayCanvas.getContext('2d');
      ctx.fillStyle = 'rgba(129, 140, 248, 0.55)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, (this.brushSize * pt.scale) / 2, 0, Math.PI * 2);
      ctx.fill();
      this.hasSelection = true;
    } else if (this.tool === 'brush' || this.tool === 'censor') {
      this.engine.snapshot();
      this.applyDirectToolDot(pt);
    }
  }

  onPointerMove(e) {
    if (!this._drawing || !this.overlayCanvas) return;
    e.preventDefault();
    const pt = this.getPoint(e);

    if (this.tool === 'select_brush') {
      const ctx = this.overlayCanvas.getContext('2d');
      ctx.fillStyle = 'rgba(129, 140, 248, 0.55)';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, (this.brushSize * pt.scale) / 2, 0, Math.PI * 2);
      ctx.fill();
      this.hasSelection = true;
    } else if (this.tool === 'select_rect' || this.tool === 'crop') {
      const ctx = this.overlayCanvas.getContext('2d');
      ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
      let x = Math.min(this._startPt.x, pt.x);
      let y = Math.min(this._startPt.y, pt.y);
      let w = Math.abs(pt.x - this._startPt.x);
      let h = Math.abs(pt.y - this._startPt.y);

      if (this.tool === 'crop' && this.cropAspect !== 'free') {
        const [aw, ah] = this.cropAspect.split(':').map(Number);
        h = w * (ah / aw);
      }

      if (this.tool === 'crop') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.fillRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
        ctx.clearRect(x, y, w, h);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = Math.max(2, 2 * pt.scale);
        ctx.strokeRect(x, y, w, h);
        this.cropRect = { x, y, w, h };
      } else {
        ctx.fillStyle = 'rgba(129, 140, 248, 0.45)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = '#a5b4fc';
        ctx.lineWidth = Math.max(2, 2 * pt.scale);
        ctx.strokeRect(x, y, w, h);
        this.hasSelection = w > 5 && h > 5;
      }
    } else if (this.tool === 'brush' || this.tool === 'censor') {
      this.applyDirectToolDot(pt);
    }
  }

  onPointerUp() {
    if (!this._drawing) return;
    this._drawing = false;
    this._startPt = null;
    m.redraw();
  }

  applyDirectToolDot(pt) {
    const ep = this.toEngineCoords(pt);
    const radius = (this.brushSize * pt.scale * ep.scale) / 2;

    if (this.tool === 'censor') {
      this.engine.applyCensorDot(ep.x, ep.y, radius, this.censorMode);
      this.renderCanvas();
      return;
    }

    const layer = this.engine.getActiveLayer();
    if (!layer) return;

    if (this.engine.editingMask) {
      this.engine.ensureMask(layer);
      const mctx = layer.maskCanvas.getContext('2d');
      mctx.fillStyle = this.maskBrushErase ? '#000000' : '#ffffff';
      mctx.beginPath();
      mctx.arc(ep.x, ep.y, radius, 0, Math.PI * 2);
      mctx.fill();
    } else {
      const ctx = layer.canvas.getContext('2d');
      ctx.fillStyle = this.brushColor;
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    this.renderCanvas();
  }

  applyCropAction() {
    let engCrop = null;
    if (this.cropRect && this.cropRect.w > 8 && this.cropRect.h > 8) {
      const rx = this.engine.width / this.mainCanvas.width;
      const ry = this.engine.height / this.mainCanvas.height;
      engCrop = {
        x: this.cropRect.x * rx,
        y: this.cropRect.y * ry,
        w: this.cropRect.w * rx,
        h: this.cropRect.h * ry,
      };
    }
    this.engine.applyTransform({ cropRect: engCrop, straightenDeg: this.straightenDeg });
    this.straightenDeg = 0;
    this.clearOverlay();
    this.renderCanvas();
    m.redraw();
  }

  exportBinaryMaskDataUrl() {
    const w = this.overlayCanvas.width;
    const h = this.overlayCanvas.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const octx = out.getContext('2d');
    octx.fillStyle = '#000000';
    octx.fillRect(0, 0, w, h);

    const mData = this.overlayCanvas.getContext('2d').getImageData(0, 0, w, h).data;
    const oImg = octx.getImageData(0, 0, w, h);
    const oData = oImg.data;
    for (let i = 0; i < mData.length; i += 4) {
      if (mData[i + 3] > 20) {
        oData[i] = 255; oData[i + 1] = 255; oData[i + 2] = 255; oData[i + 3] = 255;
      }
    }
    octx.putImageData(oImg, 0, 0);
    return out.toDataURL('image/png');
  }

  runLocalRemove() {
    if (!this.hasSelection || this.isBusy) return;
    this.isBusy = true;
    this.busyText = 'Seçili alan yerel motorla temizleniyor (Ücretsiz)…';
    m.redraw();

    setTimeout(() => {
      try {
        const comp = document.createElement('canvas');
        this.engine.composite(comp, null, false, null);
        const maskFull = document.createElement('canvas');
        maskFull.width = comp.width;
        maskFull.height = comp.height;
        maskFull.getContext('2d').drawImage(this.overlayCanvas, 0, 0, comp.width, comp.height);

        const ctx = comp.getContext('2d');
        const imgData = ctx.getImageData(0, 0, comp.width, comp.height);
        const maskData = maskFull.getContext('2d').getImageData(0, 0, comp.width, comp.height);
        applyLocalInpaint(imgData, maskData);
        ctx.putImageData(imgData, 0, 0);

        const layer = this.engine.addLayer('Nesne Kaldır', 'image');
        layer.canvas.getContext('2d').drawImage(comp, 0, 0);
        this.clearOverlay();
        this.renderCanvas();
        app.alerts.show({ type: 'success' }, 'Seçili alan temizlendi!');
      } catch (err) {
        app.alerts.show({ type: 'error' }, 'Temizleme hatası: ' + err.message);
      } finally {
        this.isBusy = false;
        this.busyText = '';
        m.redraw();
      }
    }, 30);
  }

  async runAiAction(action) {
    if (this.isBusy) return;
    if ((action === 'remove' || action === 'fill') && !this.hasSelection) {
      app.alerts.show({ type: 'error' }, 'Lütfen önce fotoğraf üzerinde bir alan seçin.');
      return;
    }
    if (action === 'fill' && !this.aiPrompt.trim()) {
      app.alerts.show({ type: 'error' }, 'Üretken Dolgu için kısa bir açıklama yazın.');
      return;
    }

    const topazEnabled = !!(app.forum && app.forum.attribute('framioTopazEnabled'));
    if (!topazEnabled && action.startsWith('topaz_')) {
      this.isBusy = true;
      this.busyText = 'Ücretsiz yerel iyileştirme uygulanıyor…';
      m.redraw();
      setTimeout(() => {
        try {
          const comp = document.createElement('canvas');
          this.engine.composite(comp, null, false, null);
          const ctx = comp.getContext('2d');
          const imgData = ctx.getImageData(0, 0, comp.width, comp.height);
          if (action === 'topaz_denoise') applyEdgePreservingDenoise(imgData, 55);
          else if (action === 'topaz_sharpen') applyUnsharpMask(imgData, 1.0, 2, 5);
          else applyLocalEnhance(imgData);
          ctx.putImageData(imgData, 0, 0);
          const layer = this.engine.addLayer(action === 'topaz_denoise' ? 'Denoise' : action === 'topaz_sharpen' ? 'Unsharp' : 'Enhance', 'image');
          layer.canvas.getContext('2d').drawImage(comp, 0, 0);
          this.renderCanvas();
          app.alerts.show({ type: 'success' }, 'Görüntü iyileştirme uygulandı!');
        } catch (err) {
          app.alerts.show({ type: 'error' }, err.message);
        } finally {
          this.isBusy = false;
          this.busyText = '';
          m.redraw();
        }
      }, 30);
      return;
    }

    this.isBusy = true;
    this.busyText = action === 'fill' ? 'Üretken Dolgu oluşturuluyor…' : 'AI işlemi uygulanıyor…';
    m.redraw();

    try {
      let apiUrl = app.forum.attribute('apiUrl');
      if (window.location.protocol === 'https:' && apiUrl.startsWith('http:')) {
        apiUrl = apiUrl.replace(/^http:/, 'https:');
      }
      const res = await app.request({
        method: 'POST',
        url: apiUrl + '/framio-media/ai-edit',
        body: {
          action,
          prompt: this.aiPrompt.trim(),
          image: this.mainCanvas.toDataURL('image/jpeg', 0.92),
          mask: action === 'remove' || action === 'fill' ? this.exportBinaryMaskDataUrl() : '',
        },
      });
      if (res && res.image) {
        await this.engine.applyResultDataUrl(res.image, action === 'fill' ? 'Üretken Dolgu' : 'AI Düzenleme');
        this.clearOverlay();
        this.renderCanvas();
        app.alerts.show({ type: 'success' }, 'AI düzenlemesi yeni katman olarak uygulandı!');
      } else {
        throw new Error((res && res.error) || 'AI yanıtı alınamadı.');
      }
    } catch (err) {
      const msg = (err && err.response && err.response.error) || err.message || 'AI işlemi başarısız oldu.';
      app.alerts.show({ type: 'error' }, msg);
    } finally {
      this.isBusy = false;
      this.busyText = '';
      m.redraw();
    }
  }

  async saveAndClose() {
    if (this.isSaving) return;
    this.isSaving = true;
    this.isBusy = true;
    this.busyText = 'Tam çözünürlükte kaydediliyor (EXIF korunuyor)…';
    m.redraw();

    try {
      const mime = this.file && this.file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      const editedFile = await this.engine.exportFile(this.file && this.file.name, mime, this.colorSettings);
      if (typeof this.onSave === 'function') this.onSave(editedFile);
      this.hide();
    } catch (err) {
      app.alerts.show({ type: 'error' }, 'Kaydetme hatası: ' + err.message);
      this.isSaving = false;
      this.isBusy = false;
      m.redraw();
    }
  }

  renderSlider(label, key, min = -100, max = 100) {
    const val = this.colorSettings[key];
    return (
      <div className="FS-SliderRow">
        <div className="FS-SliderHead">
          <span>{label}</span>
          <span className="FS-SliderVal">{val > 0 && min < 0 ? '+' + val : val}</span>
        </div>
        <input
          className="FS-Range"
          type="range"
          min={min}
          max={max}
          value={val}
          oninput={(e) => {
            this.colorSettings[key] = Number(e.target.value);
            this.activePreset = 'custom';
            this.scheduleRender();
          }}
        />
      </div>
    );
  }

  content() {
    const activeLayer = this.engine.getActiveLayer();
    const topazEnabled = !!(app.forum && app.forum.attribute('framioTopazEnabled'));
    const provider = (app.forum && app.forum.attribute('framioAiEditProvider')) || 'gemini';

    return (
      <div className="FS-Root">
        <style>{STUDIO_CSS}</style>

        {/* ÜST ÇUBUK */}
        <div className="FS-TopBar">
          <div className="FS-Brand">
            <i className="fas fa-magic" style={{ color: '#818cf8' }}></i>
            <span>Framio Studio</span>
            {this.engine.width > 0 && (
              <span className="FS-DimBadge">{this.engine.width} × {this.engine.height}</span>
            )}
          </div>

          <div className="FS-TopMid">
            <button
              type="button"
              className="FS-IconBtn"
              disabled={!this.engine.undoStack.length}
              onclick={() => { if (this.engine.undo()) { this.renderCanvas(); m.redraw(); } }}
            >
              <i className="fas fa-undo"></i> Geri Al
            </button>
            <button
              type="button"
              className="FS-IconBtn"
              disabled={!this.engine.redoStack.length}
              onclick={() => { if (this.engine.redo()) { this.renderCanvas(); m.redraw(); } }}
            >
              <i className="fas fa-redo"></i> İleri Al
            </button>
            <button
              type="button"
              className={'FS-IconBtn' + (this.showOriginal ? ' active' : '')}
              onclick={() => { this.showOriginal = !this.showOriginal; this.renderCanvas(); }}
            >
              <i className="fas fa-columns"></i> {this.showOriginal ? 'Sonra' : 'Önce'}
            </button>
          </div>

          <div style={{ display: 'flex', gap: '6px' }}>
            <Button
              className="Button FS-CancelBtn"
              disabled={this.isSaving}
              onclick={() => this.hide()}
            >
              İptal
            </Button>
            <Button
              className="Button FS-ApplyBtn"
              icon="fas fa-check"
              loading={this.isSaving}
              onclick={() => this.saveAndClose()}
            >
              Uygula
            </Button>
          </div>
        </div>

        {/* ANA GÖVDE */}
        <div className="FS-Body">
          {/* SOL ARAÇ ÇUBUĞU */}
          <div className="FS-ToolRail">
            <button type="button" className={'FS-ToolItem' + (this.tool === 'select_brush' ? ' active' : '')} onclick={() => { this.tool = 'select_brush'; }} title="Fırça Seçim (AI Kaldır / Dolgu)">
              <i className="fas fa-highlighter"></i>
              <span>Seç</span>
            </button>
            <button type="button" className={'FS-ToolItem' + (this.tool === 'select_rect' ? ' active' : '')} onclick={() => { this.tool = 'select_rect'; }} title="Dikdörtgen Seçim">
              <i className="fas fa-vector-square"></i>
              <span>Alan</span>
            </button>
            <button type="button" className={'FS-ToolItem' + (this.tool === 'crop' ? ' active' : '')} onclick={() => { this.tool = 'crop'; this.clearOverlay(); }} title="Kırp & Döndür">
              <i className="fas fa-crop-alt"></i>
              <span>Kırp</span>
            </button>
            <button type="button" className={'FS-ToolItem' + (this.tool === 'brush' ? ' active' : '')} onclick={() => { this.tool = 'brush'; this.clearOverlay(); }} title="Fırça / Maske Boyama">
              <i className="fas fa-paint-brush"></i>
              <span>Fırça</span>
            </button>
            <button type="button" className={'FS-ToolItem' + (this.tool === 'censor' ? ' active' : '')} onclick={() => { this.tool = 'censor'; this.clearOverlay(); }} title="Plaka / Yüz Sansür">
              <i className="fas fa-chess-board"></i>
              <span>Sansür</span>
            </button>
            <button type="button" className={'FS-ToolItem' + (this.tool === 'text' ? ' active' : '')} onclick={() => { this.tool = 'text'; this.clearOverlay(); }} title="Metin Katmanı Ekle">
              <i className="fas fa-font"></i>
              <span>Metin</span>
            </button>
          </div>

          {/* ORTA TUVAL */}
          <div className="FS-Stage">
            {/* ARAÇ SEÇENEKLERİ ÜST ŞERİDİ */}
            <div className="FS-ToolOptionsBar">
              {(this.tool === 'select_brush' || this.tool === 'brush' || this.tool === 'censor') && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', margin: 0 }}>
                  <span>Boyut: {this.brushSize}px</span>
                  <input type="range" min="8" max="120" value={this.brushSize} oninput={(e) => { this.brushSize = Number(e.target.value); }} />
                </label>
              )}

              {this.tool === 'brush' && !this.engine.editingMask && (
                <input type="color" value={this.brushColor} oninput={(e) => { this.brushColor = e.target.value; }} style={{ width: '28px', height: '24px', border: 'none', background: 'none' }} />
              )}

              {this.tool === 'brush' && this.engine.editingMask && (
                <button type="button" className="FS-IconBtn active" onclick={() => { this.maskBrushErase = !this.maskBrushErase; }}>
                  {this.maskBrushErase ? 'Maske: Gizle (Siyah)' : 'Maske: Göster (Beyaz)'}
                </button>
              )}

              {this.tool === 'censor' && (
                <select className="FormControl" style={{ width: 'auto', padding: '2px 8px', height: '28px', fontSize: '12px' }} value={this.censorMode} onchange={(e) => { this.censorMode = e.target.value; }}>
                  <option value="mosaic">Mozaik (Plaka)</option>
                  <option value="blur">Yumuşak Blur</option>
                </select>
              )}

              {this.tool === 'crop' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  {['free', '16:9', '4:3', '1:1', '4:5'].map((r) => (
                    <button type="button" className={'FS-IconBtn' + (this.cropAspect === r ? ' active' : '')} onclick={() => { this.cropAspect = r; }}>
                      {r === 'free' ? 'Serbest' : r}
                    </button>
                  ))}
                  <button type="button" className="FS-IconBtn" onclick={() => { this.engine.applyTransform({ rotate90: -90 }); this.renderCanvas(); m.redraw(); }} title="90° Sola"><i className="fas fa-undo"></i></button>
                  <button type="button" className="FS-IconBtn" onclick={() => { this.engine.applyTransform({ rotate90: 90 }); this.renderCanvas(); m.redraw(); }} title="90° Sağa"><i className="fas fa-redo"></i></button>
                  <button type="button" className="FS-IconBtn" onclick={() => { this.engine.applyTransform({ flipH: true }); this.renderCanvas(); m.redraw(); }} title="Yatay Çevir"><i className="fas fa-arrows-alt-h"></i></button>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '4px', margin: 0 }}>
                    <span>Ufuk: {this.straightenDeg}°</span>
                    <input type="range" min="-15" max="15" step="0.5" value={this.straightenDeg} oninput={(e) => { this.straightenDeg = Number(e.target.value); }} style={{ width: '75px' }} />
                  </label>
                  <Button className="Button Button--primary" onclick={() => this.applyCropAction()} style={{ padding: '4px 10px', fontSize: '12px' }}>Uygula</Button>
                </div>
              )}

              {this.tool === 'text' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <input className="FS-PromptInput" style={{ width: '180px' }} placeholder="Metin yazın..." value={this.textInput} oninput={(e) => { this.textInput = e.target.value; }} />
                  <input type="color" value={this.brushColor} oninput={(e) => { this.brushColor = e.target.value; }} style={{ width: '28px', height: '24px', border: 'none', background: 'none' }} />
                  <Button className="Button Button--primary" onclick={() => { this.engine.addTextToNewLayer(this.textInput, this.brushColor); this.textInput = ''; this.renderCanvas(); m.redraw(); }} style={{ padding: '4px 10px', fontSize: '12px' }}>Ekle</Button>
                </div>
              )}

              {this.hasSelection && (
                <button type="button" className="FS-IconBtn" onclick={() => { this.clearOverlay(); m.redraw(); }}>
                  <i className="fas fa-times"></i> Seçimi Temizle
                </button>
              )}
            </div>

            {/* TUVAL KUTUSU */}
            <div className="FS-CanvasBox">
              <canvas
                className="FS-MainCanvas"
                oncreate={(v) => { this.mainCanvas = v.dom; }}
              />
              <canvas
                className="FS-OverlayCanvas"
                oncreate={(v) => { this.overlayCanvas = v.dom; }}
                onmousedown={(e) => this.onPointerDown(e)}
                onmousemove={(e) => this.onPointerMove(e)}
                onmouseup={() => this.onPointerUp()}
                onmouseleave={() => this.onPointerUp()}
                ontouchstart={(e) => this.onPointerDown(e)}
                ontouchmove={(e) => this.onPointerMove(e)}
                ontouchend={() => this.onPointerUp()}
              />
            </div>

            {/* PHOTOSHOP TARZI YÜZEN AI ÇUBUĞU */}
            {this.hasSelection && !this.isBusy && app.forum.attribute('framioAiEditEnabled') !== false && (
              <div className="FS-AiTaskBar">
                <Button className="Button FS-CancelBtn" icon="fas fa-eraser" onclick={() => this.runAiAction('remove')}>
                  AI Kaldır
                </Button>
                <input
                  type="text"
                  className="FS-PromptInput"
                  placeholder="Üretken Dolgu: ne oluşturulsun?"
                  value={this.aiPrompt}
                  oninput={(e) => { this.aiPrompt = e.target.value; }}
                  onkeydown={(e) => { if (e.key === 'Enter') this.runAiAction('fill'); }}
                />
                <Button className="Button FS-ApplyBtn" icon="fas fa-magic" onclick={() => this.runAiAction('fill')}>
                  Üretken Dolgu
                </Button>
              </div>
            )}

            {this.isBusy && (
              <div className="FS-BusyOverlay">
                <i className="fas fa-circle-notch fa-spin fa-2x" style={{ color: '#818cf8' }}></i>
                <span>{this.busyText}</span>
              </div>
            )}
          </div>

          {/* SAĞ DENETÇİ */}
          <div className="FS-Inspector">
            <div className="FS-InspectorTabs">
              <button type="button" className={'FS-InspectorTab' + (this.inspectorTab === 'adjust' ? ' active' : '')} onclick={() => { this.inspectorTab = 'adjust'; setTimeout(() => this.renderCanvas(), 20); }}>
                🎚️ Ayarlar
              </button>
              <button type="button" className={'FS-InspectorTab' + (this.inspectorTab === 'layers' ? ' active' : '')} onclick={() => { this.inspectorTab = 'layers'; }}>
                📑 Katman ({this.engine.layers.length})
              </button>
              <button type="button" className={'FS-InspectorTab' + (this.inspectorTab === 'enhance' ? ' active' : '')} onclick={() => { this.inspectorTab = 'enhance'; }}>
                ✨ İyileştir
              </button>
            </div>

            <div className="FS-InspectorBody">
              {this.inspectorTab === 'adjust' && (
                <div>
                  <div className="FS-GroupTitle"><i className="fas fa-chart-area" style={{ color: '#818cf8' }}></i> Canlı RGB Histogram</div>
                  <canvas
                    className="FS-HistCanvas"
                    width="280"
                    height="68"
                    oncreate={(v) => { this.histCanvas = v.dom; if (this.mainCanvas) drawRgbHistogram(this.mainCanvas, this.histCanvas); }}
                  />

                  <div className="FS-GroupTitle" style={{ marginTop: '12px' }}><i className="fas fa-swatchbook" style={{ color: '#818cf8' }}></i> Presetler</div>
                  <div className="FS-Presets">
                    {STUDIO_PRESETS.map((p) => (
                      <button
                        type="button"
                        className={'FS-PresetBtn' + (this.activePreset === p.id ? ' active' : '')}
                        onclick={() => { this.colorSettings = { ...p.values }; this.activePreset = p.id; this.renderCanvas(); }}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div className="FS-GroupTitle" style={{ marginTop: '14px' }}><i className="fas fa-sun" style={{ color: '#fbbf24' }}></i> Işık</div>
                  {this.renderSlider('Pozlama', 'exposure')}
                  {this.renderSlider('Kontrast', 'contrast')}
                  {this.renderSlider('Parlak Alanlar', 'highlights')}
                  {this.renderSlider('Gölgeler', 'shadows')}

                  <div className="FS-GroupTitle" style={{ marginTop: '14px' }}><i className="fas fa-palette" style={{ color: '#f472b6' }}></i> Renk</div>
                  {this.renderSlider('Sıcaklık', 'warmth')}
                  {this.renderSlider('Ton (Tint)', 'tint')}
                  {this.renderSlider('Canlılık (Vibrance)', 'vibrance')}
                  {this.renderSlider('Doygunluk', 'saturation')}

                  <div className="FS-GroupTitle" style={{ marginTop: '14px' }}><i className="fas fa-tint" style={{ color: '#38bdf8' }}></i> HSL Renk Kanalları</div>
                  {this.renderSlider('Kırmızı', 'hslRed')}
                  {this.renderSlider('Sarı', 'hslYellow')}
                  {this.renderSlider('Yeşil', 'hslGreen')}
                  {this.renderSlider('Mavi (Gökyüzü)', 'hslBlue')}

                  <div className="FS-GroupTitle" style={{ marginTop: '14px' }}><i className="fas fa-sliders-h" style={{ color: '#34d399' }}></i> Detay & Efekt</div>
                  {this.renderSlider('Akıllı Keskinleştirme (Unsharp)', 'sharpen', 0, 100)}
                  {this.renderSlider('Gürültü Azaltma (Denoise)', 'denoise', 0, 100)}
                  {this.renderSlider('Vinyet', 'vignette', 0, 100)}
                </div>
              )}

              {this.inspectorTab === 'layers' && (
                <div>
                  <div style={{ display: 'flex', gap: '6px', marginBottom: '12px' }}>
                    <button type="button" className="FS-IconBtn" style={{ flex: 1, justifyContent: 'center' }} onclick={() => { this.engine.addLayer(); this.renderCanvas(); m.redraw(); }}>
                      <i className="fas fa-plus"></i> Yeni Katman
                    </button>
                    {activeLayer && (
                      <button
                        type="button"
                        className={'FS-IconBtn' + (this.engine.editingMask ? ' active' : '')}
                        onclick={() => {
                          this.engine.ensureMask(activeLayer);
                          this.engine.editingMask = !this.engine.editingMask;
                          if (this.engine.editingMask) this.tool = 'brush';
                          this.renderCanvas();
                          m.redraw();
                        }}
                      >
                        <i className="fas fa-mask"></i> {this.engine.editingMask ? 'Maskeden Çık' : 'Maske'}
                      </button>
                    )}
                  </div>

                  {activeLayer && (
                    <div style={{ background: 'rgba(255,255,255,0.03)', padding: '10px', borderRadius: '8px', marginBottom: '12px' }}>
                      <div className="FS-SliderRow">
                        <div className="FS-SliderHead">
                          <span>Opaklık</span>
                          <span className="FS-SliderVal">{Math.round(activeLayer.opacity * 100)}%</span>
                        </div>
                        <input
                          className="FS-Range"
                          type="range"
                          min="0"
                          max="100"
                          value={Math.round(activeLayer.opacity * 100)}
                          oninput={(e) => { activeLayer.opacity = Number(e.target.value) / 100; this.renderCanvas(); }}
                        />
                      </div>
                      <label style={{ fontSize: '11.5px', color: '#94a3b8', display: 'block', marginBottom: '4px' }}>Karışım Modu</label>
                      <select
                        className="FormControl"
                        style={{ height: '30px', padding: '2px 8px', fontSize: '12px' }}
                        value={activeLayer.blendMode}
                        onchange={(e) => { activeLayer.blendMode = e.target.value; this.renderCanvas(); }}
                      >
                        <option value="source-over">Normal</option>
                        <option value="multiply">Multiply (Çarp)</option>
                        <option value="screen">Screen (Ekran)</option>
                        <option value="overlay">Overlay (Kapla)</option>
                        <option value="soft-light">Soft Light (Yumuşak Işık)</option>
                      </select>
                    </div>
                  )}

                  {this.engine.layers.slice().reverse().map((layer) => (
                    <div
                      className={'FS-LayerRow' + (layer.id === this.engine.activeLayerId ? ' active' : '')}
                      onclick={() => { this.engine.activeLayerId = layer.id; this.engine.editingMask = false; }}
                    >
                      <button
                        type="button"
                        className="FS-IconBtn"
                        style={{ height: '24px', padding: '0 6px' }}
                        onclick={(e) => { e.stopPropagation(); layer.visible = !layer.visible; this.renderCanvas(); }}
                      >
                        <i className={layer.visible ? 'fas fa-eye' : 'fas fa-eye-slash'}></i>
                      </button>
                      <span style={{ flex: 1, fontSize: '12.5px', fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {layer.name} {layer.maskEnabled ? '🎭' : ''}
                      </span>
                      {this.engine.layers.length > 1 && (
                        <button
                          type="button"
                          className="FS-IconBtn"
                          style={{ height: '24px', padding: '0 6px', color: '#f87171' }}
                          onclick={(e) => { e.stopPropagation(); this.engine.deleteLayer(layer.id); this.renderCanvas(); }}
                        >
                          <i className="fas fa-trash"></i>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {this.inspectorTab === 'enhance' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="FS-GroupTitle">
                    {topazEnabled ? 'Topaz Labs API (Bulut)' : 'Akıllı İyileştirme (Ücretsiz)'}
                  </div>
                  <button type="button" className="FS-IconBtn" style={{ height: '38px', justifyContent: 'flex-start' }} onclick={() => this.runAiAction('topaz_enhance')}>
                    <i className="fas fa-sparkles" style={{ color: '#38bdf8' }}></i> Netleştir (Enhance)
                  </button>
                  <button type="button" className="FS-IconBtn" style={{ height: '38px', justifyContent: 'flex-start' }} onclick={() => this.runAiAction('topaz_denoise')}>
                    <i className="fas fa-moon" style={{ color: '#a78bfa' }}></i> Gürültü Gider (Bilateral Denoise)
                  </button>
                  <button type="button" className="FS-IconBtn" style={{ height: '38px', justifyContent: 'flex-start' }} onclick={() => this.runAiAction('topaz_sharpen')}>
                    <i className="fas fa-crosshairs" style={{ color: '#34d399' }}></i> Keskinleştir (Unsharp Mask)
                  </button>

                  <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '8px', lineHeight: '1.5', padding: '10px', background: 'rgba(255,255,255,0.03)', borderRadius: '8px' }}>
                    <div><strong>Üretken Dolgu Motoru:</strong> {provider.toUpperCase()}</div>
                    <div style={{ marginTop: '4px' }}>Soldaki <strong>Seç</strong> veya <strong>Alan</strong> aracıyla fotoğraf üzerinde bir bölge seçip alttaki çubuktan <strong>Kaldır (Ücretsiz)</strong> veya <strong>Üretken Dolgu</strong> kullanabilirsiniz.</div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
}
