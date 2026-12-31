import imageFallback from '../common/imageFallback';
import app from 'flarum/admin/app';
import CustomHomepageSettingsPage from './components/CustomHomepageSettingsPage';
import installPanel from './panel';

app.initializers.add('framio-custom-homepage', () => {
    installPanel();
    imageFallback();
    (app.registry || app.registry)
        .for('framio-custom-homepage')
        .registerPage(CustomHomepageSettingsPage)
        .registerPermission(
            {
                icon: 'fas fa-home',
                label: 'Özel Ana Sayfa Ayarlarını Yönet',
                permission: 'framio-custom-homepage.manage_settings',
            },
            'moderate'
        );

    // Flarum 2 flarum/tags sürükle-bırak koruması:
    // Admin → Etiketler sayfasında bir ana kategori kapalıyken başka bir etiketi sürükleyince
    // DOM'da gizli kalan alt etiketler POST /api/tags/order isteğinde eksik gidip İkincil Etiket'e düşüyordu.
    // Bilerek İkincil Etiket'e taşınanların store'daki parent ilişkisi zaten null yapılır;
    // başka kategoriye taşınanlar ise order içinde zaten bulunur. Kalan kayıp çocuklar otomatik korunur.
    if (!app._framioTagOrderGuardInstalled && typeof app.request === 'function') {
        app._framioTagOrderGuardInstalled = true;
        const origRequest = app.request.bind(app);
        app.request = function (options) {
            try {
                if (
                    options &&
                    String(options.method || '').toUpperCase() === 'POST' &&
                    typeof options.url === 'string' &&
                    /\/tags\/order(?:\?|$)/.test(options.url) &&
                    options.body &&
                    Array.isArray(options.body.order)
                ) {
                    const order = options.body.order;
                    const seenIds = new Set();
                    for (const entry of order) {
                        if (entry && entry.id != null) seenIds.add(String(entry.id));
                        if (entry && Array.isArray(entry.children)) {
                            for (const cid of entry.children) {
                                if (cid != null) seenIds.add(String(cid));
                            }
                        }
                    }

                    const allTags = app.store.all('tags') || [];
                    for (const entry of order) {
                        if (!entry || entry.id == null) continue;
                        if (!Array.isArray(entry.children)) entry.children = [];
                        if (entry.children.length > 0) continue;

                        const pid = String(entry.id);
                        const missingChildren = allTags
                            .filter((t) => {
                                if (!t || seenIds.has(String(t.id()))) return false;
                                const p = typeof t.parent === 'function' ? t.parent() : null;
                                return p && String(p.id()) === pid;
                            })
                            .sort((a, b) => (a.position() ?? 9999) - (b.position() ?? 9999));

                        if (missingChildren.length > 0) {
                            for (const child of missingChildren) {
                                const cid = String(child.id());
                                entry.children.push(cid);
                                seenIds.add(cid);
                            }
                        }
                    }
                }
            } catch (e) {}

            return origRequest(options);
        };
    }
});