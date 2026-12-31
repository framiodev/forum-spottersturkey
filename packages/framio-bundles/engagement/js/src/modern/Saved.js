import app from 'flarum/forum/app';
import Link from 'flarum/common/components/Link';
import DiscussionList from 'flarum/forum/components/DiscussionList';
import collections from '../bookmarks/forum/collections';
import CollectionModal from '../bookmarks/forum/components/CollectionModal';
import { icon, say } from './util';

/** Kaydettiklerin sayfası ve "Kaydet" penceresi (yeni tasarım) */

const Photo = {
  view: ({ attrs: { src, ...rest } }) => <img src={src} alt="" loading="lazy" {...rest} />,
};

/** Mesajın fotoğrafları: önce mesajla gelen kayıtlar, eski mesajlarda metindeki görseller */
function photosOf(post) {
  const data = post.attribute('photoData');
  const known = data ? Object.values(data) : [];
  const box = document.createElement('div');
  box.innerHTML = post.contentHtml() || '';
  const inText = Array.from(box.querySelectorAll('img:not(.emoji)')).map((i) => i.getAttribute('src') || i.dataset.src).filter(Boolean);
  if (known.length) {
    const order = Array.from(box.querySelectorAll('[data-id]')).map((e) => e.dataset.id);
    known.sort((a, b) => order.indexOf(String(a.id)) - order.indexOf(String(b.id)));
    return known.map((x) => ({ id: x.id, src: x.path || x.url, thumb: x.thumb_url || x.path, exif: x.exif_data || {}, original: x.original_path }));
  }
  return inText.map((src) => ({ src, thumb: src, exif: {} }));
}

const plain = (html) => { const d = document.createElement('div'); d.innerHTML = html || ''; return d.textContent.replace(/\s+/g, ' ').trim(); };

const cache = new WeakMap();
function entry(post) {
  if (!cache.has(post)) {
    const photos = photosOf(post);
    const split = window.FramioShowcase && window.FramioShowcase.splitPost;
    const fields = photos.length && split ? split(post.contentHtml(), [photos[0].thumb, photos[0].src]).fields : [];
    const f = (k) => (fields.find((x) => x.key === k) || {}).value || '';
    const [, place, year] = /^(.*?)\s*[/|]\s*['’‘`]?\s*(\d{2,4})$/.exec(f('place')) || [null, f('place'), ''];
    const clean = place.replace(/[\s\-–/|]+$/, '');
    cache.set(post, { photos, company: f('company'), plate: f('plate'), model: f('model'), place: clean, year: year ? '’' + year.slice(-2) : '' });
  }
  return cache.get(post);
}

/** Büyük pencere açıkken klavye ve sayfa kaydırması */
const Keys = {
  oncreate({ attrs, state }) {
    state.on = (e) => {
      const act = { Escape: attrs.close, ArrowLeft: () => state.step(-1), ArrowRight: () => state.step(1) }[e.key];
      if (act && !app.modal.modalList.length) { act(); m.redraw(); }
    };
    document.addEventListener('keydown', state.on);
    document.body.classList.add('SpottersGallery-NoScroll');
  },
  onremove({ state }) {
    document.removeEventListener('keydown', state.on);
    document.body.classList.remove('SpottersGallery-NoScroll');
  },
  view({ attrs, state, children }) { state.step = attrs.step; return children; },
};

/** Sitenin ortak büyük fotoğraf penceresi */
function viewer(p) {
  const Viewer = window.FramioShowcase && window.FramioShowcase.Viewer;
  const v = p.viewing;
  if (!v || !Viewer) return null;
  const list = p.wall.filter((x) => entry(x).photos.length);
  const post = v.post;
  const { photos } = entry(post);
  const user = post.user();
  const topic = post.discussion();
  const e = photos[v.i].exif;
  const step = (d) => {
    const next = list[list.indexOf(post) + d];
    if (v.i + d >= 0 && v.i + d < photos.length) v.i += d;
    else if (next) p.viewing = { post: next, i: d > 0 ? 0 : entry(next).photos.length - 1 };
  };
  const href = topic ? app.route.discussion(topic, post.number()) : '';
  const close = () => (p.viewing = null);
  return (
    <Keys step={step} close={close}><Viewer
      title={topic ? topic.title() : ''}
      author={user ? { name: user.displayName(), href: app.route.user(user), avatar: user.avatarUrl() } : { name: '' }}
      topic={topic ? { title: topic.title(), href } : null}
      topics={[]}
      html={post.contentHtml()}
      postId={post.id()}
      exif={{ camera: e.model ? [e.make, e.model].filter((x, i, a) => x && !(i === 0 && a[1] && a[1].startsWith(x))).join(' ') : '', lens: e.lens, exposure: e.exposure, aperture: e.aperture, iso: e.iso, focal: e.focal, date: e.date, lat: e.lat, lon: e.lon }}
      photos={photos}
      index={v.i}
      onphoto={(i) => (v.i = i)}
      onstep={step}
      onclose={close}
      shareUrl={window.location.origin + href}
    /></Keys>
  );
}

function card(p, post) {
  const x = entry(post);
  const topic = post.discussion();
  const user = post.user();
  const href = topic ? app.route.discussion(topic, post.number()) : '#';
  const known = x.company || x.plate || x.model;
  return (
    <article key={post.id()} className={x.photos.length ? '' : 'is-text'}>
      {x.photos.length ? (
        <a className="Ek-savedPhoto" href={href} onclick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); p.viewing = { post, i: 0 }; }}>
          <Photo src={x.photos[0].thumb} />
        </a>
      ) : <Link className="Ek-savedText" href={href}>{plain(post.contentHtml()).slice(0, 260)}</Link>}
      <div className="Ek-kunye">
        {known ? [
          x.company || x.plate ? <span>{x.company ? <b>{x.company}</b> : null}{x.company && x.plate ? <u></u> : null}{x.plate}</span> : <span><b>{x.model}</b></span>, <span>{x.place}</span>,
          <span>{x.company || x.plate ? x.model : ''}</span>, <span>{x.year}</span>,
        ] : <span><b>{topic ? topic.title() : ''}</b></span>}
      </div>
      <footer>
        <Link href={href}>{topic && known ? topic.title() : 'Mesaja git'}</Link>
        <span>{user ? user.displayName() : ''}</span>
        <button type="button" title="Kitaplığı değiştir ya da kaydı kaldır" aria-label="Kitaplığı değiştir ya da kaydı kaldır" onclick={() => app.modal.show(CollectionModal, { post, onchanged: () => p.reload() })}>{icon('bookmark')}</button>
      </footer>
    </article>
  );
}

