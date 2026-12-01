/**
 * Ücretsiz, tarayıcı içi yüksek kaliteli görüntü iyileştirme motoru:
 * - Akıllı Keskinleştirme (Gaussian Unsharp Mask + gürültü eşiği)
 * - Kenar Koruyucu Gürültü Azaltma (Bilateral Filter — araç detaylarını bozmadan ISO kumlanmasını giderir)
 * - Otomatik Netleştirme (Auto-contrast + mikro kontrast + hafif Unsharp Mask)
 */

function boxBlurHorizontal(src, dst, w, h, r) {
  const iarr = 1 / (r + r + 1);
  for (let y = 0; y < h; y++) {
    let ti = y * w;
    let li = ti;
    let ri = ti + r;
    const fvR = src[ti * 4], fvG = src[ti * 4 + 1], fvB = src[ti * 4 + 2];
    const lvR = src[(ti + w - 1) * 4], lvG = src[(ti + w - 1) * 4 + 1], lvB = src[(ti + w - 1) * 4 + 2];
    let valR = (r + 1) * fvR, valG = (r + 1) * fvG, valB = (r + 1) * fvB;

    for (let j = 0; j < r; j++) {
      const idx = (ti + Math.min(j, w - 1)) * 4;
      valR += src[idx]; valG += src[idx + 1]; valB += src[idx + 2];
    }
    for (let j = 0; j <= r; j++) {
      const idx = (Math.min(ri++, ti + w - 1)) * 4;
      valR += src[idx] - fvR; valG += src[idx + 1] - fvG; valB += src[idx + 2] - fvB;
      const out = ti++ * 4;
      dst[out] = valR * iarr; dst[out + 1] = valG * iarr; dst[out + 2] = valB * iarr; dst[out + 3] = src[out + 3];
    }
    for (let j = r + 1; j < w - r; j++) {
      const rIdx = ri++ * 4;
      const lIdx = li++ * 4;
      valR += src[rIdx] - src[lIdx]; valG += src[rIdx + 1] - src[lIdx + 1]; valB += src[rIdx + 2] - src[lIdx + 2];
      const out = ti++ * 4;
      dst[out] = valR * iarr; dst[out + 1] = valG * iarr; dst[out + 2] = valB * iarr; dst[out + 3] = src[out + 3];
    }
    for (let j = w - r; j < w; j++) {
      const lIdx = Math.min(li++, ti + w - 1) * 4;
      valR += lvR - src[lIdx]; valG += lvG - src[lIdx + 1]; valB += lvB - src[lIdx + 2];
      const out = ti++ * 4;
      dst[out] = valR * iarr; dst[out + 1] = valG * iarr; dst[out + 2] = valB * iarr; dst[out + 3] = src[out + 3];
    }
  }
}

function boxBlurVertical(src, dst, w, h, r) {
  const iarr = 1 / (r + r + 1);
  for (let x = 0; x < w; x++) {
    let ti = x;
    let li = ti;
    let ri = ti + r * w;
    const fvR = src[ti * 4], fvG = src[ti * 4 + 1], fvB = src[ti * 4 + 2];
    const lvIdx = (x + w * (h - 1)) * 4;
    const lvR = src[lvIdx], lvG = src[lvIdx + 1], lvB = src[lvIdx + 2];
    let valR = (r + 1) * fvR, valG = (r + 1) * fvG, valB = (r + 1) * fvB;

    for (let j = 0; j < r; j++) {
      const idx = (ti + Math.min(j, h - 1) * w) * 4;
      valR += src[idx]; valG += src[idx + 1]; valB += src[idx + 2];
    }
    for (let j = 0; j <= r; j++) {
      const idx = Math.min(ri, x + w * (h - 1)) * 4;
      ri += w;
      valR += src[idx] - fvR; valG += src[idx + 1] - fvG; valB += src[idx + 2] - fvB;
      const out = ti * 4;
      dst[out] = valR * iarr; dst[out + 1] = valG * iarr; dst[out + 2] = valB * iarr; dst[out + 3] = src[out + 3];
      ti += w;
    }
    for (let j = r + 1; j < h - r; j++) {
      const rIdx = ri * 4;
      const lIdx = li * 4;
      ri += w; li += w;
      valR += src[rIdx] - src[lIdx]; valG += src[rIdx + 1] - src[lIdx + 1]; valB += src[rIdx + 2] - src[lIdx + 2];
      const out = ti * 4;
      dst[out] = valR * iarr; dst[out + 1] = valG * iarr; dst[out + 2] = valB * iarr; dst[out + 3] = src[out + 3];
      ti += w;
    }
    for (let j = h - r; j < h; j++) {
      const lIdx = Math.min(li, x + w * (h - 1)) * 4;
      li += w;
      valR += lvR - src[lIdx]; valG += lvG - src[lIdx + 1]; valB += lvB - src[lIdx + 2];
      const out = ti * 4;
      dst[out] = valR * iarr; dst[out + 1] = valG * iarr; dst[out + 2] = valB * iarr; dst[out + 3] = src[out + 3];
      ti += w;
    }
  }
}

