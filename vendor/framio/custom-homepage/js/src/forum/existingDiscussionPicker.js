import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';

/**
 * "Mevcut tartışmaya ekle": yeni paylaşım yazma ekranında kategori seçimini mevcut bir tartışmayı seçmeye kadar götürür.
 * Kategori seç → o kategorideki tartışmalar (aranabilir) → birini seç → yazma ekranı yanıt moduna geçer
 * (yazılan metin ve yüklenen fotoğrafların künyesi korunur, başlık alanı kalkar).
 *
 * Kendi başına çalışan küçük bir Mithril paneli: Flarum'un tembel yüklenen modal/composer modüllerini
 * başlatma sırasında içe aktarmaz (bkz. composerPhotoButton.js notu). ReplyComposer yalnızca seçim anında import() edilir.
 */

const PAGE = 20;

const allTags = () => {
    try {
        return (app.store.all('tags') || []).filter((t) => !(t.isHidden && t.isHidden()));
    } catch (e) {
        return [];
    }
};

const parentOf = (t) => {
    const p = t.parent && t.parent();
    return p && p.id ? p : null;
};

const byPosition = (a, b) => (a.position ? a.position() || 0 : 0) - (b.position ? b.position() || 0 : 0);

const formatDate = (d) => {
    try {
        return d ? new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    } catch (e) {
        return '';
    }
};

class ExistingDiscussionPicker extends Component {
    oninit(vnode) {
        super.oninit(vnode);
        this.tag = null;
        this.q = '';
        this.items = [];
        this.loading = false;
        this.more = false;
        this.failed = false;
        this.offset = 0;
        this.token = 0;
        this.timer = null;
    }

    oncreate(vnode) {
        super.oncreate(vnode);
        this.onkey = (e) => {
            if (e.key === 'Escape') this.attrs.onclose();
        };
        document.addEventListener('keydown', this.onkey);
        setTimeout(() => {
            const input = this.element && this.element.querySelector('input');
            if (input) input.focus();
        }, 60);
    }

    onremove(vnode) {
        super.onremove(vnode);
        document.removeEventListener('keydown', this.onkey);
        clearTimeout(this.timer);
    }

    hasQuery() {
        return this.q.trim().length > 0;
    }

    schedule() {
        clearTimeout(this.timer);
        if (!this.hasQuery() && !this.tag) {
            this.token++; // süren isteği yok say
            this.items = [];
            this.loading = false;
            return;
        }
        this.timer = setTimeout(() => this.load(true), 260);
    }

    pickTag(tag) {
        this.tag = tag;
        this.q = '';
        this.load(true);
    }

    back() {
        this.tag = null;
        this.q = '';
        this.items = [];
        this.more = false;
        this.failed = false;
    }

    load(reset) {
        const token = ++this.token;
        if (reset) {
            this.items = [];
            this.offset = 0;
        }
        this.loading = true;
        this.failed = false;
        m.redraw();

        const params = { sort: '-lastPostedAt', include: 'tags', page: { limit: PAGE, offset: this.offset } };
        const term = this.q.trim();
        if (term) {
            params.filter = { q: term + (this.tag ? ' tag:' + this.tag.slug() : '') };
            delete params.sort; // arama kendi alaka sırasını kullanır
        } else if (this.tag) {
            params.filter = { tag: this.tag.slug() };
        }

        app.store
            .find('discussions', params)
            .then((results) => {
                if (token !== this.token) return;
                const list = Array.from(results || []);
                this.items = this.items.concat(list);
                this.offset += list.length;
                this.more = list.length >= PAGE;
            })
            .catch(() => {
                if (token !== this.token) return;
                this.failed = true;
            })
            .finally(() => {
                if (token !== this.token) return;
                this.loading = false;
                m.redraw();
            });
    }

    categoryRows() {
        const tags = allTags();
        const parents = tags.filter((t) => !parentOf(t)).sort(byPosition);
        const rows = [];
        parents.forEach((p) => {
            rows.push(this.categoryRow(p, false));
            tags
                .filter((c) => {
                    const cp = parentOf(c);
                    return cp && cp.id() === p.id();
                })
                .sort(byPosition)
                .forEach((c) => rows.push(this.categoryRow(c, true)));
        });
        return rows;
    }

    categoryRow(tag, child) {
        const color = tag.color && tag.color();
        return m(
            'button.UA-Picker-cat' + (child ? '.is-child' : ''),
            { type: 'button', onclick: () => this.pickTag(tag) },
            [
                m('span.UA-Picker-dot', { style: color ? { background: color } : null }),
                m('span.UA-Picker-catName', tag.name()),
                tag.discussionCount ? m('span.UA-Picker-count', String(tag.discussionCount())) : null,
                m('span.UA-Picker-chev', '›'),
            ]
        );
    }

