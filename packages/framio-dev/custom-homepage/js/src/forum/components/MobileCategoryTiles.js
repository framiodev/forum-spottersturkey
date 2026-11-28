import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';

/**
 * Aşama 4 — Kategori sayfasında alt kategori kartları (Marka / Şehir…).
 * Yalnızca telefonda CSS ile görünür; veri etiket deposundan gelir.
 */
export default class MobileCategoryTiles extends Component {
    view() {
        const slug = m.route.param('tags');
        if (!slug) return null;

        const all = (app.store && app.store.all('tags')) || [];
        const tag = all.find((t) => t.slug() === slug);
        if (!tag) return null;

        const kids = all
            .filter((t) => t.parent() && t.parent().id() === tag.id() && !(t.isHidden && t.isHidden()))
            .sort((a, b) => (a.position() ?? 999) - (b.position() ?? 999));
        if (!kids.length) return null;

        return m('section.UA-CatTiles', [
            m('div.UA-SectionHead', [m('h2.UA-SectionTitle', 'Alt kategoriler'), m('span.UA-SectionMeta', kids.length + ' kategori')]),
            m(
                'div.UA-CatTiles-grid',
                kids.map((k) =>
                    m('button.UA-CatTile', { type: 'button', onclick: () => m.route.set(app.route.tag(k)) }, [
                        m('span.UA-CatTile-text', [m('span.UA-CatTile-name', k.name()), m('span.UA-CatTile-count', (k.discussionCount ? k.discussionCount() : 0) + ' konu')]),
                        m('span.UA-CatTile-arrow', { 'aria-hidden': 'true' }, '›'),
                    ])
                )
            ),
        ]);
    }
}
