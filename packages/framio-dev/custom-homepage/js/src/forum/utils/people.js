import app from 'flarum/forum/app';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
/** Yılın okunuşuna göre ek: 2025’te, 2026’da, 2027’de */
const AT = ['da', 'de', 'de', 'te', 'te', 'te', 'da', 'de', 'de', 'da'];

/** "Temmuz 2025" */
export const monthYear = (date) => `${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
export function monthYearAt(date) {
  const y = date.getFullYear() % 100;
  return `${monthYear(date)}’${y % 10 ? AT[y % 10] : { 0: 'de', 10: 'da', 20: 'de', 30: 'da' }[y] || 'ta'}`;
}

/** "Şubat 2026’dan beri" */
export const monthYearSince = (date) => monthYearAt(date) + 'n beri';

export const count = (n) => Number(n || 0).toLocaleString('tr-TR');

/** Üyenin unvanları: simge kendi renginde, yazı sade. Karanlık zeminde (plain) simge de beyaz. */
export function roles(user, plain) {
  const groups = ((user.groups && user.groups()) || []).filter((g) => g && !['2', '3'].includes(String(g.id())));
  const until = user.attribute('suspendedUntil');
  const list = groups.map((g) => (
    <li>{g.icon() ? <i className={g.icon()} style={plain ? {} : { '--c': g.color() || 'inherit' }} aria-hidden="true"></i> : null}{g.nameSingular()}</li>
  ));
  if (until && new Date(until) > new Date()) list.push(<li><i className="fas fa-ban" aria-hidden="true"></i>Uzaklaştırıldı</li>);
  return list.length ? <ul className="Pf-roles">{list}</ul> : null;
}

/** "484 fotoğraf, 500 mesaj, Temmuz 2025’te katıldı" */
export function summary(user, photos) {
  return [
    photos ? `${count(photos)} fotoğraf` : null,
    user.commentCount() ? `${count(user.commentCount())} mesaj` : null,
    user.joinTime() ? `${monthYearAt(user.joinTime())} katıldı` : null,
  ].filter(Boolean).join(', ');
}

const HOSTS = [['instagram', 'Instagram'], ['facebook', 'Facebook', 'facebook-f'], ['flickr', 'Flickr'], ['youtube', 'YouTube'], ['twitter', 'X', 'x-twitter'], ['x.com', 'X', 'x-twitter'], ['threads', 'Threads'], ['tiktok', 'TikTok'], ['linkedin', 'LinkedIn', 'linkedin-in'], ['github', 'GitHub'], ['behance', 'Behance'], ['500px', '500px'], ['t.me', 'Telegram', 'telegram'], ['discord', 'Discord']];

/** Bağlantının simgesi, sitesi ve kısa yazısı */
export function linkInfo(url) {
  let host = '';
  let path = '';
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url);
    host = u.hostname.replace(/^www\./, '');
    path = u.pathname.replace(/^\/@?|\/$/g, '');
  } catch (e) {}
  const hit = HOSTS.find(([k]) => (k.includes('.') ? host === k : host.startsWith(k + '.')));
  return { icon: hit ? `fab fa-${hit[2] || hit[0]}` : 'fas fa-globe', title: hit ? hit[1] : host, text: hit && path && !path.includes('/') ? path : host + (path ? '/' + path : ''), ok: /\./.test(host) };
}

export const say = (type, text) => app.alerts.show({ type }, text);
