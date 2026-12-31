import app from 'flarum/forum/app';
import Avatar from 'flarum/common/components/Avatar';
import Link from 'flarum/common/components/Link';
import humanTime from 'flarum/common/utils/humanTime';
import { dismissFlags, flagInfo, icon, kit, say, splitPost } from './util';
import { openAct } from './ActModal';

/**
 * İnceleme sayfası (/flags, yeni tasarım): solda bildirilen ve onay bekleyen mesajlar, sağda seçilenin tamamı ve işlemleri.
 * Sayfayı custom-homepage çizer (pages.js), içerik buradan gelir: window.FramioModeration.
 */
const q = { items: [], loading: false, more: false, failed: false, tab: '', order: 'createdAt', id: null, busy: false, at: 0 };
const LIMIT = 30;

function load(more) {
  if (q.loading) return;
  q.loading = true;
  q.failed = false;
  app.store
    .find('flags', { sort: q.order, page: { limit: LIMIT, offset: more ? q.items.length : 0 } }, undefined, { errorHandler: () => {} })
    .then((list) => {
      const fresh = [...list].filter((f) => f.post());
      q.items = more ? q.items.concat(fresh.filter((f) => !q.items.includes(f))) : fresh;
      q.more = !!(list.payload && list.payload.links && list.payload.links.next);
      if (app.session.user) app.session.user.pushAttributes({ newFlagCount: 0 });
    })
    .catch(() => (q.failed = true))
    .then(() => { q.loading = false; q.at = Date.now(); m.redraw(); });
}

/** Sayfa her açılışta yeni listeyle başlar */
export const start = () => { Object.assign(q, { tab: '', id: null }); load(); };

/** Mesajın bütün bildirimleri (liste mesaj başına birini verir) ve yetkiler tek mesaj isteğiyle gelir */
const full = {};
function detail(post) {
  const id = post.id();
  if (full[id]) return;
  full[id] = true;
  app.store.find('posts', id, {}, { errorHandler: () => {} }).catch(() => {}).then(() => m.redraw());
}

function done(flag, text) {
  const list = shown();
  const i = list.indexOf(flag);
  const next = list[i + 1] || list[i - 1];
  q.items = q.items.filter((f) => f !== flag);
  q.id = next && next !== flag ? next.id() : null;
  if (text) say('success', text);
}

async function act(flag, kind) {
  const post = flag.post();
  if (q.busy) return;
  if (kind === 'hide' && !window.confirm('Bu mesaj silinsin mi? Konudan geri getirebilirsiniz.')) return;
  q.busy = true;
  try {
    if (kind === 'approve') {
      await post.save({ isApproved: true });
      if (post.number() === 1 && post.discussion()) post.discussion().pushAttributes({ isApproved: true });
    }
    if (kind === 'hide') await post.save({ isHidden: true });
    await dismissFlags(post);
    done(flag, { approve: 'Mesaj onaylandı.', hide: 'Mesaj silindi.', ok: 'Bildirim kapatıldı.' }[kind]);
  } catch (e) {
    // Uyarıyı istek gösterir; mesaj sırada kalır
  }
  q.busy = false;
  m.redraw();
}

const shown = () => q.items.filter((f) => !q.tab || (q.tab === 'onay') === (f.type() === 'approval'));

function about(user, post) {
  if (!user) return 'Hesabı silinmiş';
  const { people } = kit();
  const warned = user.visibleWarningCount && user.visibleWarningCount();
  const n = user.commentCount() || 0;
  return [user.joinTime() ? `${people.monthYearAt(user.joinTime())} katıldı` : null, n ? `${people.count(n)} mesaj` : 'ilk mesajı', typeof warned === 'number' ? (warned ? `${warned} uyarısı var` : 'uyarısı yok') : null].filter(Boolean).join(', ');
}

function item(flag, on) {
  const { Thumb } = kit();
  const post = flag.post();
  const who = post.user();
  const info = flagInfo(flag);
  const d = post.discussion();
  return (
    <button type="button" key={flag.id()} className={'Md-item' + (on ? ' is-on' : '')} aria-pressed={String(on)} onclick={() => (q.id = flag.id())}>
      <span><Thumb kind="posts" id={post.id()} empty={<i className="fas fa-comment" aria-hidden="true"></i>} /></span>
      <span><b>{who ? who.displayName() : 'Silinmiş üye'}</b><span>{info.approval ? info.title : `Bildirim: ${info.title}`}</span><small>{d ? d.title() + ', ' : ''}{humanTime(flag.createdAt())}</small></span>
    </button>
  );
}

