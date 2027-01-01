import { isCityDiscussion, isCitySlug } from './cityMode';
import app from 'flarum/forum/app';
import AttributeModal from '../components/AttributeModal';
import PhotoDeskModal from '../components/PhotoDeskModal';
import { isModernView } from './modernView';
import InfoModal from '../components/InfoModal';
import { photoCodes, photoId, replacePhoto, splitKunye, uploadSwap, dropUpload, inheritDetails, discardPhoto } from './postPhotos';

const KUNYE_BLOCK_RE = /(\[framio-kunye[^\]]*\])([\s\S]*?)(\[\/framio-kunye\])/gi;
const LEGACY_KUNYE_RE = /(?:^|\n)((?:[ \t]*[-*•][ \t]+\*\*[^\n]+\*\*[ \t]*(?:\n|$)){1,6})/;
const PLATE_RE = /\b([0-9]{2}\s*[A-Za-z]{1,3}\s*[0-9]{2,4})\b/;

/**
 * Gönderi ham içeriğinde [framio-kunye] bloğu var mı?
 */
export function hasKunyeTag(content) {
  if (!content || typeof content !== 'string') return false;
  return /\[framio-kunye[^\]]*\][\s\S]*?\[\/framio-kunye\]/i.test(content);
}

/**
 * Gönderideki tüm [framio-kunye]...[/framio-kunye] bloklarını çıkarır.
 */
export function extractKunyeBlocks(content) {
  const blocks = [];
  if (!content) return blocks;
  const re = new RegExp(KUNYE_BLOCK_RE.source, 'gi');
  let match;
  while ((match = re.exec(content)) !== null) {
    blocks.push({
      fullMatch: match[0],
      openTag: match[1],
      inner: match[2].trim(),
      closeTag: match[3],
    });
  }
  return blocks;
}

/**
 * Gönderi HTML içeriğinden (emoji hariç) görsel URL'lerini çıkarır.
 */
export function extractPostImages(post) {
  const html = post && typeof post.contentHtml === 'function' ? post.contentHtml() || '' : '';
  if (!html || typeof document === 'undefined') return [];
  const div = document.createElement('div');
  div.innerHTML = html;
  const imgs = Array.from(div.querySelectorAll('img')).filter((img) => !img.classList.contains('emoji'));
  return imgs
    .map((img) => img.getAttribute('src') || img.getAttribute('data-src') || '')
    .filter(Boolean);
}

/**
 * '26 veya 2026 biçimindeki yılı 4 haneli yıla çevirir.
 */
function normalizeYear(raw) {
  if (!raw) return '';
  const digits = String(raw).replace(/[^0-9]/g, '');
  if (digits.length === 4) return digits;
  if (digits.length === 2) {
    const n = parseInt(digits, 10);
    return String(n <= 50 ? 2000 + n : 1900 + n);
  }
  return digits;
}

/**
 * Tek bir [framio-kunye] bloğunun iç metnini AttributeModal alanlarına ayrıştırır.
 */
