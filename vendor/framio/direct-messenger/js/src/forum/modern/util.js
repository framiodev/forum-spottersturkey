import app from 'flarum/forum/app';

/** Framio Custom Homepage'in "Yeni tasarım"ı açık mı (768px ve üstü)? Kapalıyken ve telefonda özgün görünüm çalışır. */
export const isModern = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());

export const api = (path) => app.forum.attribute('apiUrl') + path;
export const me = () => String(app.session.user.id());
export const icon = (name) => <i className={name} aria-hidden="true"></i>;
export const tool = (name, label, onclick, className = '') => (
  <button type="button" className={className} title={label} aria-label={label} onclick={(e) => { e.stopPropagation(); onclick(e); }}>{icon(name)}</button>
);
export const onMessagesPage = () => !!(app.current && app.current.get && app.current.get('routeName') === 'messages');

const TONES = ['#7a4b2a', '#3c5a7d', '#4f6b43', '#6b4a72', '#8a6d2f', '#2f6a6c', '#7d3c4a'];

/** Yuvarlak profil fotoğrafı; yoksa adın baş harfi */
export function avatar(url, name, className = '') {
  const text = String(name || '?').trim();
  const tone = TONES[[...text].reduce((n, c) => n + c.charCodeAt(0), 0) % TONES.length];
  return (
    <span className={'Dm-av ' + className} style={{ '--tone': tone }}>
      <span>{text.charAt(0).toLocaleUpperCase('tr-TR')}{url ? <img src={url} alt="" loading="lazy" onerror={(e) => { e.target.style.display = 'none'; }} /> : null}</span>
    </span>
  );
}

export const groupAvatar = (className = '') => <span className={'Dm-av is-group ' + className}><span>{icon('fas fa-users')}</span></span>;

export const convAvatar = (conv, className = '') => {
  const a = conv.attributes;
  return a.isGroup ? groupAvatar(className) : avatar(a.avatarUrl, a.title, className + (a.otherUserIsOnline ? ' is-on' : ''));
};

/** "2 dk", "3 sa", "4 g", "2 hf" */
export function ago(iso) {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso)) / 60000));
  if (min < 1) return 'şimdi';
  if (min < 60) return min + ' dk';
  if (min < 1440) return Math.floor(min / 60) + ' sa';
  if (min < 10080) return Math.floor(min / 1440) + ' g';
  return Math.floor(min / 10080) + ' hf';
}

export function presence(conv) {
  const a = conv && conv.attributes;
  if (!a) return '';
  if (a.isGroup) return ((conv.relationships.users || {}).data || []).length + ' kişi';
  if (a.otherUserIsOnline) return 'Şu an aktif';
  if (!a.otherUserLastSeenAt) return '';
  const text = ago(a.otherUserLastSeenAt);
  return text === 'şimdi' ? 'Az önce aktifti' : text.replace('dk', 'dakika').replace('sa', 'saat').replace(/ g$/, ' gün').replace('hf', 'hafta') + ' önce aktifti';
}

export const clock = (iso) => new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }).replace(':', '.');

/** "Bugün 14.20", "Dün 09.05", "28 Aralık 18.40" */
export function stamp(iso) {
  const d = new Date(iso);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86400000);
  const name = diff === 0 ? 'Bugün' : diff === 1 ? 'Dün' : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  return name + ' ' + clock(iso);
}

const parse = (content) => {
  if (content && typeof content === 'object') return content;
  try {
    return JSON.parse(content) || {};
  } catch (e) {
    return {};
  }
};
export const parseJson = parse;

/** Sohbet listesindeki kısa satır */
export function snippet(conv) {
  const a = conv.attributes;
  const names = { image: 'Fotoğraf', audio: 'Ses kaydı', post_share: 'Bir gönderi', meeting_invite: 'Görüntülü görüşme' };
  if (!a.lastMessageType) return a.lastMessageSnippet || 'Sohbet başladı';
  const text = names[a.lastMessageType] || a.lastMessageSnippet || '';
  if (String(a.lastMessageUserId) === me()) return 'Siz: ' + text;
  return a.lastMessageUserName ? a.lastMessageUserName + ': ' + text : text;
}

/** Yazıdaki adresler tıklanabilir */
export function linkify(text) {
  return String(text || '').split(/(https?:\/\/[^\s<>"']+)/g).map((part, i) => (i % 2 ? <a href={part} target="_blank" rel="noopener noreferrer nofollow">{part}</a> : part));
}

/** Gönderinin ilk fotoğrafı ve künye satırları */
export function describePost(post) {
  const box = document.createElement('div');
  box.innerHTML = post.contentHtml() || '';
  const src = (img) => img && (img.getAttribute('data-src') || img.getAttribute('src')) || null;
  const photos = Array.from(box.querySelectorAll('img')).filter((img) => !/emoji|avatar/i.test(img.className) && !/^data:/.test(src(img) || ''));
  const list = Array.from(box.querySelectorAll('.framio-kunye-card, ul')).find((x) => x.querySelectorAll('li').length && x.querySelectorAll('li').length < 6);
  const lines = list ? Array.from(list.querySelectorAll('li')).map((li) => li.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
  const text = box.textContent.replace(/\s+/g, ' ').trim();
  return { photo: src(photos.find((img) => img.closest('[class*="image-container"]')) || photos[0]), lines, text };
}

/** Paylaşılan gönderi kartı: başlık ve altındaki satır. Eski mesajlarda künye, özet metninin satırlarındadır. */
export function sharedPost(content) {
  const d = parse(content);
  let lines = d.kunye || [];
  if (!lines.length) {
    lines = String(d.excerpt || '').replace(/\.{3}$/, '').split('\n').map((x) => x.trim()).filter((x) => x && !/^\.+$/.test(x));
    if (!d.imageUrl || lines.length < 2 || lines.length > 5 || lines.some((x) => x.length > 70)) lines = [];
  }
  const url = d.url && /^(\/(?!\/)|https?:\/\/)/.test(d.url) ? d.url : d.postId ? null : null;
  return {
    photo: d.imageUrl,
    url,
    note: d.userMessage,
    title: lines[0] || d.title || 'Gönderi',
    text: lines.length ? lines.slice(1).join(', ') : String(d.excerpt || '').replace(/\s+/g, ' ').trim(),
  };
}

export function postCard(content) {
  const p = sharedPost(content);
  const inner = [
    p.photo ? <img src={p.photo} alt="" /> : null,
    <span className="Dm-postText"><span><b>{p.title}</b><small>{p.text}</small></span>{p.url ? icon('fas fa-arrow-right') : null}</span>,
  ];
  if (!p.url) return <div className="Dm-post">{inner}</div>;
  return (
    <a className="Dm-post" href={p.url} onclick={(e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || !p.url.startsWith('/')) return;
      e.preventDefault();
      m.route.set(p.url);
    }}>{inner}</a>
  );
}

/** Kaydırma en alttaysa, sonradan inen fotoğraflar yeri kaydırmasın */
export function keepAtEnd(vnode) {
  const el = vnode.dom;
  const end = () => { el.scrollTop = el.scrollHeight; };
  el.addEventListener('scroll', () => { el.dataset.end = el.scrollHeight - el.scrollTop - el.clientHeight < 80 ? '1' : ''; });
  el.addEventListener('load', () => el.dataset.end && end(), true);
  el.dataset.end = '1';
  end();
}
export function followEnd(vnode) {
  if (vnode.dom.dataset.end) vnode.dom.scrollTop = vnode.dom.scrollHeight;
}
