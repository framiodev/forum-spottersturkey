import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';
import humanTime from 'flarum/common/utils/humanTime';
import latestPhotos from '../utils/latestPhotos';

const SIZE = 20;
const FRESH = 2 * 60 * 1000;
/** Kategori başına tek liste: konudan konuya geçerken yeniden istenmez */
let lists = {};

window.addEventListener('framio:posted', () => (lists = {}));

function load(slug, state, offset) {
  state.busy = true;
  state.failed = false;
  return app.store
    .find('discussions', { filter: slug ? { tag: slug } : {}, sort: '-lastPostedAt', include: ['user', 'lastPostedUser', 'tags'], page: { offset, limit: SIZE } }, undefined, { errorHandler: () => {} })
    .then((found) => {
      const seen = offset ? state.items : [];
      state.items = seen.concat(found.filter((d) => !seen.includes(d)));
      state.next = offset + SIZE;
      state.more = !!(found.payload && found.payload.links && found.payload.links.next);
      state.at = Date.now();
    })
    .catch(() => {
      state.failed = true;
      state.at = Date.now();
    })
    .then(() => {
      state.busy = false;
      m.redraw();
    });
}

/** Konu sayfasının solundan açılan liste: konunun kategorisindeki son konular. Nereden gelinirse gelinsin yüklenir. */
export default class TopicPane extends Component {
  list(slug) {
    const state = lists[slug] || (lists[slug] = { items: [], at: 0 });
    if (!state.busy && Date.now() - state.at > FRESH) load(slug, state, 0);
    return state;
  }

  row(d, current, photos) {
    const photo = photos(d.id()).photos[0];
    const user = d.lastPostedUser() || d.user();
    const at = d.lastPostedAt() || d.createdAt();
    const on = !!current && d.id() === current.id();
    const fresh = app.session.user && d.isUnread() ? d.unreadCount() : 0;
    const to = app.session.user ? Math.min(d.lastPostNumber() || 0, (d.lastReadPostNumber() || 0) + 1) : 0;

    return (
      <li key={d.id()}>
        <Link href={app.route.discussion(d, to)} className={on ? 'is-on' : ''} aria-current={on ? 'page' : undefined}>
          {photo ? <img src={photo.src} alt="" loading="lazy" style={photo.ratio ? { aspectRatio: String(photo.ratio) } : {}} /> : <i className="far fa-comment" aria-hidden="true"></i>}
          <span>
            <b>{d.title()}</b>
            <small>{user ? user.displayName() : 'Silinmiş üye'}{at ? [', ', humanTime(at)] : ''}</small>
            <small>{fresh ? <em>{fresh.toLocaleString('tr-TR')} yeni</em> : `${(d.replyCount() || 0).toLocaleString('tr-TR')} yanıt`}</small>
          </span>
        </Link>
      </li>
    );
  }

  view() {
    const current = app.current.get('discussion');
    // Konu yüklenene kadar eldeki liste kalır
    if (current) this.tag = (current.tags() || []).filter((t) => t && !t.parent())[0] || null;
    else if (this.tag === undefined) return <div className="TopicPane"></div>;

    const slug = this.tag ? this.tag.slug() : '';
    const state = this.list(slug);
    const items = state.items.filter((d) => !d.isHidden());
    const photos = latestPhotos('discussions', items.map((d) => d.id()));
    const name = this.tag ? this.tag.name() : 'Son konular';

    return (
      <div className="TopicPane">
        <header>
          {this.tag ? <Link href={app.route('tag', { tags: slug })}>{name}</Link> : <b>{name}</b>}
          <button type="button" aria-pressed={String(app.pane.pinned)} title={app.pane.pinned ? '' : 'Liste hep açık kalsın'} onclick={() => app.pane.togglePinned()}>
            {app.pane.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle'}
          </button>
        </header>
        {items.length ? <ul>{items.map((d) => this.row(d, current, photos))}</ul> : <p role="status">{state.busy ? 'Konular yükleniyor' : state.failed ? 'Konular alınamadı.' : 'Bu kategoride konu yok.'}</p>}
        {state.failed && !state.busy ? <button type="button" className="TopicPane-more" onclick={() => load(slug, state, 0)}>Yeniden dene</button> : null}
        {state.more && !state.failed ? <button type="button" className="TopicPane-more" disabled={state.busy} onclick={() => load(slug, state, state.next)}>{state.busy ? 'Yükleniyor' : 'Daha fazla göster'}</button> : null}
      </div>
    );
  }
}
