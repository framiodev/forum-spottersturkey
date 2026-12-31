/**
 * Panel düzeni: sol menü grupları ve her eklentinin bölümleri. Eklenti adları kendi composer.json'larından gelir (İngilizce kalır).
 * Bölüm anahtarları, sayfaların kendi activeTab değerleridir; burada yazmayan yeni bölüm "Diğer" altında kendi adıyla çıkar.
 */
export const NAV = [
  ['Görünüm', ['framio-custom-homepage', 'framio-widgets', 'framio-header-menu']],
  ['Fotoğraf ve içerik', ['framio-upload-exif', 'framio-content', 'framio-dev-post-comments', 'framio-blog']],
  ['Topluluk', ['framio-community', 'framio-profiles', 'framio-engagement', 'framio-direct-messenger', 'framio-moderation']],
  ['Yayın', ['framio-social-share', 'framio-network-crosspost', 'framio-dev-social-newsletter', 'framio-seo-pack', 'framio-ads']],
  ['Sistem', ['framio-general', 'framio-security', 'framio-pwa', 'framio-package-manager', 'framio-legacy-api-compat']],
];

export const ABOUT = {
  'framio-custom-homepage': 'Ana sayfa, galeri, kategoriler ve menü',
  'framio-widgets': 'Sağ sütun, istatistikler ve duyuru bandı',
  'framio-header-menu': 'Üst menüye eklenen bağlantılar',
  'framio-upload-exif': 'Yükleme, künye, filigran ve depolama',
  'framio-content': 'Sayfalar, bağlantılar, taslaklar ve yazım',
  'framio-dev-post-comments': 'Mesajların altındaki kısa yorumlar',
  'framio-blog': 'Makale ve haber sayfaları',
  'framio-community': 'Üyeler, bildirimler, arkadaşlık ve takip',
  'framio-profiles': 'Üyelerin profil sayfası ve üzerindeki bölümler',
  'framio-engagement': 'Tepkiler, anketler, hikâyeler ve paylaşım',
  'framio-direct-messenger': 'Mesajlar, metin kanalları ve sesli odalar',
  'framio-moderation': 'Uyarılar, notlar, mesaj taşıma ve konu birleştirme',
  'framio-social-share': 'Marka ve üye hesapları, paylaşım kuyruğu, hikâyeler',
  'framio-network-crosspost': 'Diğer sitelerle karşılıklı paylaşım',
  'framio-dev-social-newsletter': 'İletişim formu ve ziyaretçi listesi',
  'framio-seo-pack': 'Google görünümü, indeksleme ve ölçüm',
  'framio-ads': 'AdSense ve sponsor alanları',
  'framio-general': 'Hız, yazı tipi, logo, yedek ve zamanlanmış görevler',
  'framio-security': 'Giriş yöntemleri ve hesap güvenliği',
  'framio-pwa': 'Telefona yüklenen uygulama ve anlık bildirimler',
  'framio-package-manager': 'Paketlerin ve modüllerin kurulumu',
  'framio-legacy-api-compat': 'Flarum 1 için yazılmış eklentileri çalıştırır',
};

