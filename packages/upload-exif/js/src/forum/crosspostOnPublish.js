import app from 'flarum/forum/app';
import Model from 'flarum/common/Model';

/**
 * Yükleme sırasında "Ortak Paylaş" penceresinde yapılan seçimi (hedef site,
 * eşleşen/seçilen tartışma, imza) gönderi yayımlandığı anda uygular
 * (Framio Network Crosspost eklentisi gerekir).
 * Seçim yalnızca yüklenen görsellerden birini içeren yeni mesaja/konuya ve
 * 2 saat içinde uygulanır.
 */
export default function crosspostOnPublish() {
  const original = Model.prototype.save;

  Model.prototype.save = function (...args) {
    const isNew = !this.exists;
    return original.apply(this, args).then((record) => {
      try {
        const type = record && record.data && record.data.type;
        if (isNew && (type === 'posts' || type === 'discussions')) {
          window.dispatchEvent(new CustomEvent('framio:posted', { detail: { type, id: record.id() } }));
          apply(record, type);
        }
      } catch (e) {
        // Aktarım hatası gönderiyi etkilemesin
      }
      return record;
    });
  };
}

function apply(record, type) {
  const intent = window.__framioCrosspostIntent;
  const hasManualIntent = intent && intent.mode === 'payload' && intent.payload && Date.now() - intent.at <= 2 * 60 * 60 * 1000;

  if (hasManualIntent) {
    // Mesajda yüklenen görsellerden biri var mı (konu açılışında ilk mesaj içeriği gelmeyebilir)
    const html = type === 'posts' ? (record.contentHtml && record.contentHtml()) || '' : '';
    if (type === 'posts' && intent.imageIds.length && !intent.imageIds.some((id) => html.includes(`data-id="${id}"`) || html.includes(`id=${id}`))) {
      return;
    }
    window.__framioCrosspostIntent = null;

    const target = type === 'posts' ? { post_id: record.id() } : { discussion_id: record.id() };

    // Pencerede çıkarılan görseller yükleme sırasıyla geldi; artık kimlikleri belli
    const payload = { ...intent.payload };
    if (payload.excluded_image_indexes) {
      const byIndex = intent.imageIdsByIndex || [];
      payload.excluded_image_ids = payload.excluded_image_indexes.map((i) => byIndex[i]).filter(Boolean).map(Number);
      delete payload.excluded_image_indexes;
    }
    if (payload.ordered_image_indexes) {
      payload.ordered_image_ids = payload.ordered_image_indexes.map((i) => (intent.imageIdsByIndex || [])[i]).filter(Boolean).map(Number);
      payload.reorder_content = true;
      delete payload.ordered_image_indexes;
    }
    // Siteye özel künye/imza/müzik yükleme sırasıyla ("i0") saklandı; görsel kimliğine çevrilir
    if (payload.node_overrides) {
      const ids = intent.imageIdsByIndex || [];
      payload.node_overrides = Object.fromEntries(Object.entries(payload.node_overrides).map(([node, o]) => [node, {
        ...o,
        images: Object.fromEntries(Object.entries(o.images || {}).map(([key, v]) => [/^i\d+$/.test(key) ? ids[Number(key.slice(1))] : key, v]).filter(([id]) => id)),
      }]));
    }
    delete payload._desk;

    sendOutbound({ ...payload, ...target }, false);
    return;
  }

  // Manuel "Ortak Paylaş" seçilmediyse: kullanıcının "Otonom Ortak Paylaşım" tercihini kontrol et
  const user = app.session && app.session.user;
  if (!user || !window.flarum || !flarum.extensions || !flarum.extensions['framio-network-crosspost']) return;

  const prefs = (user.preferences && user.preferences()) || {};
  if (!prefs.crosspostAutoEnabled) return;

  const autoNodes = Array.isArray(prefs.crosspostAutoNodes)
    ? prefs.crosspostAutoNodes.map(String).filter(Boolean)
    : [];
  if (!autoNodes.length) return;

  const target = type === 'posts' ? { post_id: record.id() } : { discussion_id: record.id() };
  const delayHours = Math.max(0, Math.min(168, Number(prefs.crosspostAutoDelayHours) || 0));
  const draftIfUnmatched = prefs.crosspostAutoDraftIfUnmatched !== false;
  const watermarkMode = prefs.crosspostAutoWatermarkMode && prefs.crosspostAutoWatermarkMode !== 'keep_source'
    ? prefs.crosspostAutoWatermarkMode
    : 'target_site';

  // Eğer yükleme sırasında hedef site imza modalından seçim yapıldıysa onu uygula
  const targetSelections = Array.isArray(window.__framioAutoTargetWmSelections) ? window.__framioAutoTargetWmSelections : null;
  window.__framioAutoTargetWmSelections = null;
  const chosenWmId = targetSelections && targetSelections.length && targetSelections[0] !== 'none' ? targetSelections[0] : null;
  const effectiveWmMode = targetSelections && targetSelections.length && targetSelections.every((s) => s === 'none') ? 'no_watermark' : watermarkMode;

  sendOutbound(
    {
      ...target,
      target_nodes: autoNodes,
      watermark_mode: effectiveWmMode,
      watermark_id: chosenWmId,
      delay_hours: delayHours,
      draft_if_unmatched: draftIfUnmatched,
      require_exact_user: true,
      auto_match_discussion: true,
    },
    true
  );
}

function sendOutbound(body, isAuto) {
  app
    .request({
      method: 'POST',
      url: app.forum.attribute('apiUrl') + '/framio/crosspost/outbound',
      body,
    })
    .then((res) => {
      const results = (res && res.results) || [];
      const failed = results.filter((r) => !r.success && !r.skipped);
      const succeeded = results.filter((r) => r.success);
      if (failed.length) {
        app.alerts.show(
          { type: 'error' },
          (isAuto ? 'Otonom ortak paylaşım kısmen başarısız: ' : 'Ortak paylaşım kısmen başarısız: ') +
            failed.map((r) => `${r.node}: ${r.error || 'hata'}`).join(' · ')
        );
      } else if (succeeded.length) {
        const msg = succeeded.map((r) => `${r.node}: ${r.message || 'aktarıldı'}`).join(' · ');
        app.alerts.show({ type: 'success' }, (isAuto ? 'Otonom ortak paylaşım — ' : '') + msg);
      }
    })
    .catch((err) =>
      app.alerts.show(
        { type: 'error' },
        (isAuto ? 'Otonom ortak paylaşım hatası: ' : 'Gönderi yayımlandı ama diğer sitelere aktarılamadı: ') +
          ((err && err.message) || 'Mesaj menüsündeki "Mesajı Ağa Aktar" ile tekrar deneyebilirsiniz.')
      )
    );
}