export function parseKunyeBlock(inner, isCityMode = false) {
  const data = {
    company: '',
    plate: '',
    brand: '',
    model: '',
    location: '',
    year: '',
    city: '',
    route: '',
    fleetCode: '',
    _rawBrandModel: '',
  };

  if (!inner) return data;

  const lines = inner
    .split('\n')
    .map((line) =>
      line
        .replace(/^\s*[-*•]\s*/, '')
        .replace(/^\*\*(.*)\*\*$/, '$1')
        .replace(/^__(.*)__$/, '$1')
        .trim()
    )
    .filter(Boolean);

  if (!lines.length) return data;

  const remaining = [];

  // 1. Önce çekim yeri / yıl satırını yakala (örn: "İstanbul / '26", "'26", "İstanbul / 2026")
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const locYearMatch = line.match(/^(.*?)\s*\/\s*'?(\d{2}|\d{4})$/);
    if (locYearMatch) {
      data.location = locYearMatch[1].trim();
      data.year = normalizeYear(locYearMatch[2]);
      continue;
    }
    const onlyYearMatch = line.match(/^'(\d{2})$/);
    if (onlyYearMatch) {
      data.year = normalizeYear(onlyYearMatch[1]);
      continue;
    }
    remaining.push(line);
  }

  if (isCityMode) {
    // Şehiriçi sıra:
    // 1) Marka Model
    // 2) Filo Kodu | Plaka
    // 3) Hat (Kod | İsim veya Kod - İsim)
    // 4) Çekim Yeri / 'Yıl (yukarıda yakalandı)
    const afterFleet = [];
    for (const line of remaining) {
      if (!data.plate && !data.fleetCode && line.includes(' | ')) {
        const parts = line.split(' | ').map((p) => p.trim());
        if (parts.length === 2 && PLATE_RE.test(parts[1])) {
          data.fleetCode = parts[0];
          data.plate = parts[1];
          continue;
        }
      }
      if (!data.plate && PLATE_RE.test(line) && !line.includes(' | ') && !line.includes(' - ')) {
        data.plate = line;
        continue;
      }
      afterFleet.push(line);
    }

    const afterRoute = [];
    for (const line of afterFleet) {
      if (!data.route && (line.includes(' | ') || line.includes(' - '))) {
        data.route = line;
        continue;
      }
      afterRoute.push(line);
    }

    if (afterRoute.length > 0) {
      data._rawBrandModel = afterRoute[0];
      const parts = afterRoute[0].split(/\s+/);
      data.brand = parts[0] || '';
      data.model = parts.slice(1).join(' ');
    }
    if (afterRoute.length > 1 && !data.location) {
      data.location = afterRoute[afterRoute.length - 1];
    }
    return data;
  }

  // Normal mod sıra:
  // 1) Firma | Plaka
  // 2) Marka Model
  // 3) Çekim Yeri / 'Yıl (yukarıda yakalandı)
  const afterFirm = [];
  for (const line of remaining) {
    if (!data.company && !data.plate && line.includes(' | ')) {
      const idx = line.indexOf(' | ');
      data.company = line.slice(0, idx).trim();
      data.plate = line.slice(idx + 3).trim();
      continue;
    }
    if (!data.plate && PLATE_RE.test(line) && afterFirm.length === 0 && !data.company) {
      data.plate = line;
      continue;
    }
    afterFirm.push(line);
  }

  if (afterFirm.length >= 2 && !data.company && !data.plate) {
    data.company = afterFirm[0];
    data._rawBrandModel = afterFirm[1];
    const parts = afterFirm[1].split(/\s+/);
    data.brand = parts[0] || '';
    data.model = parts.slice(1).join(' ');
    if (afterFirm.length >= 3 && !data.location) {
      data.location = afterFirm[2];
    }
  } else if (afterFirm.length >= 1) {
    data._rawBrandModel = afterFirm[0];
    const parts = afterFirm[0].split(/\s+/);
    data.brand = parts[0] || '';
    data.model = parts.slice(1).join(' ');
    if (afterFirm.length >= 2 && !data.location) {
      data.location = afterFirm[1];
    }
  }

  return data;
}

/**
 * Gönderi içeriğindeki [framio-kunye]...[/framio-kunye] bloklarını yeni değerlerle değiştirir.
 * Blok yoksa eski madde listesi künyesini değiştirir veya içeriğin sonuna ekler.
 */
export function replaceKunyeBlocks(content, resultText) {
  const base = content || '';
  if (Array.isArray(resultText)) {
    const split = splitKunye(base, resultText);
    if (split !== null) return split;
  }
  const re = new RegExp(KUNYE_BLOCK_RE.source, 'gi');

  if (re.test(base)) {
    const replaceRe = new RegExp(KUNYE_BLOCK_RE.source, 'gi');
    if (Array.isArray(resultText)) {
      let idx = 0;
      return base.replace(replaceRe, (fullMatch) => {
        const replacement = resultText[idx];
        idx += 1;
        if (replacement === undefined) return fullMatch;
        return replacement || '';
      });
    }
    return base.replace(replaceRe, () => resultText || '');
  }

  const joined = Array.isArray(resultText) ? resultText.filter(Boolean).join('\n\n') : (resultText || '');

  if (LEGACY_KUNYE_RE.test(base)) {
    return base.replace(LEGACY_KUNYE_RE, (full, block) => {
      const prefix = full.startsWith('\n') ? '\n' : '';
      return joined ? prefix + joined + '\n' : prefix;
    });
  }

  if (!joined) return base;
  return base.trimEnd() ? base.trimEnd() + '\n\n' + joined : joined;
}

/**
 * Mevcut gönderinin şehiriçi modunda olup olmadığını tespit eder.
 */
function detectCityMode(post) {
  const discussion = (post && typeof post.discussion === 'function' && post.discussion())
    || (app.current && typeof app.current.get === 'function' && app.current.get('discussion'));

  return isCityDiscussion(discussion) || isCitySlug(window.location.pathname || '');
}

/**
 * Gönderi HTML içeriğinden görsel ID'lerini çıkarır (müzik/konum kaydı için).
 */
function extractPostImageIds(post) {
  const html = post && typeof post.contentHtml === 'function' ? post.contentHtml() || '' : '';
  const ids = [];
  const re = /(?:framio-image-container|ulasimarsiv-image-container|spotter-image-container)[^>]*data-id="(\d+)"/g;
  let match;
  while ((match = re.exec(html)) !== null) {
    if (!ids.includes(match[1])) ids.push(match[1]);
  }
  return ids;
}

/**
 * Gönderideki görsellere müzik/konum (customData) bilgisini kaydeder.
 */
function saveCustomDataForPost(post, customData, places = [], skip = []) {
  const imageIds = extractPostImageIds(post);
  if (!imageIds.length) return Promise.resolve();
  const patch = (ids, body) => app.request({
    method: 'PATCH',
    url: app.forum.attribute('apiUrl') + '/framio-media/image/' + ids + '/custom-data',
    body,
    errorHandler: () => {},
  }).catch(() => {});
  // Çekim yeri değiştiyse pin yeni yere göre konur ya da kalkar (sunucu karar verir); haritadan seçilmiş pin önceliklidir
  const moved = imageIds.map((id, i) => (places[i] && !skip.includes(id) ? { id, place: places[i] } : null)).filter(Boolean);
  const placed = customData && (customData.gps || customData.perPhoto) ? Promise.resolve() : Promise.all(moved.map((x) => patch(x.id, { custom_music: null, custom_gps: null, location_name: x.place })));
  return placed.then(() => saveMusicAndPin(imageIds, customData));
}

function saveMusicAndPin(imageIds, customData) {
  if (!customData) return Promise.resolve();

  if (Array.isArray(customData.perPhoto) && customData.perPhoto.length) {
    const reqs = customData.perPhoto.map((item, idx) => {
      const id = imageIds[idx];
      if (!id || (!item.music && !item.gps)) return Promise.resolve();
      return app.request({
        method: 'PATCH',
        url: app.forum.attribute('apiUrl') + '/framio-media/image/' + id + '/custom-data',
        body: { custom_music: item.music || null, custom_gps: item.gps || null },
      }).catch(() => {});
    });
    return Promise.all(reqs);
  }

  if (!customData.music && !customData.gps) return Promise.resolve();
  return app.request({
    method: 'PATCH',
    url: app.forum.attribute('apiUrl') + '/framio-media/image/' + imageIds.join(',') + '/custom-data',
    body: { custom_music: customData.music || null, custom_gps: customData.gps || null },
  }).catch(() => {});
}

/** Info penceresinin sonucu (dizi) → gönderi metni; UploadButton.finishProcess ile aynı biçim */
function infoText(infos) {
  if (!Array.isArray(infos)) return infos || '';
  const own = infos.filter((x) => x.scope === 'photos').map((x) => x.formatted);
  const all = infos.filter((x) => x.scope !== 'photos').map((x) => x.formatted).join('\n>\n');
  if (all) own.push('> **Meraklısına Info**\n>\n' + all.split('\n').map((line) => '> ' + line).join('\n'));
  return own.join('\n\n');
}

/**
 * Herhangi bir gönderiyi düzenlemek için AttributeModal'ı açar.
 */
export function openKunyeEditModal(post, openTextEditor) {
  const launch = (resolvedPost) => {
    const rawContent = (resolvedPost && typeof resolvedPost.content === 'function' ? resolvedPost.content() : '') || '';
    const blocks = extractKunyeBlocks(rawContent);
    const isCityMode = detectCityMode(resolvedPost);
    const editImages = extractPostImages(resolvedPost);

    let parsedBlocks = [];
    if (blocks.length > 0) {
      parsedBlocks = blocks.map((b) => parseKunyeBlock(b.inner, isCityMode));
    } else {
      const legacyMatch = rawContent.match(LEGACY_KUNYE_RE);
      parsedBlocks = [legacyMatch ? parseKunyeBlock(legacyMatch[1], isCityMode) : parseKunyeBlock('', isCityMode)];
    }

    const initialValues = { ...parsedBlocks[0] };
    if (parsedBlocks.length > 1) {
      initialValues.captionMode = 'multi';
      initialValues.photoIndex = 0;
      initialValues.photoData = parsedBlocks.map((p) => ({
        ...p,
        dynamicFields: {},
        customMusic: null,
        customGps: null,
      }));
    }

    /** photos: pencerede fotoğraf çıkarıldı ya da değiştirildiyse { content, swaps } */
    const saveEdit = async (resultText, customData, extraInfoText, photos, places) => {
      let updatedContent = replaceKunyeBlocks(photos ? photos.content : rawContent, resultText);
      const info = infoText(extraInfoText);
      if (info) {
        updatedContent = updatedContent.trimEnd() + '\n\n' + info;
      }
      const fresh = [];
      if (photos) {
        const codes = photoCodes(updatedContent);
        try {
          for (const { index, swap } of photos.swaps) {
            const up = await uploadSwap(swap);
            const text = Array.isArray(resultText) ? resultText[index] || '' : resultText || '';
            const [block] = extractKunyeBlocks(text);
            fresh.push({ id: up.id, old: photoId((codes[index] || {}).raw), location: (places && places.full[index]) || (block ? parseKunyeBlock(block.inner, isCityMode).location : '') });
            updatedContent = replacePhoto(updatedContent, index, up.bbcode);
          }
        } catch (e) {
          fresh.forEach((x) => dropUpload(x.id));
          app.alerts.show({ type: 'error' }, 'Yeni fotoğraf yüklenemedi, hiçbir değişiklik kaydedilmedi. Yeniden deneyin.');
          throw e;
        }
      }
      try {
        await resolvedPost.save({ content: updatedContent });
      } catch (e) {
        fresh.forEach((x) => dropUpload(x.id));
        throw e;
      }
      await Promise.all(fresh.map((x) => inheritDetails(x.id, x.old, x.location)));
      await saveCustomDataForPost(resolvedPost, customData, places ? places.changed : [], fresh.map((x) => String(x.id)));
      const gone = photos ? [...photos.removed, ...fresh.map((x) => x.old)].filter(Boolean) : [];
      const left = (await Promise.all(gone.map(discardPhoto))).filter((x) => x !== 'gone');
      if (left.length) {
        app.alerts.show(
          { type: left.includes('failed') ? 'error' : 'success' },
          left.includes('failed') ? 'Değişiklik kaydedildi, ama eski fotoğraf silinemedi. Galerinizden silebilirsiniz.' : 'Değişiklik kaydedildi. Eski fotoğraf başka bir yerde de kullanıldığı için silinmedi.'
        );
      }
      m.redraw();
    };

    const showModal = (values) => {
      app.modal.show(isModernView() ? PhotoDeskModal : AttributeModal, {
        editMode: true,
        cityMode: isCityMode,
        post: resolvedPost,
        editImages,
        editBlockCount: Math.max(blocks.length, 1),
        // Yazma penceresindeki henüz gönderilmemiş mesajın fotoğrafları orada yönetilir (kimliği yoktur)
        editContent: resolvedPost && resolvedPost.id && resolvedPost.id() ? rawContent : null,
        initialValues: values,
        onOpenTextEditor: openTextEditor,
        onsubmit: (resultText, customData, infos, photos, places) => saveEdit(resultText, customData, infos, photos, places),
        onskip: (customData, infos) => saveEdit('', customData, infos),
        onInfo: (attributeText, rawData) => {
          app.modal.show(InfoModal, {
            files: [],
            onsubmit: (infoText) => {
              saveEdit(attributeText, { music: rawData?.customMusic, gps: rawData?.customGps, perPhoto: rawData?.customPerPhoto }, infoText);
            },
            onback: () => {
              showModal(rawData);
            },
          });
        },
      });
    };

    showModal(initialValues);
  };

  if (post && typeof post.content === 'function' && post.content() !== undefined && post.content() !== null) {
    launch(post);
    return;
  }

  if (post && typeof post.id === 'function' && app.store && typeof app.store.find === 'function') {
    app.store.find('posts', post.id()).then(launch).catch(() => launch(post));
    return;
  }

  launch(post);
}
