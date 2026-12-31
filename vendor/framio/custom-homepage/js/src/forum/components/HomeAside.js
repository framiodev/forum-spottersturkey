import Component from 'flarum/common/Component';

/**
 * Ana sayfada son mesajların yanındaki kaydırmalı alan. Parmakla ya da başlıklardan geçilir.
 * attrs.panels: [{ name, label, view(opened, current) }]; opened: ziyaretçi bu panele en az bir kez geçti mi
 */
export default class HomeAside extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.index = 0;
    this.opened = { 0: true };
  }

  go(i) {
    const track = this.element.querySelector('.Home-asideTrack');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    track.scrollTo({ left: track.children[i].offsetLeft - track.children[0].offsetLeft, behavior: calm ? 'auto' : 'smooth' });
  }

  onscroll(e) {
    const i = Math.round(e.target.scrollLeft / e.target.clientWidth);
    e.redraw = false;
    if (i === this.index) return;
    this.index = i;
    this.opened[i] = true;
    m.redraw();
  }

  view() {
    const { panels } = this.attrs;
    return (
      <aside className="Home-aside">
        <header className="Home-asideHead">
          {panels.length > 1
            ? panels.map((p, i) => (
                <button type="button" className={i === this.index ? 'is-active' : ''} aria-pressed={i === this.index ? 'true' : 'false'} onclick={() => this.go(i)}>
                  {p.label}
                </button>
              ))
            : <h2>{panels[0].label}</h2>}
        </header>
        <div className="Home-asideTrack" onscroll={(e) => this.onscroll(e)}>
          {panels.map((p, i) => (
            <div key={p.name} className={'Home-panel Home-panel--' + p.name} inert={i !== this.index}>
              {p.view(!!this.opened[i], i === this.index)}
            </div>
          ))}
        </div>
      </aside>
    );
  }
}