/** eklenti: [[grup, [[anahtar, ad], …]], …] */
export const SECTIONS = {
  'framio-custom-homepage': [
    ['Genel', [['general', 'Genel ve metinler'], ['menu', 'Menü']]],
    ['Sayfalar', [['pages', 'Akış ve Galeri'], ['explore', 'Keşfet'], ['categories', 'Kategori kartları'], ['categoryGallery', 'Kategori galerisi']]],
    // Yeni tasarım (bilgisayar ve telefon) bunları kullanmaz: yalnız o kapalıyken listelenir
    ['Eski görünüm', [['slider', 'Fotoğraf ızgarası'], ['gallery', 'Son eklenenler'], ['covers', 'Kapaklar']]],
    ['Diğer', [['performance', 'Hız ve önbellek']]],
  ],
  'framio-upload-exif': [
    ['Yükleme', [['general', 'Boyut ve kalite'], ['watermarks', 'İmza ve filigran'], ['download_meta', 'İndirme bilgileri'], ['firebase', 'Depolama']]],
    ['Künye', [['kunye_exif', 'Künye ve EXIF'], ['categories', 'Kategori yapısı'], ['taxonomy', 'Marka ve model'], ['companies', 'Firmalar'], ['places', 'Çekim yerleri'], ['city_places', 'Şehir içi yerler'], ['pins', 'Pin onayı'], ['city_settings', 'Şehir içi hatlar']]],
    ['Araçlar', [['ai', 'Yapay zekâ'], ['media', 'Medya yönetimi'], ['converter', 'Biçim dönüştürücü']]],
  ],
  'framio-seo-pack': [
    ['Özet', [['dashboard', 'Genel durum'], ['looker', 'Ziyaret raporu']]],
    ['Arama', [['keywords', 'Aranan kelimeler'], ['indexing', 'İndeks takibi'], ['audit', 'Mesaj denetimi'], ['redirects', 'Eski adresler ve 404']]],
    ['Site görünümü', [['appearance', 'Google’daki görünüm'], ['site', 'Site kimliği'], ['images', 'Fotoğraf SEO'], ['niche', 'Paylaşım kartları']]],
    ['Sosyal ve reklam', [['social', 'Sosyal medya'], ['ads', 'Reklam ve gelir']]],
    ['Bakım', [['orphans', 'Sahipsiz görseller'], ['logs', 'Hata kayıtları'], ['settings', 'Google bağlantısı']]],
  ],
  'framio-social-share': [
    ['Hesaplar', [['accounts', 'Marka hesapları'], ['member_oauth', 'Üye hesapları'], ['business', 'Meta Business Suite']]],
    ['Paylaşım', [['queue', 'Paylaşım kuyruğu'], ['story_bg', 'Hikâyeler'], ['format', 'Metin şablonu ve yapay zekâ']]],
    ['Diğer', [['permissions', 'İzinler']]],
  ],
  'framio-network-crosspost': [
    ['Bağlantı', [['general', 'Genel ayarlar'], ['nodes', 'Bağlı siteler'], ['mapping', 'Konu eşleşmeleri']]],
    ['Aktarım', [['watermark', 'İmza seçenekleri'], ['bulk', 'Toplu aktarım']]],
  ],
  'framio-direct-messenger': [
    ['Kanallar', [['text_channels', 'Metin kanalları'], ['voice_rooms', 'Sesli odalar']]],
    ['Mesajlar', [['direct_messaging', 'Özel mesajlar']]],
  ],
  'framio-widgets': [
    ['Yerleşim', [['forum-widgets-core', 'Widget yerleşimi'], ['frontpage', 'Öne çıkan konular']]],
    ['Sağ sütun', [['forum-statistics-widget', 'Forum istatistikleri'], ['online-users', 'Çevrimiçi üyeler'], ['top-posters', 'En çok paylaşanlar'], ['socialcards', 'Sosyal kartlar']]],
    ['Üst alan', [['news-widget', 'Haber ve duyuru bandı']]],
  ],
  'framio-content': [
    ['Sayfalar', [['pages', 'Özel sayfalar'], ['links', 'Menü bağlantıları']]],
    ['Yazım', [['drafts', 'Taslaklar'], ['formatting', 'Metin biçimlendirme'], ['flamoji', 'Emoji seçici']]],
    ['Konular', [['discussion-thumbnail', 'Konu fotoğrafları'], ['hashtags', 'Konu etiketleri'], ['deep-tags', 'Çok seviyeli kategoriler']]],
  ],
  'framio-community': [
    ['Üyeler', [['user-directory', 'Üye listesi'], ['friendship', 'Arkadaşlık'], ['ignore-users', 'Üye engelleme']]],
    ['Bildirimler', [['notifications', 'Bildirimler'], ['subscribed', 'Bildirim abonelikleri'], ['follow-tags', 'Kategori takibi'], ['mailing', 'Toplu e-posta']]],
    ['Yeni üyeler', [['default-group', 'Varsayılan grup'], ['default-user-preferences', 'Varsayılan tercihler'], ['language-detection', 'Otomatik dil']]],
  ],
  'framio-profiles': [
    ['Profil sayfası', [['profile-cover', 'Profil kapağı'], ['user-bio', 'Kısa tanıtım'], ['socialprofile', 'Sosyal hesaplar'], ['masquerade', 'Profil soruları'], ['custom-profile-page', 'Hakkında sayfası'], ['user-map', 'Üye haritası'], ['signature', 'İmza'], ['profile-stories', 'Profil hikâyeleri']]],
    ['Üye kartı', [['usercard-stats', 'Kart istatistikleri'], ['profile-image-crop', 'Fotoğraf kırpma']]],
    ['Rozetler', [['badges', 'Rozetler'], ['rank-badges', 'Rütbe rozetleri'], ['point-system', 'Puan sistemi']]],
  ],
  'framio-engagement': [
    ['Mesajlar', [['reactions', 'Tepkiler'], ['polls', 'Anketler'], ['bookmarks', 'Yer imleri'], ['share-social', 'Paylaş düğmesi']]],
    ['Okunma', [['discussion-views', 'Görüntülenme sayacı'], ['who-read', 'Okuyanlar']]],
    ['Akış', [['stories', 'Hikâyeler']]],
  ],
  'framio-moderation': [
    ['Üyeler', [['moderator-warnings', 'Uyarılar'], ['moderator-notes', 'Yetkili notları']]],
    ['Konular ve mesajlar', [['move-posts', 'Mesaj taşıma'], ['merge-discussions', 'Konu birleştirme'], ['author-change', 'Yazar değiştirme']]],
  ],
  'framio-security': [
    ['Giriş', [['oauth', 'Sosyal hesapla giriş'], ['recaptcha', 'Google reCAPTCHA'], ['pwned-passwords', 'Sızmış parola koruması']]],
  ],
  'framio-general': [
    ['Görünüm', [['google_fonts', 'Yazı tipleri'], ['logo_manager', 'Logo'], ['dark_mode', 'Karanlık tema'], ['modularis', 'Ek CSS']]],
    ['Çalışma', [['speed_cache', 'Hız ve önbellek'], ['seamless_refresh', 'Kesintisiz yenileme'], ['web_cron', 'Zamanlanmış görevler']]],
    ['Bakım', [['backup', 'Yedekleme ve taşıma'], ['debug_log', 'Hata günlüğü']]],
  ],
};

