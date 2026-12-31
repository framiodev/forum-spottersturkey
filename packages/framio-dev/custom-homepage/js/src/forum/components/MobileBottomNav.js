import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import LogInModal from 'flarum/forum/components/LogInModal';

const svg = (children, size = 24, sw = 2) =>
    m('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, children);

const ICON = {
    home: () => svg([m('path', { d: 'M4 11l8-7 8 7v9H4z' })]),
    search: () => svg([m('circle', { cx: 11, cy: 11, r: 7 }), m('path', { d: 'M20 20l-4-4' })]),
    plus: () => svg([m('path', { d: 'M12 5v14M5 12h14' })], 26, 2.4),
    compass: () => svg([m('circle', { cx: 12, cy: 12, r: 9 }), m('path', { d: 'M15.5 8.5l-2 5-5 2 2-5z' })]),
    bell: () => svg([m('path', { d: 'M6 17V11a6 6 0 0112 0v6l2 2H4z' }), m('path', { d: 'M10 21h4' })]),
    user: () => svg([m('circle', { cx: 12, cy: 8, r: 4 }), m('path', { d: 'M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7' })]),
};

/** Telefondaki Ara düğmeleri çekirdeğin (çekmecedeki) arama düğmesini tetikler. */
export function openGlobalSearch() {
    const btn = document.querySelector('#drawer .item-search .Search-input, .item-search .Search-input');
    if (btn) btn.click();
}

/**
 * Yeni tartışma için bağlam etiketleri:
 *  - kategori sayfasındaysa o kategori (üst kategorisiyle birlikte),
 *  - bir konunun içindeyse o konunun etiketleri,
 *  - başka yerde boş (kullanıcı kendisi seçer).
 * Kullanıcının tartışma başlatamadığı etiketler elenir.
 */
export function contextTags() {
    let tags = [];
    try {
        if (m.route.param('tags') && app.currentTag) {
            const tag = app.currentTag();
            if (tag) {
                const parent = tag.parent && tag.parent();
                tags = parent ? [parent, tag] : [tag];
            }
        } else if (((m.route.get && m.route.get()) || '').indexOf('/d/') === 0) {
            // app.current konudan çıkınca bayat kalıyor; yalnızca konu rotasındayken kullan
            const discussion = app.current && app.current.get && app.current.get('discussion');
            if (discussion && typeof discussion.tags === 'function') {
                tags = (discussion.tags() || []).filter(Boolean);
            }
        }
    } catch (e) {
        tags = [];
    }
    return tags.filter((t) => !t.canStartDiscussion || t.canStartDiscussion());
}

/** Mobil sayfa gruplarını (Akış / Galeri / Keşfet) rotadan çıkarır. */
export function mobileSection(path) {
    path = path || '/';
    if (path.indexOf('/kesfet') === 0) return 'explore';
    if (path.indexOf('sort=gallery') !== -1 || path.indexOf('/gallery') === 0) return 'gallery';
    if (path === '/' || path === '' || path.indexOf('/all') === 0 || path === '/tags' || path.indexOf('/?') === 0) return 'feed';
    return null;
}

export default class MobileBottomNav extends Component {
    view() {
        const path = (m.route.get && m.route.get()) || '/';
        const user = app.session && app.session.user;
        const isHome = ['feed', 'gallery'].includes(mobileSection(path));
        const isNotif = path.indexOf('/notifications') === 0;
        const isProfile = !!user && path.indexOf('/u/' + user.slug()) === 0;
        const unread = user && typeof user.unreadNotificationCount === 'function' ? user.unreadNotificationCount() : 0;

        const item = (cls, label, icon, onclick, extra) =>
            m('button.UA-MobileBottomNav-item' + cls, { type: 'button', 'aria-label': label, 'aria-current': cls.indexOf('is-active') !== -1 ? 'page' : null, onclick }, [icon, m('span.UA-MobileBottomNav-label', label), extra]);

        const needLogin = (fn) => () => {
            if (!user) {
                app.modal.show(LogInModal);
                return;
            }
            fn();
        };

        return m('nav.UA-MobileBottomNav', { 'aria-label': 'Mobil Gezinme' }, [
            item(isHome ? '.is-active' : '', 'Ana', ICON.home(), () => m.route.set('/')),

            item('', 'Ara', ICON.search(), openGlobalSearch),

            m(
                'button.UA-MobileBottomNav-item.UA-MobileBottomNav-item--create',
                {
                    type: 'button',
                    'aria-label': 'Yeni paylaşım',
                    onclick: needLogin(() => {
                        // Masaüstündeki "Bir Tartışma Başlat" gibi: açık olduğun kategori / konunun etiketleri önceden seçili gelir
                        // Konu içindeyken "+" masaüstündeki gibi yanıt yazar
                        const onDiscussion = ((m.route.get && m.route.get()) || '').indexOf('/d/') === 0;
                        const discussion = onDiscussion && app.current && app.current.get && app.current.get('discussion');
                        if (discussion && discussion.canReply && discussion.canReply()) {
                            import('flarum/forum/components/ReplyComposer').then(({ default: ReplyComposer }) => {
                                app.composer.load(ReplyComposer, { user, discussion });
                                app.composer.show();
                            });
                            return;
                        }
                        const tags = contextTags();
                        import('flarum/forum/components/DiscussionComposer').then(({ default: DiscussionComposer }) => {
                            const loaded = app.composer.load(DiscussionComposer, { user });
                            app.composer.show();
                            Promise.resolve(loaded).then(() => {
                                app.composer.fields.tags = tags;
                                m.redraw();
                            });
                        });
                    }),
                },
                m('span.UA-MobileBottomNav-plus', ICON.plus())
            ),

            item(path.indexOf('/kesfet') === 0 ? '.is-active' : '', 'Keşfet', ICON.compass(), () => m.route.set('/kesfet')),

            item(isProfile ? '.is-active' : '', 'Profil', ICON.user(), needLogin(() => m.route.set(app.route.user(user)))),
        ]);
    }
}
