/** "Yeni tasarım" açık mı (768px ve üstü)? Kapalıyken ve telefonda özgün ekranlar çalışır. */
export const isModern = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());
/** Üye yazıları (unvan, özet, tarih) ve son fotoğraflar custom-homepage'dedir */
export const people = () => window.FramioShowcase.people;
export const latest = (kind, ids) => window.FramioShowcase.latestPhotos(kind, ids);

export const icon = (name) => <i className={(name.includes(' ') ? '' : 'fas fa-') + name} aria-hidden="true"></i>;

/** Sayfanın koyu başlığı. attrs: title, tabs (hazır düğme/bağlantılar), side, end */
export const Band = {
  view: ({ attrs: { title, tabs, side, end } }) => (
    <header className="Tp-band"><div>
      <div className="Tp-title"><h1>{title}</h1>{side}</div>
      <nav>{tabs}{end ? <span className="Tp-end">{end}</span> : null}</nav>
    </div></header>
  ),
};

/** Açılır seçim: { label, options: [[anahtar, ad, açıklama]], value, onchange } */
export const Pick = {
  oncreate(v) {
    v.state.out = (e) => { if (v.state.open && !v.dom.contains(e.target)) { v.state.open = false; m.redraw(); } };
    document.addEventListener('click', v.state.out, true);
  },
  onremove: (v) => document.removeEventListener('click', v.state.out, true),
  view: ({ attrs: { label, options, value, onchange, className = '', disabled }, state }) => (
    <div className={'Tp-pick ' + className} onkeydown={(e) => { if (e.key === 'Escape') state.open = false; }}>
      <button type="button" aria-haspopup="true" aria-expanded={String(!!state.open)} disabled={disabled} onclick={() => (state.open = !state.open)}>{label}{icon('chevron-' + (state.open ? 'up' : 'down'))}</button>
      {state.open ? (
        <div role="menu">
          {options.map(([key, name, note, off]) => (
            <button type="button" role="menuitemradio" aria-checked={String(key === value)} disabled={off} className={key === value ? 'is-on' : ''} onclick={() => { state.open = false; onchange(key); }}>{name}{note ? <small>{note}</small> : null}</button>
          ))}
        </div>
      ) : null}
    </div>
  ),
};
