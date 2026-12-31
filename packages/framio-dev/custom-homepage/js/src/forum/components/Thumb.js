import latestPhotos from '../utils/latestPhotos';

/** Bir konunun (discussions) ya da mesajın (posts) küçük fotoğrafı; kesilmez, kendi oranında. attrs: kind, id, empty */
export default {
  view({ attrs: { kind, id, empty }, state }) {
    const photo = id ? latestPhotos(kind, [id])(id).photos[0] : null;
    // Dosyası silinmiş fotoğraf kırık simge göstermesin
    if (!photo || state.bad === photo.src) return empty || null;
    return <img className="Yp-thumb" src={photo.src} alt="" loading="lazy" onerror={() => (state.bad = photo.src)} style={photo.ratio ? { aspectRatio: String(photo.ratio) } : {}} />;
  },
};
