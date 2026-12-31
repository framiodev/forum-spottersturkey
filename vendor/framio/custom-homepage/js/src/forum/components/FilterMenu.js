import Component from 'flarum/common/Component';

/**
 * Tek seçimli filtre menüsü. attrs: label ("Marka"), all ("Tüm markalar"), value (kısa ad), options [{ slug, name, count }],
 * onselect(slug | '')
 */
export default class FilterMenu extends Component {
  oncreate(vnode) {
    super.oncreate(vnode);
    this.outside = (e) => {
      if (!this.open || (e.type === 'keydown' ? e.key !== 'Escape' : this.element.contains(e.target))) return;
      this.open = false;
      if (e.type === 'keydown') this.element.querySelector('button').focus();
      m.redraw();
    };
    document.addEventListener('click', this.outside);
    document.addEventListener('keydown', this.outside);
  }

  onremove(vnode) {
    super.onremove(vnode);
    document.removeEventListener('click', this.outside);
    document.removeEventListener('keydown', this.outside);
  }

  view() {
    const { label, all, value, options, onselect } = this.attrs;
    const current = value && options.find((o) => o.slug === value);
    const item = (slug, name, count) => (
      <li key={slug || '-'}>
        <button
          type="button"
          className={slug === (value || '') ? 'is-active' : ''}
          aria-pressed={slug === (value || '') ? 'true' : 'false'}
          onclick={() => {
            this.open = false;
            onselect(slug);
          }}
        >
          <span>{name}</span>
          {count ? <small>{count}</small> : null}
        </button>
      </li>
    );

    return (
      <div className={'FilterMenu' + (this.open ? ' is-open' : '') + (value ? ' is-set' : '')}>
        <button type="button" className="FilterMenu-toggle" aria-expanded={this.open ? 'true' : 'false'} onclick={() => (this.open = !this.open)}>
          <span>{value ? (current ? current.name : value) : label}</span>
          <i className="icon fas fa-chevron-down" aria-hidden="true"></i>
        </button>
        {this.open ? <ul aria-label={label}>{[item('', all), ...options.map((o) => item(o.slug, o.name, o.count))]}</ul> : null}
      </div>
    );
  }
}
