import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';
import { shortTagName } from '../../utils/newDesign';
import tagPhoto, { categories, brands } from './tagPhoto';

const to = (t) => app.route('tag', { tags: t.slug() });

/**
 * Yan yana, eşit genişlikte kategoriler. Üstüne gelinen ya da odaklanan genişler, biraz öne çıkar; açıklaması ve alt
 * kategorileri o zaman görünür. Fare çekilince hepsi yeniden eşitlenir.
 */
export default class CategoryPanorama extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.on = -1;
  }

  view() {
    const { vehicles, rest } = categories();
    const panes = [...vehicles, ...rest.slice(0, 3)];
    const close = () => { this.on = -1; };
    return (
      <nav className="Ua-pano" aria-label="Kategoriler" style={{ '--n': panes.length }} onmouseleave={close}>
        {panes.map((t, i) => {
          const plain = i >= vehicles.length;
          const photo = plain ? '' : tagPhoto(t, 1024);
          const subs = plain ? [] : brands(t).slice(0, 5);
          const open = () => { this.on = i; };
          return (
            <div
              key={t.id()}
              className={'Ua-pane' + (this.on === i ? ' is-on' : '') + (plain ? ' is-plain' : '') + (subs.length ? ' has-subs' : '')}
              onmouseenter={open}
              onfocusin={open}
              onfocusout={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}
            >
              {photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : null}
              <Link className="Ua-paneMain" href={to(t)}>
                {plain ? <i className={'icon ' + (t.icon() || 'far fa-comments')} aria-hidden="true"></i> : null}
                <b>{t.name()}</b>
                <small>{t.discussionCount()} konu</small>
                {t.description() ? <span className="Ua-paneText"><span>{t.description()}</span></span> : null}
              </Link>
              {subs.length ? <div className="Ua-paneSubs">{subs.map((c) => <Link href={to(c)}>{shortTagName(c)}</Link>)}</div> : null}
            </div>
          );
        })}
      </nav>
    );
  }
}
