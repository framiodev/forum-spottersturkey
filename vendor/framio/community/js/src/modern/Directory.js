import app from 'flarum/forum/app';
import Avatar from 'flarum/common/components/Avatar';
import Dropdown from 'flarum/common/components/Dropdown';
import Link from 'flarum/common/components/Link';
import Group from 'flarum/common/models/Group';
import UserControls from 'flarum/forum/utils/UserControls';
import { gambitFor } from '../user-directory/forum/utils/groupGambit';
import { Band, Pick, icon, latest, people } from './util';

/** Üyeler sayfası (yeni tasarım). p: UserDirectoryPage; liste ve sayfalama UserDirectoryListState'tedir. */

const SORTS = { most_photos: 'En çok fotoğraf', newest: 'En yeni üyeler', oldest: 'En eski üyeler', username_az: 'Ada göre', seen_recent: 'Son görülenler', most_discussions: 'En çok konu açan' };
const DEFAULT = 'most_photos';
const EXTRA = { most_photos: '-photoCount' };

/** İlk açılış: adresteki arama, unvan ve sıralama */
export function initDirectory(p) {
  const q = m.route.param('q') || '';
  p.sort = SORTS[m.route.param('sort')] ? m.route.param('sort') : DEFAULT;
  p.group = p.enabledSpecialGroupFilters['flarum-suspend'] ? 'suspended' : p.enabledGroupFilters[0] || '';
  // Unvan süzgeci metinden ayrılır, geri kalanı aramadır
  p.text = q.replace(/(^|\s)\S+:\S+/g, ' ').trim();
  // Sunucunun hazır listesi başka sırada; yenisi istenir
  app.preloadedApiDocument();
  // "photoCount" sıralaması custom-homepage'den gelir, sortMap'te yoktur
  const params = p.state.requestParams;
  p.state.requestParams = function () { const out = params.call(this); if (EXTRA[p.sort]) out.sort = EXTRA[p.sort]; return out; };
  load(p);
}

function query(p) {
  return [p.text.trim(), p.group === 'suspended' ? 'is:suspended' : p.group ? gambitFor(p.group) : ''].filter(Boolean).join(' ');
}

function load(p) {
  const q = query(p);
  const params = { q: q || undefined, sort: p.sort === DEFAULT ? undefined : p.sort };
  window.history.replaceState(window.history.state, '', app.route('fof_user_directory', params));
  p.state.refreshParams({ q, sort: p.sort }, 1);
}

const pick = (p, id) => () => { p.group = id; load(p); };

function row(user, photos, big) {
  const { roles, summary } = people();
  const data = photos(user.id());
  const href = app.route.user(user);
  const controls = UserControls.controls(user, { attrs: { user } }).toArray();
  const bio = user.attribute('bio');
  if (!big) {
    return (
      <Link key={user.id()} href={href} className="Tp-small"><Avatar user={user} /><span><b>{user.displayName()}</b><small>{summary(user, 0)}</small></span></Link>
    );
  }
  return (
    <article key={user.id()} className="Tp-member">
      <Link href={href} className={user.isOnline() ? 'Tp-face is-online' : 'Tp-face'} tabindex="-1" aria-hidden="true"><Avatar user={user} /></Link>
      <div>
        <h2><Link href={href}>{user.displayName()}</Link>{controls.length ? <Dropdown className="Tp-more" buttonClassName="Button" icon="fas fa-ellipsis-h" label="" accessibleToggleLabel={`${user.displayName()}: işlemler`}>{controls}</Dropdown> : null}</h2>
        {roles(user)}
        <p className="is-muted">{summary(user, data.count)}</p>
        {bio && !/https?:/.test(bio) ? <p className="Tp-bio">{bio}</p> : null}
      </div>
      <div className="Tp-photos">
        {data.photos.map((x) => <Link href={app.route('discussion', { id: x.discussion, near: x.number })}><img src={x.src} alt="" loading="lazy" style={x.ratio ? { aspectRatio: String(x.ratio) } : {}} /></Link>)}
      </div>
    </article>
  );
}

export function directoryPage(p) {
  const { state } = p;
  const users = state.getPages().flatMap((x) => x.items);
  const photos = latest('users', users.map((u) => u.id()));
  // En çok fotoğrafa göre sıralıyken fotoğrafsızlar sona gelir: onlar küçük, ayrı listede
  const empty = (u) => p.sort === DEFAULT && photos(u.id()).count === 0;
  const main = users.filter((u) => !empty(u));
  const rest = users.filter(empty);
  const groups = app.store.all('groups').filter((g) => ![Group.GUEST_ID, Group.MEMBER_ID].includes(g.id()) && !g.isHidden());
  const loading = state.isInitialLoading() || state.isLoading();
  const sorts = Object.keys(SORTS).filter((k) => k in state.sortMap() || k === DEFAULT).map((k) => [k, SORTS[k]]);
  const mail = p.actionItems().toArray().find((i) => i.itemName === 'fof-mailing');
  const tab = (id, name) => <button type="button" className={p.group === id ? 'is-on' : ''} aria-pressed={String(p.group === id)} onclick={pick(p, id)}>{name}</button>;

  return (
    <div className="Tp-page">
      <Band
        title="Üyeler"
        side={<label className="Tp-search">{icon('search')}<input type="search" placeholder="Üye ara" value={p.text} oninput={(e) => { p.text = e.target.value; clearTimeout(p.timer); p.timer = setTimeout(() => load(p), 350); }} /></label>}
        tabs={[tab('', 'Hepsi'), groups.map((g) => tab(g.id(), g.namePlural())), p.canFilterSuspended() ? tab('suspended', 'Uzaklaştırılanlar') : null, app.routes['members.map'] ? <Link href={app.route('members.map')}>Harita</Link> : null]}
        end={[mail ? <button type="button" onclick={mail.attrs.onclick}>Toplu e-posta</button> : null, <Pick className="is-right" label={SORTS[p.sort]} options={sorts} value={p.sort} onchange={(k) => { p.sort = k; load(p); }} />]}
      />
      <main>
        {main.map((u) => row(u, photos, true))}
        {rest.length ? [<h3 className="Tp-sub">Henüz fotoğraf paylaşmayanlar</h3>, <div className="Tp-smalls">{rest.map((u) => row(u, photos, false))}</div>] : null}
        {!users.length ? <p className="Tp-none">{loading ? 'Üyeler geliyor' : 'Bu aramayla üye bulunamadı.'}</p> : null}
        {state.hasNext() ? <button type="button" className="Tp-loadMore" disabled={loading || state.isLoadingNext()} onclick={() => state.loadNext()}>{state.isLoadingNext() ? 'Yükleniyor' : 'Daha fazla üye'}</button> : null}
      </main>
    </div>
  );
}
