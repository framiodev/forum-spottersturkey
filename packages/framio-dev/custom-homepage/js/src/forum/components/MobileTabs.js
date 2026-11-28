import Component from 'flarum/common/Component';
import app from 'flarum/forum/app';
import { mobileSection } from './MobileBottomNav';

const svg = (children) =>
    m('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, children);

/** Masaüstündeki Akış / Galeri / Keşfet gezinmesinin telefon karşılığı (üst çubuğun altında sabit şerit). */
export default class MobileTabs extends Component {
    section() {
        return mobileSection((m.route.get && m.route.get()) || '/');
    }

    oncreate(vnode) {
        super.oncreate(vnode);
        this.sync();
    }

    onupdate(vnode) {
        super.onupdate(vnode);
        this.sync();
    }

    onremove(vnode) {
        super.onremove(vnode);
        document.documentElement.classList.remove('UA-HasTabs');
    }

    sync() {
        document.documentElement.classList.toggle('UA-HasTabs', this.section() !== null);
    }

    view() {
        const s = this.section();
        if (s === null) return null;

        const tab = (key, label, icon, go) =>
            m(
                'button.UA-MobileTab' + (s === key ? '.is-active' : ''),
                { type: 'button', role: 'tab', 'aria-selected': s === key ? 'true' : 'false', onclick: go },
                [icon, m('span', label)]
            );

        return m('div.UA-MobileTabs', { role: 'tablist', 'aria-label': 'Bölümler' }, [
            tab('feed', 'Akış', svg([m('path', { d: 'M4 6h16M4 12h16M4 18h10' })]), () => m.route.set('/')),
            tab('gallery', 'Galeri', svg([m('rect', { x: 3, y: 6, width: 18, height: 14, rx: 2 }), m('circle', { cx: 12, cy: 13, r: 3.5 }), m('path', { d: 'M8 6l1.5-2h5L16 6' })]), () =>
                m.route.set(app.route('index', { sort: 'gallery' }))
            ),
            tab('explore', 'Keşfet', svg([m('circle', { cx: 12, cy: 12, r: 9 }), m('path', { d: 'M15.5 8.5l-2 5-5 2 2-5z' })]), () => m.route.set('/kesfet')),
        ]);
    }
}
