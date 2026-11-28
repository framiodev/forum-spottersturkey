import Component from 'flarum/common/Component';
import app from 'flarum/forum/app';
import { openGlobalSearch } from './MobileBottomNav';

/** Üst çubuğun sağındaki arama düğmesi (çekirdekte arama çekmecenin içinde kalıyordu). */
export default class MobileTopActions extends Component {
    view() {
        // Okunmamış bildirim: üç çizgi menü düğmesinde nokta (html sınıfı CSS ile gösterilir)
        try {
            const u = app.session && app.session.user;
            const n = u && typeof u.unreadNotificationCount === 'function' ? u.unreadNotificationCount() : 0;
            document.documentElement.classList.toggle('UA-HasUnread', n > 0);
        } catch (e) {}
        return m('div.UA-MobileTopActions', [
            m(
                'button.UA-MobileTopBtn',
                { type: 'button', 'aria-label': 'Forumda ara', onclick: openGlobalSearch },
                m('svg', { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'aria-hidden': 'true' }, [
                    m('circle', { cx: 11, cy: 11, r: 7 }),
                    m('path', { d: 'M20 20l-4-4' }),
                ])
            ),
        ]);
    }
}
