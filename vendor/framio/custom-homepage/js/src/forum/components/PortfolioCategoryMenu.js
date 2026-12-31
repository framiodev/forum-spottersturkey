import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';

/**
 * portfolyo.spottersturkey.com'daki 2 sütunlu kategori açılır menüsü:
 * Sol sütun: ANA KATEGORİLER · Sağ sütun: seçili/üzerine gelinen kategorinin ALT KATEGORİLERİ.
 */
export default class PortfolioCategoryMenu extends Component {
    oninit(vnode) {
        super.oninit(vnode);
        this.open = false;
        this.hoveredTagId = null;

        if (!app.store.all('tags').length) {
            app.store.find('tags').then(() => m.redraw()).catch(() => {});
        }
    }

    oncreate(vnode) {
        super.oncreate(vnode);
        this.onDocClick = (e) => {
            if (this.open && this.element && !this.element.contains(e.target)) {
                this.open = false;
                m.redraw();
            }
        };
        this.onKey = (e) => {
            if (this.open && e.key === 'Escape') {
                this.open = false;
                m.redraw();
            }
        };
        document.addEventListener('click', this.onDocClick);
        document.addEventListener('keydown', this.onKey);
    }

    onremove(vnode) {
        super.onremove(vnode);
        document.removeEventListener('click', this.onDocClick);
        document.removeEventListener('keydown', this.onKey);
    }

    view(vnode) {
        const currentSlug = vnode.attrs.tagSlug ? String(vnode.attrs.tagSlug).toLowerCase() : '';
        const allTags = app.store.all('tags');
        const primaryTags = allTags
            .filter((t) => (!t.parent || !t.parent()) && t.position() !== null)
            .sort((a, b) => a.position() - b.position());

        const activeTag = currentSlug
            ? allTags.find((t) => t.slug && t.slug().toLowerCase() === currentSlug)
            : null;
        const activeParent = activeTag && typeof activeTag.parent === 'function' && activeTag.parent()
            ? activeTag.parent()
            : activeTag;

        const previewTagId = this.hoveredTagId || (activeParent ? activeParent.id() : (primaryTags[0] ? primaryTags[0].id() : null));
        const previewTag = primaryTags.find((t) => t.id() === previewTagId) || null;
        const subTags = previewTag
            ? allTags
                .filter((t) => typeof t.parent === 'function' && t.parent() && t.parent().id() === previewTag.id())
                .sort((a, b) => (a.position() ?? 999) - (b.position() ?? 999))
            : [];

        const triggerLabel = vnode.attrs.fixedLabel ? vnode.attrs.fixedLabel : activeTag ? activeTag.name() : (vnode.attrs.label || 'Akış');

        return (
            <div className={`Spotters-CatMenu ${this.open ? 'is-open' : ''}`}>
                <button
                    type="button"
                    className="Spotters-CatMenu-Trigger"
                    aria-expanded={this.open ? 'true' : 'false'}
                    onclick={(e) => {
                        e.stopPropagation();
                        this.open = !this.open;
                    }}
                >
                    <span>{triggerLabel}</span>
                    <i className={`icon fas fa-chevron-down Spotters-CatMenu-Chevron ${this.open ? 'is-open' : ''}`} />
                </button>

                {this.open && (
                    <div className="Spotters-CatPopover" onclick={(e) => e.stopPropagation()}>
                        <div className="Spotters-CatPopover-Left">
                            <div className="Spotters-CatPopover-Heading">ANA KATEGORİLER</div>
                            <Link
                                href={app.route('index', { sort: 'feed' })}
                                className={`Spotters-CatPopover-Item is-all ${!activeTag ? 'is-active' : ''}`}
                                onclick={() => { this.open = false; }}
                            >
                                <span className="Spotters-CatPopover-Label">Akış (Tümü)</span>
                                {!activeTag && <span className="Spotters-CatPopover-Dot" />}
                            </Link>
                            {primaryTags.map((tag) => {
                                const isActive = activeParent && activeParent.id() === tag.id();
                                return (
                                    <Link
                                        key={tag.id()}
                                        href={app.route('tag', { tags: tag.slug() })}
                                        className={`Spotters-CatPopover-Item ${isActive ? 'is-active' : ''}`}
                                        onmouseenter={() => { this.hoveredTagId = tag.id(); }}
                                        onclick={() => { this.open = false; }}
                                    >
                                        <span className="Spotters-CatPopover-Label">{tag.name()}</span>
                                        {isActive && <span className="Spotters-CatPopover-Dot" />}
                                    </Link>
                                );
                            })}
                        </div>

                        <div className="Spotters-CatPopover-Right">
                            <div className="Spotters-CatPopover-Heading">
                                {previewTag ? `${previewTag.name().toUpperCase()} ALT KATEGORİLERİ` : 'ALT KATEGORİLER'}
                            </div>
                            {subTags.length > 0 ? (
                                <div className="Spotters-CatPopover-SubGrid">
                                    {subTags.map((sub) => {
                                        const isSubActive = activeTag && activeTag.id() === sub.id();
                                        return (
                                            <Link
                                                key={sub.id()}
                                                href={app.route('tag', { tags: sub.slug() })}
                                                className={`Spotters-CatPopover-Item ${isSubActive ? 'is-active' : ''}`}
                                                onclick={() => { this.open = false; }}
                                            >
                                                <span className="Spotters-CatPopover-Label">{sub.name()}</span>
                                                {isSubActive && <span className="Spotters-CatPopover-Dot" />}
                                            </Link>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="Spotters-CatPopover-Empty">Bu kategoride alt kategori bulunmuyor.</div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        );
    }
}