/**
 * Akıllı Keskinleştirme (Unsharp Mask):
 * amount: 0..2.5 (örn. 0.8), radius: 1..4, threshold: 0..30 (gökyüzü/gölge gürültüsünü keskinleştirmez)
 */
export function applyUnsharpMask(imageData, amount = 0.9, radius = 2, threshold = 6) {
  if (amount <= 0) return imageData;
  const w = imageData.width;
  const h = imageData.height;
  const data = imageData.data;
  const r = Math.max(1, Math.min(4, Math.round(radius)));

  const tmp = new Float32Array(data.length);
  const blurred = new Float32Array(data.length);
  const srcF = new Float32Array(data);

  // 2-pass box blur ≈ Gaussian blur
  boxBlurHorizontal(srcF, tmp, w, h, r);
  boxBlurVertical(tmp, blurred, w, h, r);

  for (let i = 0; i < data.length; i += 4) {
    const dr = data[i] - blurred[i];
    const dg = data[i + 1] - blurred[i + 1];
    const db = data[i + 2] - blurred[i + 2];
    const diff = Math.abs(dr) * 0.299 + Math.abs(dg) * 0.587 + Math.abs(db) * 0.114;

    if (diff >= threshold) {
      data[i] = Math.max(0, Math.min(255, data[i] + dr * amount));
      data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + dg * amount));
      data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + db * amount));
    }
  }
  return imageData;
}

/**
 * Kenar Koruyucu Gürültü Azaltma (Bilateral Filter):
 * strength: 0..100
 * Düz alanlardaki (gece gökyüzü, asfalt) kumlanmayı yumuşatır, araç kenarlarını ve plakayı korur.
 */
export function applyEdgePreservingDenoise(imageData, strength = 45) {
  if (strength <= 0) return imageData;
  const w = imageData.width;
  const h = imageData.height;
  const src = new Uint8ClampedArray(imageData.data);
  const dst = imageData.data;

  const sigmaColor = 10 + (strength / 100) * 42;
  const invTwoSigma2 = 1 / (2 * sigmaColor * sigmaColor);
  const blend = Math.min(1, 0.35 + (strength / 100) * 0.65);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const cIdx = (y * w + x) * 4;
      const cR = src[cIdx], cG = src[cIdx + 1], cB = src[cIdx + 2];

      let sumR = 0, sumG = 0, sumB = 0, wSum = 0;

      for (let dy = -1; dy <= 1; dy++) {
        const rowOffset = (y + dy) * w;
        for (let dx = -1; dx <= 1; dx++) {
          const nIdx = (rowOffset + x + dx) * 4;
          const nR = src[nIdx], nG = src[nIdx + 1], nB = src[nIdx + 2];
          const dr = nR - cR, dg = nG - cG, db = nB - cB;
          const dist2 = dr * dr + dg * dg + db * db;
          const spatial = dx === 0 && dy === 0 ? 1.0 : (dx === 0 || dy === 0 ? 0.75 : 0.5);
          const weight = spatial * Math.exp(-dist2 * invTwoSigma2);
          sumR += nR * weight;
          sumG += nG * weight;
          sumB += nB * weight;
          wSum += weight;
        }
      }

      if (wSum > 0) {
        const fR = sumR / wSum;
        const fG = sumG / wSum;
        const fB = sumB / wSum;
        dst[cIdx] = cR + (fR - cR) * blend;
        dst[cIdx + 1] = cG + (fG - cG) * blend;
        dst[cIdx + 2] = cB + (fB - cB) * blend;
      }
    }
  }
  return imageData;
}

/**
 * Otomatik Netleştirme (Topaz Enhance benzeri yerel motor):
 * Hafif gürültü temizleme + dinamik kontrast + Akıllı Keskinleştirme (Unsharp Mask)
 */
