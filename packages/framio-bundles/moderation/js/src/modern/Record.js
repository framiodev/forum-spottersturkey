import app from 'flarum/forum/app';
import Avatar from 'flarum/common/components/Avatar';
import Button from 'flarum/common/components/Button';
import Dropdown from 'flarum/common/components/Dropdown';
import Link from 'flarum/common/components/Link';
import humanTime from 'flarum/common/utils/humanTime';
import extractText from 'flarum/common/utils/extractText';
import WarningControls from '../moderator-warnings/forum/components/WarningControls';
import ModeratorNotesCreate from '../moderator-notes/forum/components/ModeratorNotesCreate';
import { canSuspend, canWarn, openAct } from './ActModal';

/**
 * Profildeki Moderasyon sekmesi (yeni tasarım): uyarılar ve yetkili notları tek listede, yeniden eskiye.
 * Üye kendi profilinde yalnız uyarılarını görür; notlar ve özel açıklamalar yetkiye bağlıdır (sunucu da göndermez).
 */
const LIMIT = 50;

export class Record {
  oninit({ attrs: { user } }) {
    this.warnings = [];
    this.notes = [];
    this.loading = true;
    this.user = user;
    this.load();
  }

  load() {
    const me = app.session.user;
    const quiet = { errorHandler: () => {} };
    const id = this.user.id();
    const seeWarnings = this.user.canViewWarnings && (this.user.canViewWarnings() || me === this.user);
    const seeNotes = me && me.canViewModeratorNotes && me.canViewModeratorNotes();
    this.loading = true;
    Promise.all([
      seeWarnings ? app.store.find('warnings', { filter: { userId: id } }, undefined, quiet).then((l) => (this.warnings = [...l].filter(Boolean))).catch(() => (this.failed = true)) : null,
      seeNotes ? app.store.find('moderatorNote', { filter: { subject: id }, page: { limit: LIMIT }, sort: '-createdAt' }, undefined, quiet).then((l) => { this.notes = [...l].filter(Boolean); this.more = !!(l.payload && l.payload.links && l.payload.links.next); }).catch(() => (this.failed = true)) : null,
    ]).then(() => { this.loading = false; m.redraw(); });
  }

  sync() {
    if (typeof this.user.visibleWarningCount() === 'number') this.user.pushAttributes({ visibleWarningCount: this.warnings.filter((w) => !w.isHidden()).length });
  }

  async removeNote(note) {
    if (!window.confirm(extractText('Bu not silinsin mi? Bu işlem geri alınamaz.'))) return;
    try {
      await note.delete();
      this.notes = this.notes.filter((n) => n !== note);
    } catch (e) {}
    m.redraw();
  }

  menu(items, label) {
    return items.length ? <Dropdown className="Tp-more" buttonClassName="Button" menuClassName="Dropdown-menu--right" icon="fas fa-ellipsis-h" label="" accessibleToggleLabel={label}>{items}</Dropdown> : null;
  }