function panel(flag) {
  const post = flag.post();
  detail(post);
  const who = post.user();
  const me = app.session.user;
  const all = (post.flags && post.flags()) || [];
  const flags = all.filter(Boolean).length ? all.filter(Boolean) : [flag];
  const approval = flag.type() === 'approval';
  const { photos, rest } = splitPost(post);
  const canWarn = who && me && me.canManageWarnings && me.canManageWarnings();
  const canSuspend = who && who.canSuspend && who.canSuspend();
  return (
    <article key={flag.id()} className="Md-post">
      <header>
        {who ? <Link href={app.route.user(who)}><Avatar user={who} /></Link> : <Avatar user={null} />}
        <div><b>{who ? <Link href={app.route.user(who)}>{who.displayName()}</Link> : 'Silinmiş üye'}</b><small>{about(who, post)}</small></div>
        <Link href={app.route.post(post)}>Konuda gör</Link>
      </header>
      {flags.map((f) => {
        const info = flagInfo(f);
        return <div className="Md-why"><b>{info.title}</b><span>{info.approval ? 'Siz onaylayana kadar üyeler bu mesajı görmez.' : [info.detail ? `“${info.detail}” ` : null, info.by ? `${info.by.displayName()} bildirdi, ` : '', humanTime(f.createdAt())]}</span></div>;
      })}
      {rest ? <div className="Post-body">{m.trust(rest)}</div> : null}
      {photos.length ? (
        <div className={'Md-photos is-' + Math.min(3, photos.length)}>
          {photos.slice(0, 3).map((p, i) => <a href={p.src.replace(/\?w=\d+$/, '')} target="_blank" rel="noopener" aria-label="Fotoğrafı büyük aç"><img src={p.src} alt={p.alt} />{i === 2 && photos.length > 3 ? <span>{photos.length - 3} fotoğraf daha</span> : null}</a>)}
        </div>
      ) : null}
      <footer>
        {approval ? (post.canApprove() !== false ? <button type="button" className="is-main" disabled={q.busy} onclick={() => act(flag, 'approve')}>Onayla</button> : null) : <button type="button" className="is-main" disabled={q.busy} onclick={() => act(flag, 'ok')}>Sorun yok</button>}
        {post.canHide() && !post.isHidden() ? <button type="button" disabled={q.busy} onclick={() => act(flag, 'hide')}>Sil</button> : null}
        {post.isHidden() ? <span>Bu mesaj zaten silinmiş.</span> : null}
        <span className="is-end">
          {canWarn ? <button type="button" onclick={() => openAct({ user: who, post })}>Üyeyi uyar</button> : null}
          {canSuspend ? <button type="button" onclick={() => openAct({ user: who, post, tab: 'suspend' })}>Uzaklaştır</button> : null}
        </span>
      </footer>
    </article>
  );
}

export function queuePage() {
  const { Band } = kit();
  const list = shown();
  const current = list.find((f) => f.id() === q.id) || list[0];
  const n = q.items.filter((f) => f.type() === 'approval').length;
  const plus = q.more ? '+' : '';
  const tab = (key, name, count) => <button type="button" className={q.tab === key ? 'is-on' : ''} aria-pressed={String(q.tab === key)} onclick={() => { q.tab = key; q.id = null; }}>{name}{count ? ` (${count}${plus})` : ''}</button>;
  return (
    <div className="Tp-page Md-page">
      <Band
        title="İnceleme"
        tabs={[tab('', 'Hepsi', q.items.length), tab('onay', 'Onay bekleyenler', n), tab('bildirim', 'Bildirilenler', q.items.length - n)]}
        end={<button type="button" onclick={() => { q.order = q.order === 'createdAt' ? '-createdAt' : 'createdAt'; q.id = null; load(); }}>{q.order === 'createdAt' ? 'En eski önce' : 'En yeni önce'} {icon('arrow-down-short-wide')}</button>}
      />
      <main className={list.length ? 'Md-queue' : ''}>
        {list.length ? (
          <div className="Md-list">
            <div>{list.map((f) => item(f, f === current))}</div>
            {q.more ? <button type="button" className="Tp-loadMore" disabled={q.loading} onclick={() => load(true)}>Daha fazla</button> : null}
          </div>
        ) : <p className="Tp-none">{q.loading || !q.at ? 'Mesajlar geliyor' : q.failed ? 'Liste alınamadı. Sayfayı yenileyin.' : 'İncelenecek mesaj yok.'}</p>}
        {current ? <div>{[panel(current)]}</div> : null}
      </main>
    </div>
  );
}
