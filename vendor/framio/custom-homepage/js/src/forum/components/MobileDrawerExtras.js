import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import LogInModal from 'flarum/forum/components/LogInModal';

const svg = (children) =>
    m('svg', { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, children);

// Çekirdeğin öğeleriyle aynı simge ailesi (Font Awesome, dolu)
const fa = (cls) => m('i', { className: 'UA-DrawerFa ' + cls, 'aria-hidden': 'true' });

const isDark = () => (document.documentElement.getAttribute('data-theme') || '').indexOf('dark') === 0;

/** Çekmecenin içeriği: gezinme bağlantıları, kategoriler (gerçek etiketler) ve koyu görünüm anahtarı. */
export default class MobileDrawerExtras extends Component {
    go(fn) {
        return () => {
            if (app.drawer && app.drawer.hide) app.drawer.hide();
            fn();
        };
    }

    toggleTheme() {
        const target = document.querySelector(isDark() ? '.ThemeSwitcher-option--light' : '.ThemeSwitcher-option--dark');
        if (target) target.click();
        setTimeout(() => m.redraw(), 150);
    }

    categories() {
        const tags = (app.store && app.store.all ? app.store.all('tags') : []) || [];
        return tags
            .filter((t) => !(t.isChild && t.isChild()) && !(t.isHidden && t.isHidden()))
            .sort((a, b) => (a.position ? a.position() : 0) - (b.position ? b.position() : 0));
    }

    view() {
        const user = app.session && app.session.user;
        const needLogin = (fn) => () => {
            if (!user) {
                app.modal.show(LogInModal);
                return;
            }
            fn();
        };

        const path = (m.route.get && m.route.get()) || '/';
        const link = (label, icon, onclick, active, extra) =>
            m(
                'li',
                m('button.UA-DrawerLink' + (active ? '.is-active' : ''), { type: 'button', 'aria-current': active ? 'page' : null, onclick: this.go(onclick) }, [
                    m('span.UA-DrawerIcon', icon),
                    m('span.UA-DrawerLink-label', label),
                    extra || null,
                ])
            );

        const nav = [
            link('Ana sayfa', fa('fas fa-home'), () => m.route.set('/'), path === '/' || path === ''),
            link('Galeri', fa('fas fa-camera'), () => m.route.set(app.route('index', { sort: 'gallery' })), path.indexOf('sort=gallery') !== -1 || path.indexOf('/gallery') === 0),
            link('Keşfet', fa('fas fa-compass'), () => m.route.set('/kesfet'), path.indexOf('/kesfet') === 0),
            ...(document.querySelector('.FramioAssistant-fab') ? [link('Asistan', fa('fas fa-magic'), () => document.querySelector('.FramioAssistant-fab').click(), false)] : []),
            // Giriş yapmış kullanıcıda Mesajlar, Bildirimler, Taslaklar vb. çekirdeğin kendi öğeleridir ve aşağıda aynı listede görünür
            ...(user
                ? []
                : [
                      link('Mesajlar', fa('fas fa-paper-plane'), needLogin(() => m.route.set('/messages')), false),
                      link('Bildirimler', fa('fas fa-bell'), needLogin(() => m.route.set('/notifications')), false),
                  ]),
        ];

        const cats = this.categories().map((t) => {
            const active = path.indexOf('/t/' + t.slug()) === 0;
            const color = t.color && t.color();
            return m(
                'li',
                m(
                    'button.UA-DrawerCat' + (active ? '.is-active' : ''),
                    { type: 'button', 'aria-current': active ? 'page' : null, onclick: this.go(() => m.route.set(app.route('tag', { tags: t.slug() }))) },
                    [
                        m('span.UA-DrawerIcon', m('span.UA-DrawerDot', { style: color ? { background: color } : null })),
                        m('span.UA-DrawerCat-name', t.name()),
                        t.discussionCount ? m('span.UA-DrawerCat-count', String(t.discussionCount())) : null,
                    ]
                )
            );
        });

        return m('div.UA-DrawerExtras', [
            m('ul.UA-DrawerNav', nav),
            cats.length ? m('div.UA-DrawerLabel', 'Kategoriler') : null,
            cats.length ? m('ul.UA-DrawerCats', cats) : null,
            m('div.UA-DrawerTheme', [
                m('span.UA-DrawerIcon', fa('fas fa-moon')),
                m('span.UA-DrawerTheme-label', 'Koyu görünüm'),
                m('button.UA-Switch' + (isDark() ? '.is-on' : ''), { type: 'button', role: 'switch', 'aria-checked': isDark() ? 'true' : 'false', 'aria-label': 'Koyu görünüm', onclick: () => this.toggleTheme() }, m('i')),
            ]),
        ]);
    }
}
