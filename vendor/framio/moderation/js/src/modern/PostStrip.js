import { extend, override } from 'flarum/common/extend';
import Post from 'flarum/forum/components/Post';
import app from 'flarum/forum/app';
import humanTime from 'flarum/common/utils/humanTime';
import { flagInfo, isModern } from './util';
import { openAct } from './ActModal';

const NAMES = { approve: 'Onayla', hide: 'Sil', restore: 'Geri getir', delete: 'Kalıcı sil' };

/** Konu içinde bildirilen ya da onay bekleyen mesajın üstündeki tek satır (yeni tasarım). İşlemler çekirdeğin kendi düğmeleridir. */
export default function installPostStrip() {
  override(Post.prototype, 'header', function (original) {
    const vdom = original();
    const post = this.attrs.post;
    const flags = ((post.flags && post.flags()) || []).filter(Boolean);
    if (!isModern() || !flags.length) return vdom;

    const infos = flags.map((f) => [flagInfo(f), f]);
    const first = infos[0][0];
    const reports = infos.filter(([i]) => !i.approval);
    const actions = this.flagActionItems();
    const group = actions.has('controls') ? actions.get('controls').children : [];
    const buttons = (Array.isArray(group) ? group.flat() : [group]).filter((b) => b && b.attrs && b.attrs.onclick);
    const who = post.user();
    const me = app.session.user;
    return (
      <div className="Md-why is-strip">
        <b>{[...new Set(infos.map(([i]) => i.title))].join(', ')}</b>
        <span>
          {first.approval ? 'Üyeler bu mesajı henüz görmüyor. ' : ''}
          {reports.length > 1 ? `${reports.length} üye bildirdi, ` : reports.length && reports[0][0].by ? `${reports[0][0].by.displayName()} bildirdi, ` : ''}
          {humanTime(infos[0][1].createdAt())}
          {reports.filter(([i]) => i.detail).map(([i]) => <em>“{i.detail}”</em>)}
        </span>
        <div>
          {buttons.map((b) => <button type="button" onclick={b.attrs.onclick}>{NAMES[b.itemName] || b.children}</button>)}
          {!first.approval && actions.has('dismiss') ? <button type="button" onclick={actions.get('dismiss').attrs.onclick}>Sorun yok</button> : null}
          {who && me && me.canManageWarnings && me.canManageWarnings() ? <button type="button" onclick={() => openAct({ user: who, post })}>Üyeyi uyar</button> : null}
        </div>
      </div>
    );
  });

  // Şerit varken mesajın başlığındaki "onay bekliyor" yazısı ikinci kez durmasın
  extend('flarum/forum/components/CommentPost', 'headerItems', function (items) {
    if (isModern() && items.has('unapproved') && ((this.attrs.post.flags && this.attrs.post.flags()) || []).filter(Boolean).length) items.remove('unapproved');
  });
}