    discussionRow(d) {
        const locked = d.canReply && !d.canReply();
        const tags = (d.tags && d.tags()) || [];
        const tagName = tags.filter(Boolean).length ? tags.filter(Boolean)[tags.filter(Boolean).length - 1].name() : '';
        const replies = Math.max(0, (d.commentCount ? d.commentCount() : 1) - 1);
        const meta = [tagName, replies + ' yanıt', formatDate(d.lastPostedAt && d.lastPostedAt())].filter(Boolean).join(' · ');

        return m(
            'button.UA-Picker-item' + (locked ? '.is-locked' : ''),
            { type: 'button', disabled: locked, onclick: () => this.attrs.onpick(d) },
            [m('span.UA-Picker-itemTitle', d.title()), m('span.UA-Picker-itemMeta', locked ? 'Kilitli: yanıt yazılamaz · ' + meta : meta)]
        );
    }

    view() {
        const browsing = !this.tag && !this.hasQuery();

        let body;
        if (browsing) {
            body = [m('div.UA-Picker-hint', 'Kategori seçin ya da konu adına göre arayın.'), ...this.categoryRows()];
        } else {
            body = [];
            this.items.forEach((d) => body.push(this.discussionRow(d)));
            if (this.loading) body.push(m('div.UA-Picker-state', 'Yükleniyor…'));
            else if (this.failed) body.push(m('div.UA-Picker-state', 'Konular yüklenemedi. Biraz sonra tekrar deneyin.'));
            else if (!this.items.length) body.push(m('div.UA-Picker-state', 'Bu aramayla eşleşen konu yok.'));
            if (this.more && !this.loading) body.push(m('button.UA-Picker-more', { type: 'button', onclick: () => this.load(false) }, 'Daha fazla göster'));
        }

        return m(
            'div.UA-Picker',
            {
                onclick: (e) => {
                    if (e.target === e.currentTarget) this.attrs.onclose();
                },
            },
            m('div.UA-Picker-panel', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Mevcut konuya ekle' }, [
                m('div.UA-Picker-head', [
                    this.tag ? m('button.UA-Picker-back', { type: 'button', 'aria-label': 'Geri', onclick: () => this.back() }, '‹') : null,
                    m('div.UA-Picker-title', this.tag ? this.tag.name() : 'Mevcut konuya ekle'),
                    m('button.UA-Picker-close', { type: 'button', 'aria-label': 'Kapat', onclick: () => this.attrs.onclose() }, '×'),
                ]),
                m(
                    'div.UA-Picker-search',
                    m('input.FormControl', {
                        type: 'search',
                        placeholder: this.tag ? this.tag.name() + ' içinde arayın…' : 'Konu ara…',
                        value: this.q,
                        oninput: (e) => {
                            this.q = e.target.value;
                            this.schedule();
                        },
                    })
                ),
                m('div.UA-Picker-body', body),
            ])
        );
    }
}

/** Seçici paneli açar; bir tartışma seçilince onPick(discussion) çağrılır. */
export function openExistingDiscussionPicker(onPick) {
    if (document.getElementById('ua-picker-root')) return;

    const root = document.createElement('div');
    root.id = 'ua-picker-root';
    document.body.appendChild(root);

    const onEsc = (e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation(); // arkadaki yazma ekranı kapanmasın
        close();
    };
    document.addEventListener('keydown', onEsc, true);

    const close = () => {
        document.removeEventListener('keydown', onEsc, true);
        m.mount(root, null);
        root.remove();
    };

    m.mount(root, {
        view: () =>
            m(ExistingDiscussionPicker, {
                onclose: close,
                onpick: (discussion) => {
                    close();
                    onPick(discussion);
                },
            }),
    });
}

/**
 * Yazma ekranını seçilen tartışmaya yanıt moduna geçirir; yazılan metni korur (başlık alanı kalkar).
 * hide() onay sormaz; load() ise sorardı (preventExit), bu yüzden önce hide().
 */
export async function switchComposerToReply(discussion) {
    const composer = app.composer;
    const user = app.session && app.session.user;
    if (!composer || !user) return;

    let saved = '';
    try {
        const f = composer.fields && composer.fields.content;
        saved = String((typeof f === 'function' ? f() : f) || '');
    } catch (e) {
        saved = '';
    }

    try {
        const ReplyComposer = (await import('flarum/forum/components/ReplyComposer')).default;
        // Taslak da yazıyla birlikte yeni konuya geçer; eskisi ortada kalmaz (süren kayıt önce biter)
        await Promise.resolve(composer.draftRequest).catch(() => null);
        const draft = composer.draft && composer.draft.exists ? composer.draft : undefined;
        composer.hide();
        // Yeni pencere sıfırdan kurulsun: yoksa eski bileşen ekranda kalır, taslak ona bağlanmaz
        m.redraw.sync();
        await composer.load(ReplyComposer, { user, discussion, originalContent: saved, draft });
        await composer.show();
    } catch (e) {
        app.alerts.show({ type: 'error' }, 'Yazma ekranı yanıt moduna geçirilemedi. Sayfayı yenileyip tekrar deneyin.');
    }
}
