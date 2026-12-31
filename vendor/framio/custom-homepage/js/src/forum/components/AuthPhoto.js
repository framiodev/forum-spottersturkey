import ShowcaseGallery from './ShowcaseGallery';
import { cachedCovers, loadCovers } from '../utils/covers';

/** Giriş ve kayıt pencerelerinin fotoğrafı: günün seçkisinden biri, kesilmeden. Pencereler arasında geçerken değişmez. */
let picked = null;

export const hasAuthPhoto = () => picked !== false;

export default class AuthPhoto extends ShowcaseGallery {
  oninit(vnode) {
    super.oninit(vnode);
    super.initGalleryLoad();
    if (picked) return;
    const use = (d) => {
      // Dikey ve çok geniş fotoğraf pencerenin düzenini bozar
      const fit = d.groups.filter((g, i) => d.ratios[i] > 1.4 && d.ratios[i] < 1.8);
      const g = fit[Math.floor(Math.random() * fit.length)];
      picked = g ? { src: this.getSizedUrl(g.images[0], 1024), title: this.titleOf(g), by: g.username } : false;
    };
    const ready = cachedCovers('');
    if (ready) use(ready);
    else
      loadCovers('', this).then((d) => {
        use(d);
        m.redraw();
      });
  }

  view() {
    return (
      <div className="AuthPhoto">
        <div className="AuthPhoto-frame">{picked ? <img src={picked.src} alt="" /> : null}</div>
        {picked ? (
          <p>
            <strong>{picked.title}</strong>
            <span>Fotoğraf: {picked.by}</span>
          </p>
        ) : null}
      </div>
    );
  }
}
