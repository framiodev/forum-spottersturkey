import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';
import { shortTagName } from '../utils/newDesign';

const order = (a, b) => (a.position() ?? 999) - (b.position() ?? 999);

/**
 * Kategori adı ve yanındaki açılır menü (portfolyodakinin aynısı): solda ana kategoriler, sağda açık olanın alt kategorileri.
 * attrs.slug: açık kategorinin kısa adı, attrs.title
 */
export default class CategoryTitle extends Component {
  oncreate(vnode) {
    super.oncreate(vnode);
    this.outside = (e) => {
      if (!this.open || this.element.contains(e.target)) return;
      this.open = false;
      m.redraw();
    };
    this.escape = (e) => {
      if (!this.open || e.key !== 'Escape') return;
      this.open = false;
      this.element.querySelector('h1 button').focus();
      m.redraw();
    };
    document.addEventListener('mousedown', this.outside);
    document.addEventListener('focusin', this.outside);
    document.addEventListener('keydown', this.escape);
  }

  onremove(vnode) {
    super.onremove(vnode);
    document.removeEventListener('mousedown', this.outside);
    document.removeEventListener('focusin', this.outside);
    document.removeEventListener('keydown', this.escape);
  }

  toggle() {
    this.open = !this.open;
  }

  menu(tags, current) {
    const root = current.parent() || current;
    const subs = tags.filter((t) => t.parent() && t.parent().id() === root.id()).sort(order);
    // false dönerse Mithril geçişi bırakır ve sayfa baştan yüklenir
    const close = () => {
      this.open = false;
    };
    const link = (tag, on) => (
      <Link href={app.route('tag', { tags: tag.slug() })} className={on ? 'is-on' : ''} aria-current={on ? 'page' : undefined} title={tag.name()} onclick={close}>
        <span>{shortTagName(tag)}</span>
        {on ? <i aria-hidden="true"></i> : null}
      </Link>
    );

    return (
      <div className={'CatTitle-menu' + (subs.length ? '' : ' is-single')}>
        <nav aria-label="Ana kategoriler">
          <h2>Ana kategoriler</h2>
          <Link href={app.route('tags')} className="is-all" onclick={close}><span>Bütün kategoriler</span></Link>
          {tags
            .filter((t) => !t.parent() && t.position() !== null)
            .sort(order)
            .map((t) => link(t, t.id() === root.id()))}
        </nav>
        {subs.length ? (
          <nav aria-label={root.name() + ' kategorileri'}>
            <h2>{shortTagName(root)} kategorileri</h2>
            <div>{subs.map((t) => link(t, t.id() === current.id()))}</div>
          </nav>
        ) : null}
      </div>
    );
  }

  view() {
    const { slug, title } = this.attrs;
    const tags = app.store.all('tags');
    const current = tags.find((t) => t.slug() === slug);
    if (!current) return <div className="CatTitle"><h1>{title}</h1></div>;

    return (
      <div className={'CatTitle' + (this.open ? ' is-open' : '')}>
        <h1>
          <button type="button" aria-expanded={String(!!this.open)} title="Kategoriler" onclick={() => this.toggle()}>
            {title} <i className="icon fas fa-chevron-down" aria-hidden="true"></i>
          </button>
        </h1>
        {this.open ? this.menu(tags, current) : null}
      </div>
    );
  }
}
