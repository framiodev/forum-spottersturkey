import app from 'flarum/forum/app';
import Avatar from 'flarum/common/components/Avatar';
import Link from 'flarum/common/components/Link';
import Stream from 'flarum/common/utils/Stream';
import Band from './Band';

/**
 * Ayarlar (yeni tasarım): tek uzun sayfa yerine solda bölümler. Bölüm adresteki ?bolum= ile.
 * Ayarların kendisi çekirdekten ve eklentilerden gelir (SettingsPage.settingsItems); burada yalnız bölümlere dağıtılır.
 */
const SECTIONS = [
  ['hesap', 'Hesap ve güvenlik', ['account']],
  ['bildirimler', 'Bildirimler', ['notifications']],
  ['gorunum', 'Görünüm', ['colorScheme', 'framio-photo-desk', 'framio-carousel-preference', 'device']],
  ['gizlilik', 'Gizlilik', ['privacy', 'realtimeItems', 'friendship']],
  ['yapay-zeka', 'Yapay zekâ', ['framio-personal-ai-settings', 'framio-assistant-settings']],
  ['sosyal', 'Sosyal hesaplarınız', ['framio-social-accounts', 'framio-crosspost-auto']],
  ['takip', 'Takip ve taslaklar', ['fof-follow-tags', 'drafts']],
  ['engellenenler', 'Engelledikleriniz', []],
  ['diger', 'Diğer', null],
];
/** Başlığı karışık olan alanların adı */
const LABELS = {
  account: 'Hesabınız',
  colorScheme: 'Renkler',
  privacy: 'Çevrimiçi görünme',
  realtimeItems: 'Yazma bilgisi',
  friendship: 'Arkadaş sayınız',
  'fof-follow-tags': 'Takip ettikleriniz sayfası',
  'framio-social-accounts': 'Bağlı hesaplarınız',
  developerTokens: 'Geliştirici anahtarları',
  sessions: 'Açık oturumlarınız',
  globalLogout: 'Bütün cihazlardan çıkış',
};
function named(name, vnode) {
  if (LABELS[name] && vnode && vnode.attrs && vnode.attrs.label) vnode.attrs.label = LABELS[name];
  return vnode;
}
const KNOWN = SECTIONS.flatMap((s) => s[2] || []);
const url = (key) => app.route('settings') + '?bolum=' + key;

/** Güvenlik sayfasının içeriği (oturumlar, bağlı hesaplar, anahtarlar): sayfa açılmadan, kendi işlevleriyle */
let security = null;
function loadSecurity() {
  if (security) return security;
  security = { page: null };
  import('flarum/forum/components/UserSecurityPage')
    .then((module) => {
      const page = new module.default();
      page.attrs = {};
      page.user = app.session.user;
      security.page = page;
      m.redraw();
      return page.loadTokens();
    })
    .catch(() => { security.failed = true; })
    .then(() => m.redraw());
  return security;
}

function ignored() {
  const me = app.session.user;
  const list = (me.ignoredUsers && me.ignoredUsers()) || [];
  const release = (user) => {
    user.save({ ignored: false }).then(() => {
      me.ignoredUsers = Stream(list.filter((u) => u !== user));
      m.redraw();
    });
  };
  return (
    <div>
      <h2>Engelledikleriniz</h2>
      <p className="is-muted">Engellediğiniz üyelerin mesajlarını görmezsiniz.</p>
      {list.map((u) => (
        <div className="Ay-person" key={u.id()}>
          <Link href={app.route.user(u)}><Avatar user={u} /><b>{u.displayName()}</b></Link>
          <button type="button" onclick={() => release(u)}>Engeli kaldır</button>
        </div>
      ))}
      {!list.length ? [<p key="none" className="Tp-none">Engellediğiniz üye yok.</p>] : null}
    </div>
  );
}