  row(x) {
    const note = !!x.note;
    const by = x.addedByUser();
    const post = !note && x.post() ? x.post() : null;
    const secret = !note && canWarn() ? x.privateComment() : null;
    const points = note ? 0 : x.strikes() || 0;
    const controls = note
      ? app.session.user.canDeleteModeratorNotes && app.session.user.canDeleteModeratorNotes() ? [<Button icon="far fa-trash-alt" onclick={() => this.removeNote(x)}>Notu sil</Button>] : []
      : WarningControls.controls(x, { attrs: { ondelete: () => { this.warnings = this.warnings.filter((w) => w !== x); this.sync(); }, onchange: () => this.sync() } }).toArray();
    return (
      <article key={(note ? 'n' : 'w') + x.id()} className={'Md-event' + (!note && x.isHidden() ? ' is-hidden' : '')}>
        {by ? <Link href={app.route.user(by)} tabindex="-1" aria-hidden="true"><Avatar user={by} /></Link> : <Avatar user={null} />}
        <div>
          <p><b>{by ? <Link href={app.route.user(by)}>{by.displayName()}</Link> : 'Silinmiş üye'}</b> {note ? 'not ekledi' : 'uyardı'}{!note && x.isHidden() ? ' (geri çekildi)' : ''}</p>
          <div>{m.trust((note ? x.note() : x.publicComment()) || '')}</div>
          {secret ? <div className="is-secret"><small>Yetkililere: </small>{m.trust(secret)}</div> : null}
          {post ? <small><Link href={app.route.post(post)}>{post.discussion() ? `${post.discussion().title()} konusundaki mesajı için` : 'İlgili mesajı gör'}</Link></small> : null}
        </div>
        <div>{note ? null : <b>{points} puan</b>}<small>{humanTime(x.createdAt())}</small></div>
        {this.menu(controls, note ? 'Not işlemleri' : 'Uyarı işlemleri')}
      </article>
    );
  }

  view() {
    const u = this.user;
    const me = app.session.user;
    const own = me === u;
    const mayNote = me && me.canCreateModeratorNotes && me.canCreateModeratorNotes();
    const seeNotes = me && me.canViewModeratorNotes && me.canViewModeratorNotes();
    const list = [...this.warnings, ...this.notes].sort((a, b) => b.createdAt() - a.createdAt());
    const live = this.warnings.filter((w) => !w.isHidden());
    const points = live.reduce((n, w) => n + (w.strikes() || 0), 0);
    const end = u.suspendedUntil && u.suspendedUntil();
    const out = end && end > new Date();
    return (
      <div className="Pf-about Md-record">
        <div className="Tp-friends">
          <header>
            <h2>{own && !canWarn() ? 'Uyarılarınız' : 'Geçmiş'}</h2>
            {canWarn() && !own ? <button type="button" onclick={() => openAct({ user: u, callback: () => this.load() })}>Uyar</button> : null}
            {mayNote ? <button type="button" onclick={() => app.modal.show(ModeratorNotesCreate, { user: u, callback: () => this.load() })}>Not ekle</button> : null}
          </header>
          <div>{list.map((x) => this.row(x))}</div>
          {!list.length ? <p className="Tp-none">{this.loading ? 'Kayıtlar geliyor' : this.failed ? 'Kayıtlar alınamadı. Sayfayı yenileyin.' : seeNotes ? 'Bu üye için uyarı ya da not yok.' : 'Uyarı yok.'}</p> : null}
          {this.more ? <p className="Tp-none">Son {LIMIT} not gösteriliyor.</p> : null}
        </div>
        <aside className="Pf-side">
          <section><h3>Özet</h3><div className="Md-sum"><b>{points}</b> uyarı puanı</div><div className="is-muted">{live.length} uyarı{seeNotes ? `, ${this.notes.length}${this.more ? '+' : ''} not` : ''}</div></section>
          {canSuspend(u) || out ? <section><h3>Durum</h3><div>{out ? (end.getFullYear() >= 2038 ? 'Süresiz uzaklaştırılmış' : `${end.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} ${end.getFullYear()} tarihine kadar uzaklaştırılmış`) : 'Hesabı açık'}</div>{canSuspend(u) ? <button type="button" onclick={() => openAct({ user: u, tab: 'suspend' })}>{out ? 'Değiştir ya da kaldır' : 'Uzaklaştır'}</button> : null}</section> : null}
          {seeNotes ? <section><h3>Kim görür</h3><div className="is-muted">Uyarıları üye de görür. Notları ve özel açıklamaları yalnız yetkililer görür.</div></section> : null}
        </aside>
      </div>
    );
  }
}
/** Uyarılar ve Moderatör notları sayfalarının ikisi de bu sekmeyi gösterir */
export const recordTab = (page) => (page.user ? <Record key={'rec' + page.user.id()} user={page.user} /> : null);
