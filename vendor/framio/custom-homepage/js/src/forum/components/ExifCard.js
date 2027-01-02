import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';
import { isArchive, isSidePost } from '../utils/newDesign';
import { FILTERS } from '../utils/photoFeed';

const EMPTY = ['', '-', 'Bilinmiyor', 'Belirtilmemiş', undefined, null];
export const has = (v) => !EMPTY.includes(v);
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

/** "2026:07:19 14:02:11" → ["19 Temmuz 2026", "14:02"] */
export function moment(value) {
  if (!has(value)) return null;
  const p = /^(\d{4})[:-](\d{2})[:-](\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(String(value)) || (/^(\d{2})\.(\d{2})\.(\d{4})(?: (\d{2}:\d{2}))?/.exec(String(value)) || []).slice();
  if (!p.length) return [String(value)];
  const [y, mo, d] = p[1].length === 4 ? [p[1], p[2], p[3]] : [p[3], p[2], p[1]];
  return [Number(d) + ' ' + (MONTHS[mo - 1] || mo) + ' ' + y, p[4]];
}

/**
 * Mesajlardaki çekim bilgileri kartı: fotoğrafın altında makine satırı görünür (folds), tıklayınca gerisi açılır. attrs: exif, folds, open, ontoggle(open)
 */
export default class ExifCard extends Component {
  view() {
    const { exif: e = {}, folds, ontoggle } = this.attrs;
    const open = !folds || this.attrs.open;
    const settings = [
      ['Odak', e.focal],
      ['Diyafram', e.aperture],
      ['Enstantane', e.exposure],
      ['ISO', e.iso],
    ].filter(([, v]) => has(v));
    const date = moment(e.date);
    const map = e.lat && e.lon ? 'https://www.google.com/maps?q=' + e.lat + ',' + e.lon : null;
    if (!has(e.camera) && !settings.length) return <div className="ExifCard-none"></div>;

    // Yan künyede dört değer hep görünür, açılan bölümde tarih, harita ve aynı makine kalır
    const always = folds && isSidePost();
    const values = (
      <dl>
        {settings.map(([label, value]) => (
          <div>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    );

    const gear = [
      <span className="ExifCard-icon"><i className="icon fas fa-camera" aria-hidden="true"></i></span>,
      <span className="ExifCard-gear">
        <strong>{has(e.camera) ? e.camera : 'Çekim bilgileri'}</strong>
        {has(e.lens) ? <span>{e.lens}</span> : null}
      </span>,
    ];

    return (
      <div className={'ExifCard' + (folds ? ' is-folding' : '') + (open ? ' is-open' : '')}>
        {folds ? (
          <button type="button" className="ExifCard-head" aria-expanded={open ? 'true' : 'false'} onclick={() => ontoggle(!open)}>
            {gear}
            <span className="ExifCard-label">Çekim bilgileri</span>
            <span className="ExifCard-chevron"><i className="icon fas fa-chevron-down" aria-hidden="true"></i></span>
          </button>
        ) : (
          <div className="ExifCard-head">{gear}</div>
        )}
        {always && settings.length ? values : null}
        <div className="ExifCard-fold" inert={!open}>
          <div className="ExifCard-body">
            {always ? null : values}
            {date || map ? (
              <div className="ExifCard-when">
                {date ? <span><strong>{date[0]}</strong>{date[1] ? <span>{date[1]}</span> : null}</span> : null}
                {map ? <a href={map} target="_blank" rel="noopener noreferrer">Haritada gör</a> : null}
              </div>
            ) : null}
            {(isArchive() || isSidePost()) && has(e.camera) ? (
              <Link className="ExifCard-same" href={app.route('index', { sort: 'gallery', [FILTERS.camera]: e.camera })}>Bu makineyle çekilenler</Link>
            ) : null}
          </div>
        </div>
      </div>
    );
  }
}