export function settingsPage(page) {
  const items = page.settingsItems();
  const others = items.toArray().map((i) => i.itemName).filter((name) => !KNOWN.includes(name));
  const has = ([key, , names]) => key === 'hesap' || (key === 'engellenenler' ? 'ignoredUsers' in app.session.user && !!app.session.user.ignoredUsers : (names || others).some((name) => items.has(name)));
  const shown = SECTIONS.filter(has);
  const section = shown.find((s) => s[0] === m.route.param('bolum')) || shown.find((s) => s[0] === 'bildirimler');
  const [key, , names] = section;
  const secure = key === 'hesap' ? loadSecurity() : null;
  return (
    <div className="Tp-page">
      <Band title="Ayarlar" tabs={null} />
      <main className="Ay">
        <nav aria-label="Ayar bölümleri">{shown.map(([k, name]) => <Link href={url(k)} className={k === key ? 'is-on' : ''} aria-current={k === key ? 'page' : undefined}>{name}</Link>)}</nav>
        {/* Bölüm değişince içerik baştan kurulur: eski bölümün durumu taşınmaz */}
        {[
          <div key={key} className={'Ay-body is-' + key}>
            {key === 'engellenenler' ? ignored() : (names || others).filter((name) => items.has(name)).map((name) => <div className={'Ay-item is-' + name}>{named(name, items.get(name))}</div>)}
            {secure ? (secure.page ? <div className="UserSecurityPage">{secure.page.settingsItems().toArray().map((i) => named(i.itemName, i))}</div> : <p className="Tp-none">{secure.failed ? 'Oturum bilgileri alınamadı. Sayfayı yenileyin.' : 'Oturumlarınız geliyor'}</p>) : null}
          </div>,
        ]}
      </main>
    </div>
  );
}

/* ── Bildirim tablosu ── */

const TYPES = [
  ['Fotoğraflarınız ve mesajlarınız', { postLiked: 'Mesajınız beğenilince', postReacted: 'Mesajınıza ifade bırakılınca', postCommented: 'Mesajınıza yorum yapılınca', postCommentReplied: 'Yorumunuza yanıt verilince', postMentioned: 'Mesajınıza yanıt verilince', userMentioned: 'Bir mesajda adınız geçince', groupMentioned: 'Unvanınız bir mesajda geçince' }],
  ['Takip ettikleriniz', { newPost: 'Takip ettiğiniz konuya mesaj gelince', newDiscussionInTag: 'Takip ettiğiniz kategoride konu açılınca', newPostInTag: 'Takip ettiğiniz kategoriye mesaj gelince', newDiscussionTag: 'Takip ettiğiniz konunun kategorisi değişince', communityHighlight: 'Forumdaki yeni paylaşımların özeti' }],
  ['Arkadaşlarınız ve rozetleriniz', { friendshipRequested: 'Arkadaşlık isteği gelince', friendshipDeclined: 'İsteğiniz reddedilince', friendshipRemoved: 'Arkadaşlıktan çıkarılınca', badgeEarned: 'Rozet kazanınca' }],
  ['Konularınız', { discussionRenamed: 'Açtığınız konunun adı değişince', discussionLocked: 'Açtığınız konu kilitlenince', discussionMerged: 'Açtığınız konu birleştirilince', postMoved: 'Mesajınız taşınınca', warning: 'Uyarı alınca' }],
  ['Forum yönetimi', { discussionCreated: 'Konu açılınca', postCreated: 'Mesaj yazılınca', postUnapproved: 'Onay bekleyen içerik gelince', userCreated: 'Yeni üye kaydolunca', postFlagged: 'Mesaj bildirilince' }],
];
const METHODS = { alert: 'Site', email: 'E-posta', push: 'Telefon' };
const NAMED = TYPES.flatMap(([, map]) => Object.keys(map));

/** grid: NotificationGrid (türler, yöntemler ve kaydetme onda) */
export function notificationGrid(grid) {
  const prefs = grid.attrs.user.preferences();
  const usable = grid.types.filter((t) => grid.methods.some((x) => grid.preferenceKey(t.name, x.name) in prefs));
  const byName = Object.fromEntries(usable.map((t) => [t.name, t]));
  const groups = TYPES.map(([title, map]) => [title, Object.keys(map).filter((n) => byName[n]).map((n) => [byName[n], map[n]])]);
  groups.push(['Diğer', usable.filter((t) => !NAMED.includes(t.name)).map((t) => [t, t.label])]);
  const cols = { style: { '--n': grid.methods.length } };
  return (
    <div className="Ay-grid">
      {groups.filter((g) => g[1].length).map(([title, rows], i) => (
        <section>
          <header {...cols}><h2>{title}</h2>{grid.methods.map((x) => <span aria-hidden={i ? 'true' : undefined}>{i ? '' : METHODS[x.name] || x.label}</span>)}</header>
          {rows.map(([type, label]) => (
            <div {...cols}>
              <span>{label}</span>
              {grid.methods.map((x) => {
                const pref = grid.preferenceKey(type.name, x.name);
                if (!(pref in prefs)) return <span></span>;
                return <button type="button" role="switch" aria-checked={String(!!prefs[pref])} aria-label={`${Array.isArray(label) ? label.join('') : label}: ${METHODS[x.name] || x.name}`} disabled={!!grid.loading[pref]} className={'Ay-switch' + (prefs[pref] ? ' is-on' : '')} onclick={() => grid.toggle([pref])}></button>;
              })}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