function shelf(p) {
  const list = collections.list || [];
  const newest = p.firstCover;
  const tile = (id, name, cover, count, kind) => (
    <button type="button" className={(p.collectionId === id ? 'is-on ' : '') + (cover ? '' : 'is-blank')} aria-pressed={String(p.collectionId === id)} onclick={() => p.go(id)}>
      <span>{cover ? <Photo src={cover} /> : icon(kind)}</span>
      <p><b>{name}</b>{count === null ? null : <small>{count}</small>}</p>
    </button>
  );
  return (
    <div className="Ek-shelf">
      {tile(null, 'Tümü', newest, null, 'bookmark')}
      {list.map((c) => tile(c.id, c.name, c.cover, c.count, 'images'))}
      {p.naming === 'new' ? (
        <form className="is-new" onsubmit={(e) => { e.preventDefault(); p.saveName(); }}>
          <span><input type="text" maxlength="80" placeholder="Kitaplığın adı" aria-label="Kitaplığın adı" value={p.name} oncreate={(v) => v.dom.focus()} oninput={(e) => (p.name = e.target.value)} onkeydown={(e) => { if (e.key === 'Escape') p.naming = null; }} /></span>
          <p><button type="submit" disabled={!p.name.trim() || p.saving}>Oluştur</button><button type="button" onclick={() => (p.naming = null)}>Vazgeç</button></p>
        </form>
      ) : (
        <button type="button" className="is-blank is-new" onclick={() => { p.naming = 'new'; p.name = ''; }}><span>{icon('plus')}</span><p><b>Yeni kitaplık</b></p></button>
      )}
    </div>
  );
}

function shelfHead(p) {
  const c = (collections.list || []).find((x) => x.id === p.collectionId);
  if (!c) return <div className="Ek-shelfHead"><h2>Bütün kaydettikleriniz</h2></div>;
  return (
    <div className="Ek-shelfHead">
      {p.naming === 'edit' ? (
        <form onsubmit={(e) => { e.preventDefault(); p.saveName(); }}>
          <input type="text" maxlength="80" aria-label="Kitaplığın yeni adı" value={p.name} oncreate={(v) => { v.dom.focus(); v.dom.select(); }} oninput={(e) => (p.name = e.target.value)} onkeydown={(e) => { if (e.key === 'Escape') p.naming = null; }} />
          <button type="submit" disabled={!p.name.trim() || p.saving}>Kaydet</button>
          <button type="button" onclick={() => (p.naming = null)}>Vazgeç</button>
        </form>
      ) : [
        <h2>{c.name}</h2>,
        <span>{c.count} mesaj</span>,
        <button type="button" onclick={() => { p.naming = 'edit'; p.name = c.name; }}>Adını değiştir</button>,
        <button type="button" onclick={() => {
          if (window.confirm(`“${c.name}” kitaplığı silinsin mi? İçindeki mesajlar Tümü’nde kalır.`)) collections.remove(c.id).then(() => p.go(null));
        }}>Sil</button>,
      ]}
    </div>
  );
}

