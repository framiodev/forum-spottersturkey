/**
 * Yönetim panelinde seçilen kategori kapağının çalışan adresi. Eski depodaki (storage.googleapis.com) dosyalar dışarıya
 * kapalı; aynı dosyalar görsel sunucusunda "thumb_" öneki olmadan durur. Elle yüklenen ve başka yerdeki adreslere dokunmaz.
 */
export default function coverUrl(url, width) {
  const old = /^https?:\/\/storage\.googleapis\.com\/[^/]+\/(assets\/spotters\/.+\/)(?:thumb_)?([^/?]+)/.exec(url || '');
  if (!old) return url || '';
  let file = old[2];
  try {
    file = encodeURIComponent(decodeURIComponent(file));
  } catch (e) {}
  return 'https://img.spottersturkey.com/' + old[1] + file + '?w=' + (width || 640);
}
