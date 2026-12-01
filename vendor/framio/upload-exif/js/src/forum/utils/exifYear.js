/**
 * Tarayıcı tarafında yalnızca gerçek EXIF çekim yılını okur (JPEG ve WebP).
 * EXIF bilgisi olmayan dosyalarda (PNG, ekran görüntüsü, WhatsApp vb.) dosya tarihine
 * düşmeden null döner.
 */

function readAscii(view, offset, length) {
  if (offset < 0 || offset + length > view.byteLength) return '';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

function parseYearFromExifDate(str) {
  if (!str) return null;
  const m = str.match(/^(\d{4}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const maxYear = new Date().getFullYear() + 1;
  if (isNaN(year) || year < 1950 || year > maxYear) return null;
  return year;
}

function parseTiffForYear(view, tiffOffset) {
  if (tiffOffset + 8 > view.byteLength) return null;
  const byteOrder = view.getUint16(tiffOffset, false);
  let isLittle;
  if (byteOrder === 0x4949) isLittle = true;
  else if (byteOrder === 0x4d4d) isLittle = false;
  else return null;

  const ifd0Rel = view.getUint32(tiffOffset + 4, isLittle);
  const ifd0 = tiffOffset + ifd0Rel;
  if (ifd0 + 2 > view.byteLength) return null;

  const findTagString = (ifdStart, targetTags) => {
    if (ifdStart + 2 > view.byteLength) return null;
    const count = view.getUint16(ifdStart, isLittle);
    const found = {};
    for (let i = 0; i < count; i++) {
      const entry = ifdStart + 2 + i * 12;
      if (entry + 12 > view.byteLength) break;
      const tag = view.getUint16(entry, isLittle);
      if (targetTags.includes(tag)) {
        const valueCount = view.getUint32(entry + 4, isLittle);
        const valueOffset = valueCount > 4 ? tiffOffset + view.getUint32(entry + 8, isLittle) : entry + 8;
        const raw = readAscii(view, valueOffset, Math.min(valueCount, 24));
        found[tag] = raw;
      }
    }
    for (const t of targetTags) {
      if (found[t]) return found[t];
    }
    return null;
  };

  // Önce IFD0'da ExifIFD (0x8769) işaretçisini ara
  const ifd0Count = view.getUint16(ifd0, isLittle);
  let exifIfdOffset = null;
  for (let i = 0; i < ifd0Count; i++) {
    const entry = ifd0 + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    if (view.getUint16(entry, isLittle) === 0x8769) {
      exifIfdOffset = tiffOffset + view.getUint32(entry + 8, isLittle);
      break;
    }
  }

  // 1) ExifIFD içinden DateTimeOriginal (0x9003) veya DateTimeDigitized (0x9004)
  if (exifIfdOffset !== null) {
    const dateStr = findTagString(exifIfdOffset, [0x9003, 0x9004]);
    const year = parseYearFromExifDate(dateStr);
    if (year) return year;
  }

  // 2) Yedek: IFD0 içinden DateTime (0x0132)
  const fallbackStr = findTagString(ifd0, [0x0132]);
  return parseYearFromExifDate(fallbackStr);
}

function extractFromJpeg(view) {
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xda || marker === 0xd9) break; // SOS / EOI
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segLen = view.getUint16(offset + 2, false);
    if (segLen < 2) break;

    if (marker === 0xe1 && offset + 10 <= view.byteLength) {
      // APP1: XMP olabilir, yalnızca "Exif\0\0" olanı işle
      if (readAscii(view, offset + 4, 6) === 'Exif\0\0') {
        const year = parseTiffForYear(view, offset + 10);
        if (year) return year;
      }
    }
    offset += 2 + segLen;
  }
  return null;
}

function extractFromWebp(view) {
  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const fourCC = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    if (fourCC === 'EXIF') {
      let tiffOffset = offset + 8;
      if (readAscii(view, tiffOffset, 6) === 'Exif\0\0') {
        tiffOffset += 6;
      }
      return parseTiffForYear(view, tiffOffset);
    }
    const padded = chunkSize % 2 === 1 ? chunkSize + 1 : chunkSize;
    offset += 8 + padded;
  }
  return null;
}

/**
 * Tek bir File nesnesinden EXIF çekim yılını okur. EXIF yoksa null döner.
 */
export async function readExifYear(file) {
  if (!file || typeof file.slice !== 'function') return null;
  try {
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    if (buf.byteLength < 12) return null;
    const view = new DataView(buf);

    // JPEG (FF D8)
    if (view.getUint16(0, false) === 0xffd8) {
      return extractFromJpeg(view);
    }

    // WebP (RIFF .... WEBP)
    if (readAscii(view, 0, 4) === 'RIFF' && readAscii(view, 8, 4) === 'WEBP') {
      return extractFromWebp(view);
    }
  } catch (e) {
    // Bozuk/okunamayan dosya -> sessizce normal akışa devam et
  }
  return null;
}

/**
 * Seçilen dosyalar arasında arşiv yılına (mevcut yıl - 1'den eski) ait EXIF tarihi olanları bulur.
 * Hiçbirinde arşiv yılı yoksa null döner.
 */
export async function findArchiveExifInfo(files) {
  if (!files || !files.length) return null;
  const currentYear = new Date().getFullYear();
  const minCurrentYear = currentYear - 1;

  const years = await Promise.all(files.map((f) => readExifYear(f)));
  const archiveYears = years.filter((y) => y !== null && y < minCurrentYear);
  if (!archiveYears.length) return null;

  return {
    oldestYear: Math.min(...archiveYears),
    archiveCount: archiveYears.length,
    totalCount: files.length,
  };
}