/** p: BookmarksPage */
export function savedPage(p) {
  const onPosts = p.tab === 'posts';
  const s = p.posts;
  p.wall = onPosts ? s.getPages().flatMap((x) => x.items).filter((x) => x && x.bookmarked() !== false) : [];
  if (onPosts && !p.collectionId && p.wall.length) { const first = p.wall.find((x) => entry(x).photos.length); if (first) p.firstCover = entry(first).photos[0].thumb; }
  const tab = (name, label) => <Link href={p.tabHref(name)} className={p.tab === name ? 'is-on' : ''} aria-current={p.tab === name ? 'page' : undefined}>{label}</Link>;
  return (
    <div className="Ek-saved">
      <header><div><h1>Kaydettikleriniz</h1><nav>{tab('posts', 'Mesajlar')}{tab('discussions', 'Konular')}</nav></div></header>
      <main>
        {onPosts ? [
          shelf(p),
          shelfHead(p),
          s.isInitialLoading() ? <p className="Ek-none">Kaydettikleriniz geliyor</p>
            : p.wall.length ? <div className="Ek-savedWall">{p.wall.map((x) => card(p, x))}</div>
              : <p className="Ek-none">{p.collectionId ? 'Bu kitaplık boş. Mesajın üç nokta menüsünden “Kitaplığa kaydet” ile ekleyebilirsiniz.' : 'Henüz mesaj kaydetmediniz. Beğendiğiniz mesajın üç nokta menüsünden kaydedebilirsiniz.'}</p>,
          s.hasNext() ? <button type="button" className="Ek-more" disabled={s.isLoadingNext()} onclick={() => s.loadNext()}>{s.isLoadingNext() ? 'Yükleniyor' : 'Daha fazla'}</button> : null,
        ] : <div className="Ek-savedTopics">{p.discussions.isInitialLoading() || p.discussions.hasItems() ? <DiscussionList state={p.discussions} /> : <p className="Ek-none">Henüz konu kaydetmediniz. Konunun sağındaki “Yer imi” ile kaydedebilirsiniz.</p>}</div>}
      </main>
      {viewer(p)}
    </div>
  );
}

/** p: CollectionModal */
export function saveBody(p) {
  const post = p.attrs.post;
  const saved = post.bookmarked();
  const current = post.attribute('bookmarkCollectionId') ?? null;
  const list = collections.list;
  const row = (id, name, note, cover) => {
    const on = saved && current === id;
    return (
      <button type="button" className={on ? 'is-on' : ''} aria-pressed={String(!!on)} disabled={p.busyId !== undefined} onclick={() => p.pick(id)}>
        <span>{cover ? <Photo src={cover} /> : icon(id === null ? 'bookmark' : 'images')}</span>
        <div><b>{name}</b><small>{note}</small></div>
        {p.busyId === id ? icon('spinner fa-spin') : on ? icon('check') : null}
      </button>
    );
  };
  return (
    <div className="Ek-save">
      <div className="Ek-saveList">
        {row(null, 'Yalnız kaydet', 'Kitaplığa koymadan')}
        {list ? list.map((c) => row(c.id, c.name, `${c.count} mesaj`, c.cover)) : <p className="Ek-none">Kitaplıklarınız geliyor</p>}
      </div>
      <form onsubmit={(e) => { e.preventDefault(); p.create(); }}>
        <input type="text" maxlength="80" placeholder="Yeni kitaplığın adı" aria-label="Yeni kitaplığın adı" value={p.newName} oninput={(e) => (p.newName = e.target.value)} />
        <button type="submit" disabled={!p.newName.trim() || p.creating}>Oluştur</button>
      </form>
      {saved ? <button type="button" className="Ek-unsave" onclick={() => p.unsave()}>Kaydı kaldır</button> : null}
    </div>
  );
}

export const nameFailed = () => say('error', 'Kitaplık kaydedilemedi. Yeniden deneyin.');