/** Ayarlarını kendi save() işleviyle kaydeden sayfalar */
export const OWN_SAVE = ['framio-upload-exif', 'framio-seo-pack'];

/** Bölüm simgeleri (Font Awesome adı); aynı anahtar başka eklentide başka anlama geliyorsa 'eklenti:anahtar' */
export const ICONS = {
  general: 'sliders-h', menu: 'bars', slider: 'th-large', 'framio-custom-homepage:pages': 'stream', explore: 'compass', 'framio-custom-homepage:categories': 'tags', gallery: 'images', categoryGallery: 'folder-open', covers: 'crown', performance: 'bolt', izinler: 'key',
  'framio-upload-exif:general': 'expand', watermarks: 'stamp', download_meta: 'download', firebase: 'cloud', kunye_exif: 'camera', categories: 'sitemap', taxonomy: 'bus', companies: 'building', places: 'map-marker-alt', city_places: 'city', pins: 'map-pin', city_settings: 'route', ai: 'robot', media: 'photo-video', converter: 'exchange-alt',
  dashboard: 'tachometer-alt', looker: 'chart-area', keywords: 'search', indexing: 'list-ol', audit: 'clipboard-check', redirects: 'directions', appearance: 'desktop', site: 'id-badge', images: 'image', niche: 'share-square', social: 'hashtag', ads: 'ad', orphans: 'trash-alt', logs: 'bug', settings: 'plug',
  accounts: 'store', member_oauth: 'users', business: 'briefcase', queue: 'clock', story_bg: 'mobile-alt', format: 'align-left', permissions: 'key',
  nodes: 'network-wired', mapping: 'link', watermark: 'signature', bulk: 'layer-group',
  text_channels: 'hashtag', voice_rooms: 'headset', direct_messaging: 'paper-plane',
  'forum-widgets-core': 'columns', frontpage: 'thumbtack', 'forum-statistics-widget': 'chart-bar', 'online-users': 'user-clock', 'top-posters': 'trophy', socialcards: 'share-alt', 'news-widget': 'bullhorn',
  pages: 'file-alt', links: 'link', drafts: 'pencil-alt', formatting: 'font', flamoji: 'smile', 'discussion-thumbnail': 'image', hashtags: 'hashtag', 'deep-tags': 'sitemap',
  'user-directory': 'address-book', friendship: 'user-friends', 'ignore-users': 'user-slash', notifications: 'bell', subscribed: 'envelope-open-text', 'follow-tags': 'star', mailing: 'envelope', 'default-group': 'users-cog', 'default-user-preferences': 'user-cog', 'language-detection': 'language',
  'profile-cover': 'panorama', 'user-bio': 'align-left', socialprofile: 'share-alt', masquerade: 'question-circle', 'custom-profile-page': 'id-card', 'user-map': 'map-marked-alt', signature: 'signature', 'profile-stories': 'book-open', 'usercard-stats': 'chart-bar', 'profile-image-crop': 'crop-alt', badges: 'award', 'rank-badges': 'medal', 'point-system': 'coins',
  reactions: 'thumbs-up', polls: 'poll', bookmarks: 'bookmark', 'share-social': 'share-alt', 'discussion-views': 'eye', 'who-read': 'user-check', stories: 'circle-notch',
  'moderator-warnings': 'exclamation-triangle', 'moderator-notes': 'sticky-note', 'move-posts': 'people-carry', 'merge-discussions': 'compress-arrows-alt', 'author-change': 'user-edit',
  oauth: 'sign-in-alt', recaptcha: 'shield-alt', 'pwned-passwords': 'lock',
  google_fonts: 'font', logo_manager: 'image', dark_mode: 'moon', modularis: 'code', speed_cache: 'bolt', seamless_refresh: 'redo', web_cron: 'clock', backup: 'archive', debug_log: 'bug',
};

/** Eklentinin o an işe yarayan bölümleri */
export function sectionsOf(id) {
  const modern = window.app?.data?.settings?.['framio-custom-homepage.new_design'] === '1';
  return SECTIONS[id] && SECTIONS[id].filter(([group]) => !(modern && group === 'Eski görünüm'));
}
