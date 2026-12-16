import app from 'flarum/forum/app';

const base = () => app.forum.attribute('apiUrl') + '/framio/social-planner';

export const api = {
  get: (path, params = {}) => app.request({ method: 'GET', url: base() + path, params }).then((r) => r.data),
  post: (path, body = {}) => app.request({ method: 'POST', url: base() + path, body }).then((r) => r.data),
  patch: (path, body = {}) => app.request({ method: 'PATCH', url: base() + path, body }).then((r) => r.data),
};

export function isPlannerUser() {
  const u = app.session.user;
  if (!u) return false;
  if (u.isAdmin()) return true;
  const list = (app.forum.attribute('framio-social-share.planner_users') || 'spottersturkey,alikaankaya')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes((u.username() || '').toLowerCase());
}

export const DAYS = ['', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

export function fmtDate(s) {
  if (!s) return '—';
  const d = new Date(String(s).replace(' ', 'T'));
  return d.toLocaleString('tr-TR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function toLocalInput(s) {
  if (!s) return '';
  return String(s).replace(' ', 'T').slice(0, 16);
}

export function errorText(e) {
  try {
    return (e.response && (e.response.error || (e.response.errors && e.response.errors[0].detail))) || e.message || 'Hata';
  } catch (x) {
    return 'Hata';
  }
}
