import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';

/**
 * Kategori içi dinamik alt kategori / marka hızlı geçiş şeridi (BusPhoto / TransPhoto mantığı).
 * Bir ana kategorideyken alt kategorileri, bir alt kategorideyken kardeş kategorileri yatay şeritte listeler.
 */
export default class CategorySubTags extends Component {
    view() {
        if (app.current.get('routeName') !== 'tag') return null;

        const slug = String(m.route.param('tags') || '').toLowerCase();
        if (!slug) return null;

        const allTags = app.store.all('tags');
        const currentTag = allTags.find((t) => t.slug && t.slug().toLowerCase() === slug);
        if (!currentTag) return null;

        const parentTag = typeof currentTag.parent === 'function' ? currentTag.parent() : null;
        const rootTag = parentTag || currentTag;

        const children = allTags
            .filter((t) => {
                const p = typeof t.parent === 'function' ? t.parent() : null;
                return p && p.id() === rootTag.id();
            })
            .sort((a, b) => (a.position() ?? 999) - (b.position() ?? 999));

        if (!children.length) return null;

        return (
            <nav className="Spotters-SubTagBar" aria-label="Alt kategoriler">
                <div className="Spotters-SubTagBar-Track">
                    <Link
                        href={app.route('tag', { tags: rootTag.slug() })}
                        className={`Spotters-SubTagItem ${currentTag.id() === rootTag.id() ? 'is-active' : ''}`}
                    >
                        Tümü
                    </Link>
                    {children.map((child) => (
                        <Link
                            key={child.id()}
                            href={app.route('tag', { tags: child.slug() })}
                            className={`Spotters-SubTagItem ${currentTag.id() === child.id() ? 'is-active' : ''}`}
                        >
                            {child.name()}
                        </Link>
                    ))}
                </div>
            </nav>
        );
    }
}
