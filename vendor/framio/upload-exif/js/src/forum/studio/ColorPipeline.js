import { applyUnsharpMask, applyEdgePreservingDenoise } from '../utils/imageEnhancer';

export const DEFAULT_COLOR_SETTINGS = {
  exposure: 0,      // -100..100
  contrast: 0,      // -100..100
  highlights: 0,    // -100..100
  shadows: 0,       // -100..100
  warmth: 0,        // -100..100
  tint: 0,          // -100..100
  saturation: 0,    // -100..100
  vibrance: 0,      // -100..100
  // HSL Kanalları (Doygunluk)
  hslRed: 0,        // -100..100
  hslYellow: 0,     // -100..100
  hslGreen: 0,      // -100..100
  hslBlue: 0,       // -100..100
  // Detay
  sharpen: 0,       // 0..100 (Unsharp Mask)
  denoise: 0,       // 0..100 (Bilateral Denoise)
  vignette: 0,      // 0..100
};

export const STUDIO_PRESETS = [
  { id: 'original', label: 'Orijinal', values: { ...DEFAULT_COLOR_SETTINGS } },
  {
    id: 'vivid_transit',
    label: 'Canlı Ulaşım',
    values: { ...DEFAULT_COLOR_SETTINGS, contrast: 18, highlights: -12, shadows: 16, saturation: 14, vibrance: 22, hslBlue: 18, sharpen: 32 },
  },
  {
    id: 'cinematic',
    label: 'Sinematik',
    values: { ...DEFAULT_COLOR_SETTINGS, exposure: -4, contrast: 24, highlights: -20, shadows: 12, warmth: 14, saturation: -8, vignette: 26, sharpen: 18 },
  },
  {
    id: 'night_clean',
    label: 'Gece Net',
    values: { ...DEFAULT_COLOR_SETTINGS, exposure: 14, contrast: 12, shadows: 34, highlights: -18, denoise: 52, sharpen: 28 },
  },
  {
    id: 'archive',
    label: 'Arşiv / Nostalji',
    values: { ...DEFAULT_COLOR_SETTINGS, contrast: 10, warmth: 26, saturation: -24, vignette: 34, sharpen: 14 },
  },
  {
    id: 'bw',
    label: 'Siyah-Beyaz',
    values: { ...DEFAULT_COLOR_SETTINGS, contrast: 28, shadows: 10, saturation: -100, sharpen: 28, vignette: 20 },
  },
];

export function hasColorChanges(s) {
  for (const key of Object.keys(DEFAULT_COLOR_SETTINGS)) {
    if (s[key] !== DEFAULT_COLOR_SETTINGS[key]) return true;
  }
  return false;
}

/**
 * LightCraft tarzı renk/ışık/HSL/detay işleme boru hattı.
 */
