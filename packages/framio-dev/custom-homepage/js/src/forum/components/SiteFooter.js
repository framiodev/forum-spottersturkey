import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';
import { headerEntries } from '../navMenu';
import { shortTagName } from '../utils/newDesign';

const setting = (key) => String(app.forum.attribute(key) || '').trim();
const homeUrl = () => setting('basePath').replace(/\/$/, '') + '/';
const isUrl = (url) => /^https?:\/\//i.test(url);

/** Sosyal hesaplar: adresler Widgets → Sosyal bağlantılar'dan, Instagram Custom Homepage → Genel'den */
const SOCIAL = [
  ['Facebook', 'fblink', 'facebook-f', 'Facebook'],
  ['Youtube', 'ytlink', 'youtube', 'YouTube'],
  ['Twitter', 'twlink', 'x-twitter', 'X'],
  ['Github', 'ghlink', 'github', 'GitHub'],
];

function socialLinks() {
  const on = ([key, link]) => app.forum.attribute('Show' + key) === true && isUrl(setting(link));
  const row = ([, link, icon, name]) => ({ href: setting(link), icon, name });
  return [
    { href: setting('framioFooterInstagram'), icon: 'instagram', name: 'Instagram' },
    ...SOCIAL.filter(on).map(row),
  ].filter((s) => isUrl(s.href));
}

/** Üst menüdeki bağlantılar; üyeler ve istatistikler eklenir, dış siteler sona gelir. Menüde yinelenen adres bir kez yazılır. */
function forumLinks() {
  const menu = headerEntries();
  const own = menu.filter((e) => !e.external);
  if (app.routes['fof_user_directory']) own.push({ label: 'Üyeler', href: app.route('fof_user_directory') });
  if (app.routes['framio.stats'] && app.forum.attribute('framioCanViewStatsPage')) own.push({ label: 'İstatistikler', href: app.route('framio.stats') });
  // Ana sayfaya logo götürür
  const seen = new Set([homeUrl()]);
  return [...own, ...menu.filter((e) => e.external)].filter((e) => !seen.has(e.href) && seen.add(e.href));
}

function categoryLinks() {
  return app.store
    .all('tags')
    .filter((t) => t.position() !== null && !t.isChild())
    .sort((a, b) => a.position() - b.position())
    .map((t) => ({ label: shortTagName(t), href: app.route('tag', { tags: t.slug() }) }));
}

/** Yasal sayfalar Ads eklentisindeki listeden; önce Hakkımızda ve İletişim */
function infoLinks() {
  let list = [];
  try {
    list = JSON.parse(setting('framio-ads.footer_links_json') || '[]') || [];
  } catch (e) {
    // Bozuk ayar: sütun çıkmaz
  }
  const rank = (l) => (/hakk[ıi]m[ıi]zda/i.test(l.href) ? 0 : /iletisim/i.test(l.href) ? 1 : 2);
  return list
    .filter((l) => l && l.url && l.label)
    .map((l) => ({ label: l.label.replace(/^Gizlilik Politikası$/, 'Gizlilik'), href: l.url, external: isUrl(l.url) }))
    .sort((a, b) => rank(a) - rank(b));
}

/** Paneldeki telif metni; içinde sitenin uzun başlığı geçiyorsa yalnız adı kalır */
function copyright() {
  const title = setting('title');
  const name = title.split('|')[0].trim();
  return (setting('framio-ads.footer_copyright') || `© ${new Date().getFullYear()} ${name}. Tüm hakları saklıdır.`).replace(title, name);
}

/** Sayfa altı (yalnız yeni tasarımda). Ads eklentisinin çubuğunun yerine geçer, onun reklam alanı üstte kalır. */
export default class SiteFooter extends Component {
  view() {
    const logo = setting('logoDarkModeUrl') || setting('logoUrl');
    const social = socialLinks();
    const column = (title, links, className = '') =>
      links.length ? (
        <nav className={'Foot-col ' + className} aria-label={title}>
          <h2>{title}</h2>
          {links.map((l) => (
            <Link href={l.href} external={!!l.external} target={l.external ? '_blank' : undefined} rel={l.external ? 'noopener' : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
      ) : null;

    return (
      <div className="Foot">
        <div className="Foot-in">
          <div className="Foot-brand">
            <Link className="Foot-logo" href={homeUrl()} aria-label="Ana sayfa">
              {logo ? <img src={logo} alt={setting('title')} loading="lazy" /> : setting('title')}
            </Link>
            <p>{setting('framioFooterText')}</p>
            {social.length ? (
              <div className="Foot-social">
                {social.map((s) => (
                  <a href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.name} title={s.name}>
                    <i className={'fab fa-' + s.icon} aria-hidden="true"></i>
                  </a>
                ))}
              </div>
            ) : null}
          </div>
          {column('Forum', forumLinks())}
          {column('Kategoriler', categoryLinks())}
          {column('Bilgi', infoLinks(), 'is-info')}
        </div>
        <div className="Foot-end">
          <span>{copyright()}</span>
        </div>
      </div>
    );
  }
}
