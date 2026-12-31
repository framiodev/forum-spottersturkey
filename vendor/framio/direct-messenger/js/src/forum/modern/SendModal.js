import app from 'flarum/forum/app';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import NewConversationModal from '../components/NewConversationModal';
import messengerState from '../states/messengerState';
import { api, avatar, groupAvatar, icon, describePost } from './util';

/**
 * Yeni mesaj ve "Gönder" penceresi. Gönderi paylaşılırken seçilen herkese ayrı ayrı gider;
 * grup yalnız "Yeni mesaj"da birden çok üye seçilince kurulur.
 * attrs: sharePost, onConversationCreated(id)
 */
export default class SendModal extends NewConversationModal {
  oninit(vnode) {
    super.oninit(vnode);
    this.picked = new Map(); // anahtar → { kind: 'user'|'group'|'channel', id, name }
    this.sending = false;
    this.about = this.attrs.sharePost ? describePost(this.attrs.sharePost) : null;
    if (this.about && !messengerState.conversations.length) messengerState.fetchConversations(false);
  }

  className() {
    return 'Dm-send' + (this.about && this.about.photo ? ' has-photo' : '');
  }

  title() {
    return this.attrs.sharePost ? 'Gönder' : 'Yeni mesaj';
  }

  toggle(target) {
    const key = target.kind + target.id;
    if (this.picked.has(key)) this.picked.delete(key);
    else this.picked.set(key, target);
  }

  targets() {
    const q = this.searchQuery().trim().toLocaleLowerCase('tr-TR');
    const hit = (name) => !q || String(name).toLocaleLowerCase('tr-TR').includes(q);
    const users = (q.length >= 2 ? this.searchResults : this.suggestedUsers.filter((u) => hit(u.displayName()) || hit(u.username())))
      .map((u) => ({ kind: 'user', id: u.id(), name: u.displayName(), face: avatar(u.avatarUrl(), u.displayName()) }));
    if (!this.attrs.sharePost) return users;
    const groups = messengerState.conversations.filter((c) => c.attributes.isGroup && hit(c.attributes.title)).map((c) => ({ kind: 'group', id: c.id, name: c.attributes.title, face: groupAvatar() }));
    const channels = this.channels.filter((c) => hit(c.name)).map((c) => ({ kind: 'channel', id: c.id, name: c.name, face: <span className="Dm-av is-group"><span>{icon(c.icon)}</span></span> }));
    // Önce yazıştıkların, sonra gruplar ve kanallar, en sonda diğer üyeler
    const known = new Set(messengerState.conversations.map((c) => String(c.attributes.otherUserId)));
    return [...users.filter((u) => known.has(String(u.id))), ...groups, ...channels, ...users.filter((u) => !known.has(String(u.id)))];
  }

  payload() {
    const post = this.attrs.sharePost;
    return JSON.stringify({
      postId: post.id(),
      title: post.discussion().title(),
      url: app.route.post(post),
      imageUrl: this.about.photo,
      kunye: this.about.lines,
      excerpt: this.about.text.slice(0, 100),
      userMessage: this.userMessage().trim(),
    });
  }

  conversation(ids, title) {
    return app.request({ method: 'POST', url: api('/conversations'), body: { data: { attributes: { recipientIds: ids, ...(title ? { title } : {}) } } } }).then((res) => res.data.id);
  }

  async share() {
    this.sending = true;
    const content = this.payload();
    const message = (id) => app.request({ method: 'POST', url: api('/messages'), body: { data: { attributes: { conversationId: id, content, type: 'post_share' } } } });
    const list = [...this.picked.entries()];
    const results = await Promise.allSettled(list.map(([, t]) => {
      if (t.kind === 'channel') return app.request({ method: 'POST', url: api('/text-channels/' + t.id + '/messages'), body: { message: content, type: 'post_share' } });
      return t.kind === 'group' ? message(t.id) : this.conversation([t.id]).then(message);
    }));
    this.sending = false;
    messengerState.fetchConversations(false);
    // Gidenler seçimden düşer; kalanlar için pencere açık kalır, ikinci deneme aynı kişiye iki kez göndermez
    const names = [];
    results.forEach((r, i) => { if (r.status === 'fulfilled') { names.push(list[i][1].name); this.picked.delete(list[i][0]); } });
    if (this.picked.size) {
      this.failed = [...this.picked.values()].map((t) => t.name).join(', ') + ' için gönderilemedi. Yeniden deneyin.';
      m.redraw();
      return;
    }
    this.hide();
    app.alerts.show({ type: 'success' }, names.length > 1 ? `Gönderi ${names.length} yere gönderildi.` : `Gönderi gönderildi: ${names[0]}`);
  }

  start() {
    const ids = [...this.picked.values()].map((t) => t.id);
    this.sending = true;
    this.conversation(ids, ids.length > 1 ? this.groupTitle().trim() : '').then((id) => {
      this.hide();
      messengerState.fetchConversations(false);
      if (this.attrs.onConversationCreated) this.attrs.onConversationCreated(id);
    }).catch(() => { this.sending = false; m.redraw(); });
  }

  content() {
    const share = !!this.attrs.sharePost;
    const n = this.picked.size;
    const list = this.targets();
    const label = this.sending ? 'Gönderiliyor' : share ? (n > 1 ? `${n} kişiye gönder` : 'Gönder') : n > 1 ? `${n + 1} kişilik grup kur` : 'Sohbeti aç';
    const many = share && [...this.picked.values()].some((t) => t.kind !== 'user');
    return (
      <div className="Modal-body">
        {this.about && this.about.photo ? <div className="Dm-sendPhoto"><img src={this.about.photo} alt="" /></div> : null}
        <div className="Dm-sendSide">
          {share ? <p className="Dm-about"><b>{this.about.lines[0] || this.attrs.sharePost.discussion().title()}</b>{this.about.lines.slice(1).join(', ') || this.about.text.slice(0, 90)}</p> : null}
          <label className="Dm-search">{icon('fas fa-search')}<input type="text" value={this.searchQuery()} placeholder={share ? 'Üye ya da kanal ara' : 'Üye ara'} oninput={(e) => { this.searchQuery(e.target.value); this.searchUsers(); }} /></label>
          <div className="Dm-faces">
            {this.loading ? <LoadingIndicator /> : list.length ? list.map((t) => {
              const on = this.picked.has(t.kind + t.id);
              return <button type="button" key={t.kind + t.id} className={on ? 'is-on' : ''} aria-pressed={String(on)} title={t.name} onclick={() => this.toggle(t)}>{t.face}{on ? <i className="fas fa-check" aria-hidden="true"></i> : null}<span>{t.name}</span></button>;
            }) : <p className="Dm-empty">Bu adda üye bulunamadı.</p>}
          </div>
          {share ? <input type="text" className="Dm-note" value={this.userMessage()} placeholder="Mesaj ekle" oninput={(e) => this.userMessage(e.target.value)} /> : n > 1 ? <input type="text" className="Dm-note" value={this.groupTitle()} placeholder="Grup adı, isterseniz" oninput={(e) => this.groupTitle(e.target.value)} /> : null}
          {this.failed ? <p className="Dm-failed" role="alert">{this.failed}</p> : null}
          <button type="button" className="Dm-main" disabled={!n || this.sending} onclick={() => (share ? this.share() : this.start())}>{many && n > 1 && !this.sending ? `${n} yere gönder` : label}</button>
        </div>
      </div>
    );
  }
}
