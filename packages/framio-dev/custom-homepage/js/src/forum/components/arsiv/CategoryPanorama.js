import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';
import { shortTagName } from '../../utils/newDesign';
import tagPhoto, { categories, brands } from './tagPhoto';

const to = (t) => app.route('tag', { tags: t.slug() });

/** Sahneye bitişik, kenardan kenara kategoriler; üstüne gelinen ya da odaklanan açılır. Açılışta ilki açık. */
export default class CategoryPanorama extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.on = 0;
  }

  view() {
    const { vehicles, rest } = categories();
    return (
      <nav className="Ua-pano" aria-label="Kategoriler">
        {vehicles.map((t, i) => {
          const photo = tagPhoto(t, 1024);
          const open = () => { this.on = i; };
          return (
            <div key={t.id()} className={'Ua-pane' + (this.on === i ? ' is-on' : '')} onmouseenter={open} onfocusin={open}>
              {photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : null}
              <Link className="Ua-paneMain" href={to(t)}>
                <b>{shortTagName(t)}</b>
                <small>{t.discussionCount()} konu</small>
              </Link>
              <div className="Ua-paneSubs">{brands(t).slice(0, 5).map((c) => <Link href={to(c)}>{shortTagName(c)}</Link>)}</div>
            </div>
          );
        })}
        {rest.length ? (
          <div className="Ua-paneRest">
            {rest.slice(0, 3).map((t) => (
              <Link href={to(t)}>
                <i className={'icon ' + (t.icon() || 'far fa-comments')} aria-hidden="true"></i>
                <span><b>{shortTagName(t)}</b><small>{t.discussionCount()} konu</small></span>
              </Link>
            ))}
          </div>
        ) : null}
      </nav>
    );
  }
}
