import app from 'flarum/forum/app';
import { Face, icon } from './util';

/** Hikâye şeridi ve izleme ekranı (yeni tasarım). Veri, süre ve istekler StoriesBar / StoryViewerModal'dadır. */

const face = (u, className) => <Face name={u.displayName} avatar={u.avatarUrl} className={className} />;

export function storiesBar(bar, state) {
  const user = app.session.user;
  const groups = state.groups || [];
  // Hiç hikâye yokken ekleme düğmesi yalnız Akış'ta durur; konu listesini aşağı itmesin
  if (!groups.length && (!user || m.route.param('sort') !== 'feed')) return null;
  return (
    <div className="Ek-stories">
      {user ? (
        <button type="button" className="is-add" onclick={() => bar.openStudio()}>
          <span className="Ek-ring">{face({ displayName: user.displayName(), avatarUrl: user.avatarUrl() })}<i className="fas fa-plus" aria-hidden="true"></i></span>
          <span>Hikâye ekle</span>
        </button>
      ) : null}
      {groups.map((g, i) => (
        <button type="button" className={g.hasUnviewed ? 'is-new' : ''} aria-label={g.user.displayName + (g.hasUnviewed ? ', izlemediğiniz hikâye var' : '')} onclick={() => state.openViewerAt(i)}>
          <span className="Ek-ring">{face(g.user)}</span>
          <span>{user && String(g.user.id) === String(user.id()) ? 'Hikâyen' : g.user.displayName}</span>
        </button>
      ))}
    </div>
  );
}

export function storyViewer(p, reactions) {
  const g = p.currentGroup();
  const s = p.currentStory();
  if (!g || !s) return null;
  const more = p.groups.slice(p.groupIndex + 1);
  const prev = p.storyIndex > 0 ? g.stories[p.storyIndex - 1] : p.groupIndex > 0 ? p.groups[p.groupIndex - 1].stories.slice(-1)[0] : null;
  const next = g.stories[p.storyIndex + 1] || (more[0] && more[0].stories[0]) || null;
  const hold = (v) => () => { p.paused = v; p.lastTick = Date.now(); };
  const peek = (x, go, label) => (x ? <button type="button" className="Ek-peek" aria-label={label} onclick={go}><img src={x.imageUrl} alt="" />{icon(label === 'Önceki hikâye' ? 'chevron-left' : 'chevron-right')}</button> : <span className="Ek-peek is-empty"></span>);
  return (
    <div className="Modal modal-dialog fade ShareDesk is-story">
      <div className="Sh-window Sh-focus" tabindex="-1" oncreate={(v) => setTimeout(() => v.dom.isConnected && v.dom.focus({ preventScroll: true }), 60)}>
        <div className="Ek-stage">
          {peek(prev, () => p.prevStory(), 'Önceki hikâye')}
          <div className="Ek-story">
            <div className="Ek-bars">{g.stories.map((x, i) => <i><b style={{ width: i < p.storyIndex ? '100%' : i > p.storyIndex ? 0 : Math.min(100, p.progress) + '%' }}></b></i>)}</div>
            <div className="Ek-frame" onpointerdown={hold(true)} onpointerup={() => hold(!!p.stopped)()} onpointerleave={() => hold(!!p.stopped)()}>
              {[<img key={s.id} src={s.imageUrl} alt={s.caption || g.user.displayName + ' hikâyesi'} className={p.imageLoaded ? 'is-loaded' : ''}
                onload={() => { p.imageLoaded = true; p.lastTick = Date.now(); }} onerror={() => { p.imageLoaded = true; p.lastTick = Date.now(); }} />]}
              <button type="button" className="is-back" tabindex="-1" aria-label="Önceki" onclick={() => p.prevStory()}></button>
              <button type="button" tabindex="-1" aria-label="Sonraki" onclick={() => p.nextStory()}></button>
            </div>
          </div>
          {peek(next, () => p.nextStory(), 'Sonraki hikâye')}
        </div>
        <div className="Sh-panel">
          <header className="Ek-storyHead">
            {face(g.user, 'is-big')}
            <div>
              <a href={app.route('user', { username: g.user.username })} onclick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); p.hide(); m.route.set(app.route('user', { username: g.user.username })); }}>{g.user.displayName}</a>
              <small>{s.createdAt ? dayjs(s.createdAt).fromNow() : ''}</small>
            </div>
            <button type="button" aria-label={p.stopped ? 'Devam et' : 'Durdur'} title={p.stopped ? 'Devam et' : 'Durdur'} onclick={() => { p.stopped = !p.stopped; hold(p.stopped)(); }}>{icon(p.stopped ? 'play' : 'pause')}</button>
            <button type="button" className="Sh-x" aria-label="Kapat" onclick={() => p.closeViewer()}>{icon('xmark')}</button>
          </header>
          <div className="Sh-body Ek-storyBody">
            {s.caption ? <p className="Ek-caption">{s.caption}</p> : null}
            {s.discussionSlug ? (
              <button type="button" className="Ek-topic" onclick={() => p.goToDiscussion(s.discussionSlug)}>
                {s.photoUrl ? <img src={s.photoUrl} alt="" /> : null}
                <span><b>{s.discussionTitle}</b><small>Konuya git</small></span>
              </button>
            ) : null}
            {app.session.user ? (
              <div className="Ek-emojis" role="group" aria-label="İfade bırak">
                {reactions.map((e) => <button type="button" className={s.myReaction === e ? 'is-on' : ''} aria-pressed={String(s.myReaction === e)} onclick={() => p.markCurrentViewed(e)}>{e}</button>)}
              </div>
            ) : null}
            {more.length ? (
              <div className="Ek-queue">
                <small>Sıradaki</small>
                {more.map((x, i) => (
                  <button type="button" onclick={() => p.switchTo(p.groupIndex + 1 + i, 0)}>{face(x.user)}<b>{x.user.displayName}</b><small>{x.stories.length} hikâye</small></button>
                ))}
              </div>
            ) : null}
          </div>
          <footer className="Ek-storyFoot">
            <span>{icon('eye')}{s.viewCount ? `${s.viewCount} kişi gördü` : 'Henüz gören yok'}</span>
            {s.canDelete ? <button type="button" onclick={() => p.deleteCurrent()}>Hikâyeyi sil</button> : null}
          </footer>
        </div>
      </div>
    </div>
  );
}
