import Component from 'flarum/common/Component';

const MAX = 5;

/** Akış ve üye mesajları; tartışmanın içinde kaydırıcı kalır */
export const isMosaicArea = (el) => !!el.closest('.CategoryFeed-Container, .PostsUserPage');

/**
 * Bir paylaşımın bütün fotoğrafları aynı anda, kendi oranlarında: satırdaki her kare oranı kadar yer kaplar, böylece
 * yükseklikler eşitlenir ve hiçbiri kesilmez. Üçlüde ilk fotoğraf büyük, diğer ikisi yanında üst üste durur.
 * Beşten fazlası son karede "+3" olarak yazar. Tıklayınca büyük görünüm o fotoğrafla açılır.
 *
 * attrs: photos [{ id, img }], post, SpotterImageCard
 */
export default class PhotoMosaic extends Component {
  ratio(photo) {
    const w = Number(photo.img.getAttribute('width')) || photo.img.naturalWidth;
    const h = Number(photo.img.getAttribute('height')) || photo.img.naturalHeight;
    return w && h ? w / h : 1.5;
  }

  tile(photo, i, extra = 0) {
    const ratio = this.ratio(photo);
    return (
      <button
        type="button"
        className="PhotoMosaic-tile"
        style={{ flexGrow: ratio, aspectRatio: String(ratio) }}
        aria-label={i + 1 + '. fotoğrafı büyüt'}
        onclick={(e) => this.card && this.card.toggleExif(e, photo.id)}
      >
        <img
          src={photo.img.currentSrc || photo.img.src}
          alt={photo.img.alt}
          loading="lazy"
          decoding="async"
          onload={(e) => {
            // Ölçüsü yazılı olmayan eski görselin oranı yüklenince öğrenilir
            if (photo.img.getAttribute('width') || photo.sized) e.redraw = false;
            else {
              photo.sized = true;
              photo.img.setAttribute('width', e.target.naturalWidth);
              photo.img.setAttribute('height', e.target.naturalHeight);
            }
          }}
        />
        {extra ? <span className="PhotoMosaic-more">+{extra}</span> : null}
      </button>
    );
  }

  view() {
    const { photos, post, SpotterImageCard } = this.attrs;
    const shown = photos.slice(0, MAX);
    const extra = photos.length - shown.length;
    const tiles = shown.map((p, i) => this.tile(p, i, i === MAX - 1 ? extra : 0));
    let rows;

    if (shown.length === 3) {
      const [a, b, c] = shown.map((p) => this.ratio(p));
      rows = (
        <div className="PhotoMosaic-row">
          <div className="PhotoMosaic-side" style={{ flexGrow: a }}>{tiles[0]}</div>
          <div className="PhotoMosaic-side" style={{ flexGrow: 1 / (1 / b + 1 / c) }}>{tiles[1]}{tiles[2]}</div>
        </div>
      );
    } else {
      rows = [tiles.slice(0, 2), tiles.slice(2)].filter((r) => r.length).map((r) => <div className="PhotoMosaic-row">{r}</div>);
    }

    return (
      <div>
        <div className="PhotoMosaic">{rows}</div>
        {m(SpotterImageCard, { photoId: photos[0].id, post, disableImage: true, oncreate: (v) => (this.card = v.state) })}
      </div>
    );
  }
}
