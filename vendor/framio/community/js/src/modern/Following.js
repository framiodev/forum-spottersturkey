import app from 'flarum/forum/app';
import Link from 'flarum/common/components/Link';
import DiscussionList from 'flarum/forum/components/DiscussionList';
import { getDefaultFollowingFiltering } from '../follow-tags/forum/utils/getDefaultFollowingFiltering';
import { Band, Pick, icon, latest } from './util';

/** "Takip ettiklerin" sayfası ve kategoride "Takip et" penceresi (yeni tasarım) */

export const LEVELS = [
  ['not_follow', 'Takip etme', 'Yalnız adınız geçince haber gelir'],
  ['follow', 'Yeni konular', 'Yeni konu açılınca haber gelir'],
  ['lurk', 'Her mesaj', 'Yeni konularda ve yanıtlarda haber gelir'],
  ['ignore', 'Sessiz', 'Bu kategoriden hiç haber gelmez'],
  ['hide', 'Gizle', 'Konuları Bütün konular listesinde görünmez'],
];

const busy = {};
export function setLevel(tag, level) {
  if (busy[tag.id()]) return Promise.resolve();
  busy[tag.id()] = true;
  return tag.save({ subscription: level }).catch(() => {}).then(() => { busy[tag.id()] = false; m.redraw(); });
}

const page = { loaded: false, open: {} };
function loadTags() {
  if (page.loaded) return;
  page.loaded = 'busy';
  app.store.find('tags', { include: 'children,parent' }).then(() => { page.loaded = true; }).catch(() => { page.loaded = false; page.failed = true; }).then(() => m.redraw());
}

function tagRow(tag, photos, child) {
  const level = tag.subscription() || 'not_follow';
  const kids = child ? [] : app.store.all('tags').filter((t) => t.isChild() && t.parent() === tag && !t.isHidden()).sort((a, b) => a.position() - b.position());
  const x = child ? null : photos(tag.id()).photos[0];
  const followed = kids.filter((t) => t.subscription()).length;
  const open = page.open[tag.id()];
  return m.fragment({ key: tag.id() }, [
    <article className={'Tp-tag' + (child ? ' is-child' : '')}>
      {child ? null : <Link href={app.route.tag(tag)} tabindex="-1" aria-hidden="true">{x ? <img src={x.src} alt="" loading="lazy" style={x.ratio ? { aspectRatio: String(x.ratio) } : {}} /> : <span className="Tp-nophoto"></span>}</Link>}
      <div>
        <h2><Link href={app.route.tag(tag)}>{tag.name()}</Link></h2>
        <p>{tag.discussionCount() || 0} konu{kids.length ? <button type="button" aria-expanded={String(!!open)} onclick={() => (page.open[tag.id()] = !open)}>{open ? 'Alt kategorileri kapat' : `${kids.length} alt kategori${followed ? `, ${followed} takipte` : ''}`}</button> : null}</p>
      </div>
      <Pick className={'is-right' + (level === 'not_follow' ? ' is-quiet' : '')} disabled={busy[tag.id()]} label={level === 'not_follow' ? 'Takip etmiyorsunuz' : LEVELS.find((l) => l[0] === level)[1]} options={LEVELS.map(([k, n, d]) => [k, n, d, k === 'hide' && tag.isHidden()])} value={level} onchange={(k) => setLevel(tag, k)} />
    </article>,
    open ? <div className="Tp-kids">{kids.map((t) => tagRow(t, photos, true))}</div> : null,
  ]);
}

export function followingPage() {
  const onTags = m.route.param('sekme') === 'kategoriler';
  const state = app.discussions;
  const mode = state.followTags || getDefaultFollowingFiltering();
  const base = app.route('following');
  if (onTags) loadTags();
  const tags = app.store.all('tags').filter((t) => !t.isChild() && t.position() !== null && !t.isHidden()).sort((a, b) => a.position() - b.position());
  const photos = onTags ? latest('tags', tags.map((t) => t.id())) : null;
  const tab = (href, name, on) => <Link href={href} className={on ? 'is-on' : ''} aria-current={on ? 'page' : undefined}>{name}</Link>;
  const empty = !state.isInitialLoading() && !state.isLoading() && !state.hasItems();
  return (
    <div className="Tp-page Tp-following">
      <Band
        title="Takip ettikleriniz"
        tabs={[tab(base, 'Konular', !onTags), tab(base + '?sekme=kategoriler', 'Kategoriler', onTags)]}
        end={onTags ? null : [
          <button type="button" onclick={() => app.session.user.save({ markedAllAsReadAt: new Date() })}>Hepsini okundu say</button>,
          <Pick className="is-right" label={mode === 'tags' ? 'Takip ettiğiniz kategorilerden' : 'Takip ettiğiniz konular'} value={mode} options={[['none', 'Takip ettiğiniz konular'], ['tags', 'Takip ettiğiniz kategorilerden']]} onchange={(k) => { state.followTags = k; state.refresh(); }} />,
        ]}
      />
      <main>
        {onTags ? (tags.length ? tags.map((t) => tagRow(t, photos)) : [<p className="Tp-none">{page.failed ? 'Kategoriler alınamadı. Sayfayı yenileyin.' : 'Kategoriler geliyor'}</p>])
          : empty ? <p className="Tp-none">{mode === 'tags' ? 'Takip ettiğiniz kategorilerde konu yok. Kategoriler sekmesinden seçebilirsiniz.' : 'Henüz konu takip etmiyorsunuz. Konunun sağındaki “Takip Et” ile başlayabilirsiniz.'}</p>
            : <div className="Ek-savedTopics"><DiscussionList state={state} /></div>}
      </main>
    </div>
  );
}

/** SubscriptionModal'ın içi: seçince kaydedilir ve kapanır */
export function levelList(p) {
  const tag = p.attrs.model;
  const now = tag.subscription() || 'not_follow';
  return (
    <div className="Tp-levels">
      {LEVELS.map(([k, name, note]) => (
        <button type="button" className={k === now ? 'is-on' : ''} aria-pressed={String(k === now)} disabled={p.loading() || (k === 'hide' && tag.isHidden())} onclick={() => p.saveSubscription(k)}><span><b>{name}</b><small>{note}</small></span>{k === now ? icon('check') : null}</button>
      ))}
    </div>
  );
}
