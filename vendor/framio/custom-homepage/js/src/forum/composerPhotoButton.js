import app from 'flarum/forum/app';
import { isNewDesign, isShowcase } from './utils/newDesign';
import { openExistingDiscussionPicker, switchComposerToReply } from './existingDiscussionPicker';

/**
 * Yazma ekranı (Threads tarzı) için küçük DOM katmanı. Modül içe aktarmaz; CSS ile birlikte çalışır.
 *  - Ekran türünü işaretler: .Composer[data-ua-kind="discussion|reply|edit"] (Gönder düğmesinin yazısı CSS ile buna göre gelir)
 *  - Üst çubuğa kısa başlık ekler ("Yeni paylaşım" / "Yanıt yaz" / "Gönderiyi düzenle")
 *  - Üst alanın başına kullanıcı adı satırı ekler (avatarın yanında, kategori seçimiyle aynı satırda)
 *  - Yeni paylaşımda "veya mevcut tartışmaya ekle" bağlantısı: kategori → mevcut tartışma seçimi, yazma ekranını yanıt moduna geçirir
 *  - Sol üstteki ×: boş bir yazma ekranını kapatır (içinde yazı varsa taslak olarak küçültür)
 *
 * ÖNEMLİ: Flarum 2'de Composer / ComposerButton / ReplyComposer tembel (lazy) yüklenir; başlangıçta kayıtlı değildir.
 * Statik import `undefined` verip başlatıcıyı çökertir, başlatıcı sırasında dinamik import() ise app.forum henüz
 * hazır olmadığından chunk yüklemesi patlar ("tam sürüm yüklenemedi" uyarısı). Bu yüzden hiçbir modül içe aktarılmaz:
 * öğeler DOM'a bir gözlemciyle eklenir, tıklamalar belge düzeyinde yakalanır.
 */
export default function composerPhotoButton() {
    if (window.__framioComposerPhoto) return;
    window.__framioComposerPhoto = true;

    const isPhone = () => {
        if (isNewDesign()) return false; // yeni tasarımın yazma penceresi kendi düğmelerini taşır
        try {
            return app.screen() === 'phone';
        } catch (e) {
            return window.innerWidth < 768;
        }
    };

    const submitButton = (composer) => composer.querySelector('.TextEditor-controls li.item-submit button, .TextEditor-controls li.item-submit .Button');

    // Yazma ekranı türü: yeni tartışma / yanıt / düzenleme
    const kindOf = (composer, sub) => {
        if (composer.querySelector('.ComposerBody--discussion')) return 'discussion';
        const label = sub ? (sub.textContent || '').trim().toLowerCase() : '';
        return /kaydet|save/.test(label) ? 'edit' : 'reply';
    };
    const TITLES = { discussion: 'Yeni paylaşım', reply: 'Yanıt yaz', edit: 'Gönderiyi düzenle' };

    const userName = () => {
        try {
            const u = app.session && app.session.user;
            return u ? u.displayName() : '';
        } catch (e) {
            return '';
        }
    };

    // Yanıtta konu, düzenlemede konu ve gönderi numarası
    const subject = () => {
        try {
            const { discussion, post } = app.composer.body.attrs;
            if (post) return post.discussion().title() + ', ' + post.number() + '. gönderi';
            return discussion ? discussion.title() : '';
        } catch (e) {
            return '';
        }
    };

    const ensure = () => {
        try {
            document.querySelectorAll('.Composer').forEach((composer) => {
                const sub = submitButton(composer);
                const kind = kindOf(composer, sub);

                // Gönder düğmesinin yazısı (Yayınla / Gönder / Kaydet) CSS ile bu işarete göre gelir
                if (composer.getAttribute('data-ua-kind') !== kind) composer.setAttribute('data-ua-kind', kind);

                // Başlık çubuğu: .Composer kökünün çocuğu (çekirdeğin mutlak konumlu kontrollerinden bağımsız)
                let titleEl = composer.querySelector(':scope > .UA-ComposerTitle');
                if (!titleEl) {
                    titleEl = document.createElement('div');
                    titleEl.className = 'UA-ComposerTitle';
                    composer.appendChild(titleEl);
                }
                const modern = composer.classList.contains('Compose');
                const quick = composer.classList.contains('Compose--quick');
                const title = quick ? 'İçerik paylaş' : modern && kind === 'discussion' ? 'Yeni konu' : TITLES[kind];
                if (titleEl.textContent !== title) titleEl.textContent = title;
                // Yeni tasarım: yanıtlanan konunun adı başlığın yanında (CSS ::after ile)
                const about = modern && !quick ? subject() : '';
                if ((titleEl.getAttribute('data-about') || '') !== about) titleEl.setAttribute('data-about', about);

                // Kullanıcı adı satırı: üst alan listesinin sonuna eklenir, CSS ile en başa alınır (order)
                const header = composer.querySelector('.ComposerBody-header');
                if (header) {
                    let who = header.querySelector(':scope > .item-framio-who');
                    if (!who) {
                        who = document.createElement('li');
                        who.className = 'item-framio-who';
                        who.innerHTML = '<span class="UA-WhoName"></span>';
                        header.appendChild(who);
                    }
                    const name = userName();
                    const nameEl = who.firstChild;
                    if (name && nameEl.textContent !== name) nameEl.textContent = name;

                    // "veya mevcut tartışmaya ekle": yalnızca yeni tartışma yazarken
                    let existing = header.querySelector(':scope > .item-framio-existing');
                    if (kind === 'discussion') {
                        if (!existing) {
                            existing = document.createElement('li');
                            existing.className = 'item-framio-existing';
                            existing.innerHTML = '<button type="button" class="Button Button--link">' + (isShowcase() ? 'Mevcut konuya ekle' : 'veya mevcut tartışmaya ekle') + '</button>';
                            header.appendChild(existing);
                        }
                    } else if (existing) {
                        existing.remove();
                    }
                }
            });
        } catch (e) {
            // Eklenemese bile yazma ekranı çalışmaya devam eder
        }
    };

    let queued = false;
    const schedule = () => {
        if (queued) return;
        queued = true;
        // setTimeout: arka plandaki sekmede requestAnimationFrame durur ve durum bir adım geriden gelirdi
        setTimeout(() => {
            queued = false;
            ensure();
        }, 30);
    };

    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    schedule();

    document.addEventListener(
        'click',
        (e) => {
            try {
                const target = e.target;
                if (!target || !target.closest) return;

                // "veya mevcut tartışmaya ekle": seçici panel; seçilince yazma ekranı yanıt moduna geçer
                if (target.closest('.Composer .item-framio-existing button')) {
                    e.preventDefault();
                    e.stopPropagation();
                    openExistingDiscussionPicker((discussion) => switchComposerToReply(discussion));
                    return;
                }

                // Sol üst × ("küçült"): boş bir yazma ekranını kapatsın (içinde yazı varsa taslak olarak küçülür)
                if (isPhone() && target.closest('.Composer .item-minimize button')) {
                    const state = app.composer;
                    if (!state || typeof state.close !== 'function') return;
                    const fields = state.fields || {};
                    const read = (f) => String((typeof f === 'function' ? f() : f) || '').trim();
                    if (!read(fields.content) && !read(fields.title)) {
                        e.preventDefault();
                        e.stopPropagation();
                        state.close();
                    }
                }
            } catch (err) {
                // Hata olursa olay normal akışına devam eder
            }
        },
        true
    );
}
