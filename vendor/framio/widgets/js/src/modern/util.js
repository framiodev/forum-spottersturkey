/** "Yeni tasarım" açık mı (768px ve üstü)? Kapalıyken ve telefonda özgün ekranlar çalışır. */
export const isModern = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());
/** Ortak parçalar custom-homepage'dedir: Band, Thumb, latestPhotos, people */
export const kit = () => window.FramioShowcase;

/** /d/132-konu-adi → "132" */
export const topicId = (href) => (/\/d\/(\d+)/.exec(href || '') || [])[1];

export const Face = {
  view: ({ attrs: { name, src, online }, state }) => (
    <span className={'Yp-face' + (online ? ' is-online' : '')}>{src && state.bad !== src ? <img src={src} alt="" loading="lazy" onerror={() => (state.bad = src)} /> : <i>{(name || '?').charAt(0).toLocaleUpperCase('tr')}</i>}</span>
  ),
};

/** Açılır seçim (less/members.less Tp-pick). attrs: options [[anahtar, ad]], value, onchange */
export const Pick = {
  oncreate(v) {
    v.state.out = (e) => { if (v.state.open && !v.dom.contains(e.target)) { v.state.open = false; m.redraw(); } };
    document.addEventListener('click', v.state.out, true);
  },
  onremove: (v) => document.removeEventListener('click', v.state.out, true),
  view: ({ attrs: { options, value, onchange }, state }) => (
    <div className="Tp-pick is-right" onkeydown={(e) => { if (e.key === 'Escape') state.open = false; }}>
      <button type="button" aria-haspopup="true" aria-expanded={String(!!state.open)} onclick={() => (state.open = !state.open)}>{(options.find((o) => o[0] === value) || [])[1]}<i className={'fas fa-chevron-' + (state.open ? 'up' : 'down')} aria-hidden="true"></i></button>
      {state.open ? <div role="menu">{options.map(([key, name]) => <button type="button" role="menuitemradio" aria-checked={String(key === value)} className={key === value ? 'is-on' : ''} onclick={() => { state.open = false; onchange(key); }}>{name}</button>)}</div> : null}
    </div>
  ),
};
