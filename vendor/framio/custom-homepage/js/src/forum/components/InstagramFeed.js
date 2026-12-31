import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';

const INTERVAL = 7000;

/** Sayfalar arasında gidip gelince yeniden yüklenmesin diye modülde tutulur */
let accounts = null;

/** Instagram'ın Türkçe sayı yazımı: 4.484 · 12,9 B · 1,2 Mn */
const count = (n) => {
  const short = (v, unit) => v.toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' ' + unit;
  if (n >= 1e6) return short(Math.floor(n / 1e5) / 10, 'Mn');
  if (n >= 1e4) return short(Math.floor(n / 100) / 10, 'B');
  return n.toLocaleString('tr-TR');
};

const profileUrl = (username) => 'https://www.instagram.com/' + username + '/';
const out = { target: '_blank', rel: 'noopener' };

/** Bağlı ve seçili Instagram hesabı var mı */
export const hasInstagram = () => app.forum.attribute('framioInstagram') === true;

/**
 * Kendi Instagram panelimiz: Instagram'ın profil ekranı gibi görünür, her şey Instagram'da yeni sekmede açılır.
 * Bağlı hesaplar arasında kendiliğinden gidip gelir, hesap adına basınca orada kalır.
 * attrs.opened: panele en az bir kez geçildi (veri o zaman istenir), attrs.current: şu an görünen panel
 */
export default class InstagramFeed extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.index = 0;
    this.auto = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.timer = setInterval(() => {
      const busy = !this.attrs.current || document.hidden || this.element.matches(':hover, :focus-within');
      if (!this.auto || busy || !accounts || accounts.length < 2) return;
      this.index = (this.index + 1) % accounts.length;
      m.redraw();
    }, INTERVAL);
  }

  onremove(vnode) {
    super.onremove(vnode);
    clearInterval(this.timer);
  }

  load() {
    if (this.requested || accounts) return;
    this.requested = true;
    app
      .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/instagram', errorHandler: () => {} })
      .then((res) => (accounts = res.accounts))
      .catch(() => (this.failed = true))
      .finally(() => m.redraw());
  }

  /** Açıklamadaki @hesap adları bağlantıya çevrilir, satırlar korunur */
  bio(text) {
    return text.split(/(@[A-Za-z0-9_.]+)/).map((part, i) =>
      i % 2 ? (
        <a href={profileUrl(part.slice(1))} {...out}>
          {part}
        </a>
      ) : (
        part
      )
    );
  }

  profile(account, active) {
    const p = account.profile;
    const url = profileUrl(account.username);
    const stat = (value, label) => (
      <a href={url} {...out}>
        <strong>{count(value || 0)}</strong> {label}
      </a>
    );

    return (
      <article className={'Insta-profile' + (active ? ' is-active' : '')} inert={!active}>
        <header className="Insta-head">
          <a className="Insta-avatar" href={url} {...out} aria-label={'@' + account.username + " (Instagram'da aç)"}>
            {p.avatar ? <img src={p.avatar} alt="" decoding="async" /> : null}
          </a>
          <div>
            <a className="Insta-name" href={url} {...out}>
              {p.name || account.username}
            </a>
            <div className="Insta-stats">
              {stat(p.posts, 'gönderi')}
              {stat(p.followers, 'takipçi')}
              {stat(p.following, 'takip')}
            </div>
          </div>
        </header>
        {p.bio ? <p className="Insta-bio">{this.bio(p.bio)}</p> : null}
        <div className="Insta-buttons">
          <a className="is-primary" href={url} {...out}>
            Takip Et
          </a>
          <a href={'https://ig.me/m/' + account.username} {...out}>
            Mesaj
          </a>
        </div>
        <div className="Insta-grid">
          {account.posts.map((post) => (
            <a href={post.url} {...out} title={post.caption} aria-label={(post.caption || 'Gönderi') + " (Instagram'da aç)"}>
              <img src={post.image} alt="" loading="lazy" decoding="async" />
              {post.type !== 'image' ? <i className={'icon fas fa-' + (post.type === 'video' ? 'play' : 'clone')} aria-hidden="true"></i> : null}
            </a>
          ))}
        </div>
      </article>
    );
  }

  view() {
    if (this.attrs.opened) this.load();
    if (this.failed || (accounts && !accounts.length)) {
      return <p className="Insta-empty">Instagram gönderileri şu an alınamıyor. Birazdan tekrar deneyin.</p>;
    }
    if (!accounts) return <div className="Insta is-loading" aria-hidden="true"></div>;

    return (
      <div className="Insta">
        <div className="Insta-accounts">
          {accounts.map((a, i) => (
            <button
              type="button"
              className={i === this.index ? 'is-active' : ''}
              aria-pressed={i === this.index ? 'true' : 'false'}
              onclick={() => {
                this.index = i;
                this.auto = false;
              }}
            >
              {a.username}
            </button>
          ))}
        </div>
        <div className="Insta-stage">{accounts.map((a, i) => this.profile(a, i === this.index))}</div>
      </div>
    );
  }
}