export function applyLocalEnhance(imageData) {
  applyEdgePreservingDenoise(imageData, 25);

  const data = imageData.data;
  // Basit %1-%99 histogram germe (auto-levels)
  const hist = new Uint32Array(256);
  const totalPixels = imageData.width * imageData.height;
  for (let i = 0; i < data.length; i += 4) {
    const l = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    hist[l]++;
  }
  let low = 0, high = 255, acc = 0;
  const lowCut = totalPixels * 0.008;
  const highCut = totalPixels * 0.992;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= lowCut) { low = i; break; }
  }
  acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= highCut) { high = i; break; }
  }
  const range = Math.max(1, high - low);
  if (range < 245 && range > 40) {
    const scale = 255 / range;
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.max(0, Math.min(255, data[i] + ((data[i] - low) * scale - data[i]) * 0.45));
      data[i + 1] = Math.max(0, Math.min(255, data[i + 1] + ((data[i + 1] - low) * scale - data[i + 1]) * 0.45));
      data[i + 2] = Math.max(0, Math.min(255, data[i + 2] + ((data[i + 2] - low) * scale - data[i + 2]) * 0.45));
    }
  }

  applyUnsharpMask(imageData, 0.85, 2, 5);
  return imageData;
}

/**
 * Ücretsiz Yerel Nesne Silme (Multi-pass Boundary Diffusion Inpainting):
 * API kotası olmadığında veya ücretsiz modda seçili maske bölgesini çevresindeki
 * piksellerden yumuşakça doldurarak nesneyi temizler.
 */
export function applyLocalInpaint(imageData, maskImageData) {
  const w = imageData.width;
  const h = imageData.height;
  const data = imageData.data;
  const mData = maskImageData.data;

  // Maske haritası: 1 = doldurulacak, 0 = bilinen piksel
  const mask = new Uint8Array(w * h);
  let minX = w, minY = h, maxX = 0, maxY = 0, count = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (mData[idx * 4 + 3] > 20 || mData[idx * 4] > 128) {
        mask[idx] = 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        count++;
      }
    }
  }
  if (!count) return imageData;

  minX = Math.max(1, minX - 2);
  minY = Math.max(1, minY - 2);
  maxX = Math.min(w - 2, maxX + 2);
  maxY = Math.min(h - 2, maxY + 2);

  // 1. Aşama: Sınırdan içeri doğru katman katman doldur (onion-peel)
  const known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) known[i] = mask[i] ? 0 : 1;

  let remaining = count;
  const maxPasses = Math.max(maxX - minX, maxY - minY) + 10;
  for (let pass = 0; pass < maxPasses && remaining > 0; pass++) {
    const newlyFilled = [];
    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      for (let x = minX; x <= maxX; x++) {
        const idx = row + x;
        if (known[idx]) continue;

        let r = 0, g = 0, b = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nIdx = (y + dy) * w + (x + dx);
            if (known[nIdx]) {
              const p = nIdx * 4;
              const wt = (dx === 0 || dy === 0) ? 1.0 : 0.7;
              r += data[p] * wt;
              g += data[p + 1] * wt;
              b += data[p + 2] * wt;
              n += wt;
            }
          }
        }
        if (n > 0) {
          newlyFilled.push([idx, r / n, g / n, b / n]);
        }
      }
    }
    if (!newlyFilled.length) break;
    for (let k = 0; k < newlyFilled.length; k++) {
      const [idx, r, g, b] = newlyFilled[k];
      const p = idx * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      known[idx] = 1;
      remaining--;
    }
  }

  // 2. Aşama: Doldurulan bölgeyi pürüzsüzleştir (isotropic diffusion)
  const tmp = new Uint8ClampedArray(data);
  for (let iter = 0; iter < 6; iter++) {
    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      for (let x = minX; x <= maxX; x++) {
        const idx = row + x;
        if (!mask[idx]) continue;
        const p = idx * 4;
        const pL = (idx - 1) * 4;
        const pR = (idx + 1) * 4;
        const pU = (idx - w) * 4;
        const pD = (idx + w) * 4;
        tmp[p] = (data[pL] + data[pR] + data[pU] + data[pD]) * 0.25;
        tmp[p + 1] = (data[pL + 1] + data[pR + 1] + data[pU + 1] + data[pD + 1]) * 0.25;
        tmp[p + 2] = (data[pL + 2] + data[pR + 2] + data[pU + 2] + data[pD + 2]) * 0.25;
      }
    }
    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      for (let x = minX; x <= maxX; x++) {
        const idx = row + x;
        if (!mask[idx]) continue;
        const p = idx * 4;
        data[p] = tmp[p];
        data[p + 1] = tmp[p + 1];
        data[p + 2] = tmp[p + 2];
      }
    }
  }

  return imageData;
}