export function applyColorPipeline(imageData, s) {
  if (!hasColorChanges(s)) return imageData;

  const data = imageData.data;
  const w = imageData.width;
  const h = imageData.height;

  // 1. Kenar koruyucu gürültü azaltma
  if (s.denoise > 0) {
    applyEdgePreservingDenoise(imageData, s.denoise);
  }

  // 2. Işık, Renk & HSL Kanalları
  const expMul = Math.pow(2, s.exposure / 65);
  const contrastFactor = (259 * (s.contrast * 1.5 + 255)) / (255 * (259 - s.contrast * 1.5));
  const satFactor = 1 + s.saturation / 100;
  const vibFactor = s.vibrance / 100;
  const warmR = s.warmth * 0.45;
  const warmB = -s.warmth * 0.45;
  const tintG = -s.tint * 0.35;
  const shadowsAmt = s.shadows / 100;
  const highlightsAmt = s.highlights / 100;
  const hasHsl = s.hslRed !== 0 || s.hslYellow !== 0 || s.hslGreen !== 0 || s.hslBlue !== 0;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (s.exposure !== 0) {
      r *= expMul; g *= expMul; b *= expMul;
    }

    if (s.shadows !== 0 || s.highlights !== 0) {
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (s.shadows !== 0) {
        const sw = Math.pow(1 - Math.min(1, lum), 2);
        const delta = shadowsAmt * 70 * sw;
        r += delta; g += delta; b += delta;
      }
      if (s.highlights !== 0) {
        const hw = Math.pow(Math.max(0, lum), 2);
        const delta = highlightsAmt * 70 * hw;
        r += delta; g += delta; b += delta;
      }
    }

    if (s.contrast !== 0) {
      r = contrastFactor * (r - 128) + 128;
      g = contrastFactor * (g - 128) + 128;
      b = contrastFactor * (b - 128) + 128;
    }

    if (s.warmth !== 0) {
      r += warmR;
      b += warmB;
    }

    if (s.tint !== 0) {
      g += tintG;
    }

    // HSL Kanal Doygunluğu
    if (hasHsl) {
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const d = maxC - minC;
      if (d > 8) {
        let hue = 0;
        if (maxC === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60;
        else if (maxC === g) hue = ((b - r) / d + 2) * 60;
        else hue = ((r - g) / d + 4) * 60;

        let boost = 0;
        if (s.hslRed !== 0 && (hue < 35 || hue > 325)) boost = s.hslRed / 100;
        else if (s.hslYellow !== 0 && hue >= 35 && hue < 85) boost = s.hslYellow / 100;
        else if (s.hslGreen !== 0 && hue >= 85 && hue < 170) boost = s.hslGreen / 100;
        else if (s.hslBlue !== 0 && hue >= 170 && hue <= 265) boost = s.hslBlue / 100;

        if (boost !== 0) {
          const gray = 0.299 * r + 0.587 * g + 0.114 * b;
          const f = 1 + boost * 0.85;
          r = gray + (r - gray) * f;
          g = gray + (g - gray) * f;
          b = gray + (b - gray) * f;
        }
      }
    }

    if (s.saturation !== 0 || s.vibrance !== 0) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      let sat = satFactor;
      if (s.vibrance !== 0) {
        const maxC = Math.max(r, g, b);
        const avgC = (r + g + b) / 3;
        const amt = (Math.abs(maxC - avgC) * 2) / 255;
        sat += vibFactor * (1 - amt) * 0.8;
      }
      r = gray + (r - gray) * sat;
      g = gray + (g - gray) * sat;
      b = gray + (b - gray) * sat;
    }

    data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }

  // 3. Akıllı Keskinleştirme (Unsharp Mask)
  if (s.sharpen > 0) {
    applyUnsharpMask(imageData, (s.sharpen / 100) * 1.6, 2, 5);
  }

  // 4. Vinyet
  if (s.vignette > 0) {
    const cx = w / 2;
    const cy = h / 2;
    const maxDist = Math.sqrt(cx * cx + cy * cy);
    const strength = (s.vignette / 100) * 0.85;
    for (let y = 0; y < h; y++) {
      const dy = y - cy;
      for (let x = 0; x < w; x++) {
        const dx = x - cx;
        const dist = Math.sqrt(dx * dx + dy * dy) / maxDist;
        const vig = 1 - strength * Math.pow(dist, 2.2);
        const idx = (y * w + x) * 4;
        data[idx] *= vig;
        data[idx + 1] *= vig;
        data[idx + 2] *= vig;
      }
    }
  }

  return imageData;
}

/**
 * Canlı RGB Histogram çizer (LightCraft tarzı).
 */
export function drawRgbHistogram(sourceCanvas, histCanvas) {
  if (!sourceCanvas || !histCanvas) return;
  const ctx = sourceCanvas.getContext('2d');
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  if (!w || !h) return;

  const data = ctx.getImageData(0, 0, w, h).data;
  const rBins = new Uint32Array(256);
  const gBins = new Uint32Array(256);
  const bBins = new Uint32Array(256);

  // Hız için 4 pikselde bir örnekle
  for (let i = 0; i < data.length; i += 16) {
    rBins[data[i]]++;
    gBins[data[i + 1]]++;
    bBins[data[i + 2]]++;
  }

  let maxVal = 1;
  for (let i = 4; i < 252; i++) {
    if (rBins[i] > maxVal) maxVal = rBins[i];
    if (gBins[i] > maxVal) maxVal = gBins[i];
    if (bBins[i] > maxVal) maxVal = bBins[i];
  }

  const hw = histCanvas.width;
  const hh = histCanvas.height;
  const hctx = histCanvas.getContext('2d');
  hctx.clearRect(0, 0, hw, hh);
  hctx.fillStyle = '#111116';
  hctx.fillRect(0, 0, hw, hh);

  const drawChannel = (bins, color) => {
    hctx.beginPath();
    hctx.moveTo(0, hh);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * hw;
      const y = hh - Math.min(1, bins[i] / maxVal) * (hh - 4);
      hctx.lineTo(x, y);
    }
    hctx.lineTo(hw, hh);
    hctx.closePath();
    hctx.fillStyle = color;
    hctx.fill();
  };

  hctx.globalCompositeOperation = 'screen';
  drawChannel(rBins, 'rgba(239, 68, 68, 0.55)');
  drawChannel(gBins, 'rgba(34, 197, 94, 0.55)');
  drawChannel(bBins, 'rgba(59, 130, 246, 0.55)');
  hctx.globalCompositeOperation = 'source-over';
}
