import { applyColorPipeline } from './ColorPipeline';

/**
 * Orijinal JPEG dosyasından ham EXIF (APP1) segmentini çıkarır.
 */
export function extractJpegExifSegment(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;

  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    if (marker === 0xffda || marker === 0xffd9 || (marker & 0xff00) !== 0xff00) break;
    const length = view.getUint16(offset + 2);
    if (length < 2 || offset + 2 + length > view.byteLength) break;

    if (
      marker === 0xffe1 &&
      offset + 10 <= view.byteLength &&
      view.getUint8(offset + 4) === 0x45 &&
      view.getUint8(offset + 5) === 0x78 &&
      view.getUint8(offset + 6) === 0x69 &&
      view.getUint8(offset + 7) === 0x66 &&
      view.getUint8(offset + 8) === 0x00 &&
      view.getUint8(offset + 9) === 0x00
    ) {
      return new Uint8Array(buffer.slice(offset, offset + 2 + length));
    }
    offset += 2 + length;
  }
  return null;
}

/**
 * Düzenlenmiş JPEG ArrayBuffer içine orijinal EXIF (APP1) segmentini geri yazar.
 */
export function injectJpegExifSegment(editedBuffer, exifSegment) {
  if (!exifSegment || !exifSegment.byteLength) return editedBuffer;
  const view = new DataView(editedBuffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return editedBuffer;

  const src = new Uint8Array(editedBuffer);
  const chunks = [src.subarray(0, 2), exifSegment];
  let offset = 2;
  let skippedExisting = false;

  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    if (marker === 0xffda || marker === 0xffd9 || (marker & 0xff00) !== 0xff00) break;
    const length = view.getUint16(offset + 2);
    if (length < 2 || offset + 2 + length > view.byteLength) break;

    if (
      !skippedExisting &&
      marker === 0xffe1 &&
      offset + 10 <= view.byteLength &&
      view.getUint8(offset + 4) === 0x45 &&
      view.getUint8(offset + 5) === 0x78 &&
      view.getUint8(offset + 6) === 0x69 &&
      view.getUint8(offset + 7) === 0x66
    ) {
      if (offset > 2) chunks.push(src.subarray(2, offset));
      chunks.push(src.subarray(offset + 2 + length));
      skippedExisting = true;
      break;
    }
    offset += 2 + length;
  }

  if (!skippedExisting) {
    chunks.push(src.subarray(2));
  }

  const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out.buffer;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function cloneCanvas(src) {
  const c = makeCanvas(src.width, src.height);
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

export default class StudioEngine {
  constructor() {
    this.width = 0;
    this.height = 0;
    this.layers = [];
    this.activeLayerId = null;
    this.editingMask = false;
    this.undoStack = [];
    this.redoStack = [];
    this.exifSegment = null;
    this._originalCanvas = null;
    this._nextId = 1;
  }

  async loadFile(file) {
    const buf = await file.arrayBuffer();
    if (file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name || '')) {
      this.exifSegment = extractJpegExifSegment(buf);
    }

    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = url;
      });

      this.width = img.naturalWidth || img.width;
      this.height = img.naturalHeight || img.height;

      const baseCanvas = makeCanvas(this.width, this.height);
      baseCanvas.getContext('2d').drawImage(img, 0, 0, this.width, this.height);
      this._originalCanvas = cloneCanvas(baseCanvas);

      this.layers = [
        {
          id: 'layer-' + this._nextId++,
          name: 'Arka Plan',
          type: 'image',
          visible: true,
          opacity: 1,
          blendMode: 'source-over',
          canvas: baseCanvas,
          maskCanvas: null,
          maskEnabled: false,
        },
      ];
      this.activeLayerId = this.layers[0].id;
      this.undoStack = [];
      this.redoStack = [];
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  getActiveLayer() {
    return this.layers.find((l) => l.id === this.activeLayerId) || this.layers[0] || null;
  }

  snapshot() {
    const snap = {
      width: this.width,
      height: this.height,
      activeLayerId: this.activeLayerId,
      layers: this.layers.map((l) => ({
        ...l,
        canvas: cloneCanvas(l.canvas),
        maskCanvas: l.maskCanvas ? cloneCanvas(l.maskCanvas) : null,
      })),
    };
    this.undoStack.push(snap);
    if (this.undoStack.length > 12) this.undoStack.shift();
    this.redoStack = [];
  }

  restoreSnapshot(snap) {
    this.width = snap.width;
    this.height = snap.height;
    this.activeLayerId = snap.activeLayerId;
    this.layers = snap.layers.map((l) => ({
      ...l,
      canvas: cloneCanvas(l.canvas),
      maskCanvas: l.maskCanvas ? cloneCanvas(l.maskCanvas) : null,
    }));
  }

  undo() {
    if (!this.undoStack.length) return false;
    const current = {
      width: this.width,
      height: this.height,
      activeLayerId: this.activeLayerId,
      layers: this.layers.map((l) => ({
        ...l,
        canvas: cloneCanvas(l.canvas),
        maskCanvas: l.maskCanvas ? cloneCanvas(l.maskCanvas) : null,
      })),
    };
    this.redoStack.push(current);
    const prev = this.undoStack.pop();
    this.restoreSnapshot(prev);
    return true;
  }

  redo() {
    if (!this.redoStack.length) return false;
    const current = {
      width: this.width,
      height: this.height,
      activeLayerId: this.activeLayerId,
      layers: this.layers.map((l) => ({
        ...l,
        canvas: cloneCanvas(l.canvas),
        maskCanvas: l.maskCanvas ? cloneCanvas(l.maskCanvas) : null,
      })),
    };
    this.undoStack.push(current);
    const next = this.redoStack.pop();
    this.restoreSnapshot(next);
    return true;
  }

  addLayer(name = null, type = 'draw') {
    this.snapshot();
    const id = 'layer-' + this._nextId++;
    const layer = {
      id,
      name: name || `Katman ${this.layers.length}`,
      type,
      visible: true,
      opacity: 1,
      blendMode: 'source-over',
      canvas: makeCanvas(this.width, this.height),
      maskCanvas: null,
      maskEnabled: false,
    };
    this.layers.push(layer);
    this.activeLayerId = id;
    this.editingMask = false;
    return layer;
  }

  deleteLayer(id) {
    if (this.layers.length <= 1) return;
    this.snapshot();
    const idx = this.layers.findIndex((l) => l.id === id);
    if (idx === -1) return;
    this.layers.splice(idx, 1);
    if (this.activeLayerId === id) {
      this.activeLayerId = this.layers[Math.max(0, idx - 1)].id;
    }
  }

  moveLayer(id, delta) {
    const idx = this.layers.findIndex((l) => l.id === id);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= this.layers.length) return;
    this.snapshot();
    const [item] = this.layers.splice(idx, 1);
    this.layers.splice(nextIdx, 0, item);
  }

  ensureMask(layer) {
    if (!layer) return;
    if (!layer.maskCanvas) {
      const m = makeCanvas(this.width, this.height);
      const ctx = m.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, this.width, this.height);
      layer.maskCanvas = m;
    }
    layer.maskEnabled = true;
  }

  addTextToNewLayer(text, color = '#ffffff', fontSize = 48) {
    if (!text || !text.trim()) return;
    const layer = this.addLayer('Metin: ' + text.slice(0, 12), 'text');
    const ctx = layer.canvas.getContext('2d');
    const scaledSize = Math.max(24, Math.round((fontSize / 1000) * Math.max(this.width, this.height)));
    ctx.font = `700 ${scaledSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = Math.max(4, scaledSize * 0.15);
    ctx.fillStyle = color;
    ctx.fillText(text, this.width / 2, this.height / 2);
  }

  /**
   * Plaka / yüz gizleme: mozaik veya bulanıklaştırma fırçası.
   */
  applyCensorDot(x, y, radius, mode = 'mosaic') {
    const layer = this.getActiveLayer();
    if (!layer) return;
    const ctx = layer.canvas.getContext('2d');
    const r = Math.max(8, Math.round(radius));
    const sx = Math.max(0, Math.round(x - r));
    const sy = Math.max(0, Math.round(y - r));
    const sw = Math.min(this.width - sx, r * 2);
    const sh = Math.min(this.height - sy, r * 2);
    if (sw <= 2 || sh <= 2) return;

    const imgData = ctx.getImageData(sx, sy, sw, sh);
    const d = imgData.data;
    const blockSize = mode === 'mosaic' ? Math.max(6, Math.round(r / 3)) : Math.max(4, Math.round(r / 4));

    for (let by = 0; by < sh; by += blockSize) {
      for (let bx = 0; bx < sw; bx += blockSize) {
        const cx = bx + blockSize / 2 - (x - sx);
        const cy = by + blockSize / 2 - (y - sy);
        if (cx * cx + cy * cy > r * r) continue;

        let rr = 0, gg = 0, bb = 0, cnt = 0;
        const yEnd = Math.min(sh, by + blockSize);
        const xEnd = Math.min(sw, bx + blockSize);
        for (let py = by; py < yEnd; py++) {
          for (let px = bx; px < xEnd; px++) {
            const p = (py * sw + px) * 4;
            rr += d[p]; gg += d[p + 1]; bb += d[p + 2]; cnt++;
          }
        }
        if (!cnt) continue;
        rr /= cnt; gg /= cnt; bb /= cnt;
        for (let py = by; py < yEnd; py++) {
          for (let px = bx; px < xEnd; px++) {
            const p = (py * sw + px) * 4;
            d[p] = rr; d[p + 1] = gg; d[p + 2] = bb;
          }
        }
      }
    }
    ctx.putImageData(imgData, sx, sy);
  }

  /**
   * Kırpma, 90° döndürme, çevirme ve ufuk düzeltme işlemini tüm katmanlara uygular.
   */
  applyTransform({ cropRect = null, rotate90 = 0, flipH = false, flipV = false, straightenDeg = 0 }) {
    this.snapshot();

    const transformCanvas = (src) => {
      let cur = src;

      // 1. 90 derece döndürme / çevirme
      if (rotate90 !== 0 || flipH || flipV) {
        const swap = Math.abs(rotate90) % 180 === 90;
        const nw = swap ? cur.height : cur.width;
        const nh = swap ? cur.width : cur.height;
        const c = makeCanvas(nw, nh);
        const ctx = c.getContext('2d');
        ctx.translate(nw / 2, nh / 2);
        if (rotate90) ctx.rotate((rotate90 * Math.PI) / 180);
        ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
        ctx.drawImage(cur, -cur.width / 2, -cur.height / 2);
        cur = c;
      }

      // 2. İnce ufuk düzeltme
      if (straightenDeg && Math.abs(straightenDeg) > 0.05) {
        const rad = (straightenDeg * Math.PI) / 180;
        const scale = 1 + Math.abs(Math.sin(rad)) * 0.6;
        const c = makeCanvas(cur.width, cur.height);
        const ctx = c.getContext('2d');
        ctx.translate(cur.width / 2, cur.height / 2);
        ctx.rotate(rad);
        ctx.scale(scale, scale);
        ctx.drawImage(cur, -cur.width / 2, -cur.height / 2);
        cur = c;
      }

      // 3. Kırpma
      if (cropRect && cropRect.w > 10 && cropRect.h > 10) {
        const rx = Math.max(0, Math.round(cropRect.x));
        const ry = Math.max(0, Math.round(cropRect.y));
        const rw = Math.min(cur.width - rx, Math.round(cropRect.w));
        const rh = Math.min(cur.height - ry, Math.round(cropRect.h));
        if (rw > 10 && rh > 10) {
          const c = makeCanvas(rw, rh);
          c.getContext('2d').drawImage(cur, rx, ry, rw, rh, 0, 0, rw, rh);
          cur = c;
        }
      }

      return cur;
    };

    for (const l of this.layers) {
      l.canvas = transformCanvas(l.canvas);
      if (l.maskCanvas) {
        l.maskCanvas = transformCanvas(l.maskCanvas);
      }
    }
    this.width = this.layers[0].canvas.width;
    this.height = this.layers[0].canvas.height;
  }

  /**
   * Tüm görünür katmanları, maskeleri ve renk boru hattını hedef canvas'a birleştirir.
   */
  composite(targetCanvas, colorSettings, showOriginal = false, maxDim = null) {
    if (!targetCanvas || !this.layers.length) return;

    let outW = this.width;
    let outH = this.height;
    if (maxDim && (outW > maxDim || outH > maxDim)) {
      const ratio = Math.min(maxDim / outW, maxDim / outH);
      outW = Math.max(1, Math.round(outW * ratio));
      outH = Math.max(1, Math.round(outH * ratio));
    }

    targetCanvas.width = outW;
    targetCanvas.height = outH;
    const ctx = targetCanvas.getContext('2d');
    ctx.clearRect(0, 0, outW, outH);

    if (showOriginal && this._originalCanvas) {
      ctx.drawImage(this._originalCanvas, 0, 0, outW, outH);
      return;
    }

    const tmpLayer = makeCanvas(outW, outH);
    const tmpCtx = tmpLayer.getContext('2d');

    for (const l of this.layers) {
      if (!l.visible || l.opacity <= 0) continue;

      ctx.save();
      ctx.globalAlpha = l.opacity;
      ctx.globalCompositeOperation = l.blendMode || 'source-over';

      if (l.maskEnabled && l.maskCanvas) {
        tmpCtx.clearRect(0, 0, outW, outH);
        tmpCtx.globalCompositeOperation = 'source-over';
        tmpCtx.drawImage(l.canvas, 0, 0, outW, outH);
        tmpCtx.globalCompositeOperation = 'destination-in';
        tmpCtx.drawImage(l.maskCanvas, 0, 0, outW, outH);
        ctx.drawImage(tmpLayer, 0, 0);
      } else {
        ctx.drawImage(l.canvas, 0, 0, outW, outH);
      }
      ctx.restore();
    }

    if (colorSettings) {
      const imgData = ctx.getImageData(0, 0, outW, outH);
      applyColorPipeline(imgData, colorSettings);
      ctx.putImageData(imgData, 0, 0);
    }
  }

  /**
   * AI sonucunu (dataUrl) yeni bir üst katman veya aktif katman olarak uygular.
   */
  async applyResultDataUrl(dataUrl, layerName = 'AI Düzenleme') {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = dataUrl;
    });
    const layer = this.addLayer(layerName, 'image');
    layer.canvas.getContext('2d').drawImage(img, 0, 0, this.width, this.height);
  }

  /**
   * Tam çözünürlüklü çıktı oluşturur ve orijinal JPEG EXIF verisini geri yazar.
   */
  async exportFile(originalName, mimeType, colorSettings) {
    const outCanvas = makeCanvas(this.width, this.height);
    this.composite(outCanvas, colorSettings, false, null);

    const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, mimeType, 0.92));
    let buffer = await blob.arrayBuffer();

    if (mimeType === 'image/jpeg' && this.exifSegment) {
      buffer = injectJpegExifSegment(buffer, this.exifSegment);
    }

    return new File([buffer], originalName || 'edited-photo.jpg', {
      type: mimeType,
      lastModified: Date.now(),
    });
  }
}
