import { extend } from 'flarum/common/extend';
import app from 'flarum/forum/app';

let lastTrackedQuery = '';
let debounceTimer = null;

function trackSearchQuery(query) {
    const q = (query || '').trim();
    if (!q || q.length < 2 || q === lastTrackedQuery) return;
    const apiUrl = app.forum && typeof app.forum.attribute === 'function' ? app.forum.attribute('apiUrl') : null;
    if (!apiUrl) return;
    
    lastTrackedQuery = q;

    m.request({
        method: 'POST',
        url: apiUrl + '/seo/searches',
        headers: { 'X-CSRF-Token': app.session.csrfToken },
        body: {
            query: q
        }
    }).catch(() => {});
}

export default function () {
    // Intercept search input/submit in Flarum search component
    // Arama bileşeni gerektiğinde yüklenir: adla bağlanır
    extend('flarum/forum/components/Search', 'oncreate', function (_original, vnode) {
        const root = vnode?.dom || this.element;
        const input = root ? root.querySelector('input') : null;
        if (input) {
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    clearTimeout(debounceTimer);
                    trackSearchQuery(input.value);
                }
            });

            input.addEventListener('input', () => {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => {
                    if (input.value && input.value.trim().length >= 3) {
                        trackSearchQuery(input.value);
                    }
                }, 1500);
            });
        }
    });
}
