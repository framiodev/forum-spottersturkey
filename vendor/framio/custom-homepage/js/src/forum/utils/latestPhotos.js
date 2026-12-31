import app from 'flarum/forum/app';

/** Üye, kategori, konu ve mesajların fotoğrafları (GET /framio/latest-photos), sayfa boyunca tek kopya */
const known = { users: {}, tags: {}, discussions: {}, posts: {} };
const NONE = { photos: [], count: null };
const SIZE = 24;
let queue = {};
let timer = 0;

/** Aynı çizimde istenenler (liste satırları tek tek ister) tek istekte toplanır */
function flush() {
  timer = 0;
  const wanted = queue;
  queue = {};
  Object.keys(wanted).forEach((kind) => {
    const list = known[kind];
    const ids = wanted[kind];
    for (let i = 0; i < ids.length; i += SIZE) {
      const part = ids.slice(i, i + SIZE);
      app
        .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/latest-photos', params: { [kind]: part.join(',') }, errorHandler: () => {} })
        .then((res) => part.forEach((id) => (list[id] = res.data[id] || { photos: [], count: 0 })))
        // Alınamayan yinelenmez (her çizimde yeniden istenmesin); sayfa yenilenince yeniden denenir
        .catch(() => {})
        .then(() => m.redraw());
    }
  });
}

/** @returns {(id) => { photos: [{ src, ratio, discussion, number }], count }} eksikler arka planda gelir */
export default function latestPhotos(kind, ids) {
  const list = known[kind];
  const missing = ids.map(String).filter((id) => !list[id]);
  if (missing.length) {
    missing.forEach((id) => (list[id] = NONE));
    queue[kind] = (queue[kind] || []).concat(missing);
    if (!timer) timer = setTimeout(flush, 0);
  }
  return (id) => list[String(id)] || NONE;
}

window.addEventListener('framio:posted', () => Object.keys(known).forEach((kind) => (known[kind] = {})));
