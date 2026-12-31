/**
 * Akış ve görüntüleyici, görünen fotoğrafın konu adresini adres çubuğuna yazar. Sayfa o adresteyken
 * yenilenirse sunucu (LightboxRedirectMiddleware) kullanıcıyı geldiği sayfaya döndürür. Hangi adresin
 * yazıldığı burada saklanır; başka bir adres elle açılırsa yönlendirme olmaz.
 */
export default function rememberShownUrl(url) {
  document.cookie = 'framio_lightbox_url=' + encodeURIComponent(new URL(url, window.location.href).pathname) + '; path=/';
}
