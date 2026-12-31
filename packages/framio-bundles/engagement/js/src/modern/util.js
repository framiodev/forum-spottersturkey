import app from 'flarum/forum/app';

/** "Yeni tasarım" açık mı (768px ve üstü)? Kapalıyken ve telefonda özgün ekranlar çalışır. */
export const isModern = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());

export const say = (type, text) => app.alerts.show({ type }, text);
export const icon = (name) => <i className={(name.includes(' ') ? '' : 'fas fa-') + name} aria-hidden="true"></i>;

/** Yuvarlak profil fotoğrafı; yoksa ya da açılmıyorsa adın ilk harfi. user: { name, avatar } */
export const Face = {
  view: ({ attrs: { name, avatar, className = '' }, state }) =>
    avatar && state.bad !== avatar ? (
      <img className={'Ek-face ' + className} src={avatar} alt="" loading="lazy" onerror={() => { state.bad = avatar; }} />
    ) : (
      <span className={'Ek-face is-letter ' + className}>{String(name || '?').charAt(0).toLocaleUpperCase('tr-TR')}</span>
    ),
};

/** Görselin asıl oranı bilinmeden yer tutar; hiçbir fotoğraf kesilmez */
export const paragraphs = (text) => String(text || '').split(/\n{2,}/).map((t) => <p>{t}</p>);
