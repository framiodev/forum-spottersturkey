/** Sayfanın koyu başlığı (less/members.less Tp-band). attrs: title, tabs (hazır düğme/bağlantılar), side, end */
export default {
  view: ({ attrs: { title, tabs, side, end } }) => (
    <header className="Tp-band"><div>
      <div className="Tp-title"><h1>{title}</h1>{side || null}</div>
      <nav>{tabs}{end ? <span className="Tp-end">{end}</span> : null}</nav>
    </div></header>
  ),
};
