import app from 'flarum/forum/app';

export const SLOT_DEFINITIONS = [
  {
    key: 'homepage_after_hero',
    label: 'Ana Sayfa — Hero Altı (Leaderboard)',
    format: 'horizontal',
    minHeight: 90,
  },
  {
    key: 'homepage_before_gallery',
    label: 'Ana Sayfa — Galeri Üstü (In-Feed)',
    format: 'auto',
    minHeight: 100,
  },
  {
    key: 'discussion_list_top',
    label: 'Tartışma Listesi (/all) — Üst Alan',
    format: 'horizontal',
    minHeight: 90,
  },
  {
    key: 'discussion_list_infeed',
    label: 'Tartışma Listesi (/all) — Liste İçi (Her N Tartışmada Bir)',
    format: 'fluid',
    minHeight: 95,
  },
  {
    key: 'post_stream_after_op',
    label: 'Konu İçi (/d/*) — İlk Gönderi (OP) Altı',
    format: 'auto',
    minHeight: 110,
  },
  {
    key: 'post_stream_infeed',
    label: 'Konu İçi (/d/*) — Gönderiler Arası (Her N Gönderide Bir)',
    format: 'auto',
    minHeight: 110,
  },
  {
    key: 'discussion_sidebar',
    label: 'Konu İçi (/d/*) — Sağ Scrubber Altı',
    format: 'rectangle',
    minHeight: 180,
  },
  {
    key: 'footer_above',
    label: 'Footer Üstü (Genel)',
    format: 'horizontal',
    minHeight: 90,
  },
];

let cachedSlotsRaw = null;
let cachedSlotsObj = {};

export function getSlotsConfig() {
  const raw = app.forum.attribute('framio-ads.slots_json') || '{}';
  if (raw !== cachedSlotsRaw) {
    cachedSlotsRaw = raw;
    try {
      cachedSlotsObj = JSON.parse(raw) || {};
    } catch (e) {
      cachedSlotsObj = {};
    }
  }
  return cachedSlotsObj;
}

export function canShowAds(discussion = null) {
  if (!app.forum.attribute('framio-ads.enabled')) {
    return false;
  }

  const guestsOnly = Boolean(app.forum.attribute('framio-ads.guests_only'));
  if (guestsOnly && app.session && app.session.user) {
    return false;
  }

  if (app.forum.attribute('framioAdsCanHide')) {
    return false;
  }

  if (discussion && typeof discussion.tags === 'function') {
    const excludedRaw = (app.forum.attribute('framio-ads.excluded_tags') || '').trim();
    if (excludedRaw) {
      const excluded = excludedRaw
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const tags = discussion.tags() || [];
      if (tags.some((t) => t && excluded.includes(String(t.slug()).toLowerCase()))) {
        return false;
      }
    }
  }

  return true;
}

export function getSlotConfig(slotKey) {
  const slots = getSlotsConfig();
  const cfg = slots[slotKey];
  if (!cfg || !cfg.enabled) {
    return null;
  }

  const hasAdsense = Boolean(cfg.adSlot && String(cfg.adSlot).trim());
  const hasCustomHtml = Boolean(cfg.customHtml && String(cfg.customHtml).trim());
  if (!hasAdsense && !hasCustomHtml) {
    return null;
  }

  return cfg;
}
