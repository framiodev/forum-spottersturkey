import app from 'flarum/forum/app';

/**
 * 620x740 ortalanmış OAuth popup penceresi açar ve FRAMIO_SOCIAL_OAUTH_DONE mesajını bekler.
 */
export function openSocialOAuthPopup(provider, onDone) {
  const endpoint = provider === 'threads'
    ? '/framio-social/oauth/threads-url'
    : '/framio-social/oauth/meta-url';

  const w = 620;
  const h = 740;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));

  // Popup blocker'a takılmamak için pencereyi kullanıcı tıklaması anında aç
  const popup = window.open(
    'about:blank',
    'framio_social_oauth_' + provider,
    `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`
  );

  if (!popup) {
    app.alerts.show({ type: 'error' }, 'Tarayıcı açılır pencereyi (popup) engelledi. Lütfen popup izni verin.');
    return;
  }

  let finished = false;
  const cleanup = () => {
    window.removeEventListener('message', handleMessage);
    if (pollTimer) clearInterval(pollTimer);
  };

  const handleMessage = (event) => {
    if (event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.type !== 'FRAMIO_SOCIAL_OAUTH_DONE') return;
    finished = true;
    cleanup();
    if (data.ok) {
      app.alerts.show({ type: 'success' }, data.message || 'Hesap başarıyla bağlandı.');
    } else {
      app.alerts.show({ type: 'error' }, data.message || 'Bağlantı tamamlanamadı.');
    }
    if (typeof onDone === 'function') onDone(data);
  };

  window.addEventListener('message', handleMessage);

  const pollTimer = setInterval(() => {
    if (popup.closed) {
      cleanup();
      if (!finished && typeof onDone === 'function') {
        onDone({ ok: false, closed: true });
      }
    }
  }, 600);

  app.request({
    method: 'GET',
    url: app.forum.attribute('apiUrl') + endpoint,
  }).then((res) => {
    if (res && res.url && !popup.closed) {
      popup.location.href = res.url;
    } else {
      if (!popup.closed) popup.close();
      cleanup();
      app.alerts.show({ type: 'error' }, (res && res.error) || 'OAuth adresi alınamadı.');
    }
  }).catch((err) => {
    if (!popup.closed) popup.close();
    cleanup();
    const msg = (err && err.response && err.response.error) || 'OAuth başlatılamadı.';
    app.alerts.show({ type: 'error' }, msg);
  });
}
