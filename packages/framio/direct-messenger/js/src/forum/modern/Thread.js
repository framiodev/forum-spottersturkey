import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import messengerState from '../states/messengerState';
import Composer, { record } from './Composer';
import VoiceNote from './VoiceNote';
import { api, avatar, me, icon, tool, stamp, clock, linkify, postCard, sharedPost, parseJson, keepAtEnd, followEnd } from './util';

const senderOf = (msg) => String(msg.relationships.user.data.id);

/**
 * Özel mesaj yazışması (sayfada ve açılır pencerede aynı). Her sohbet kendi örneğinde yaşar: key=conversationId.
 * attrs: conversationId, conv, onphoto(adres), onchange (gönderince listeyi tazelemek için)
 */
export default class Thread extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.messages = [];
    this.loading = true;
    // Pencere büyütülüp küçültülünce yarım kalan yazı kaybolmaz
    this.text = messengerState.drafts[this.attrs.conversationId] || '';
    this.reply = null;
    this.editing = null;
    this.file = null;
    this.busy = false;
    this.load();
    this.timer = setInterval(() => !document.hidden && !this.loading && this.load(true), 3500);
  }

  onremove() {
    this.gone = true;
    clearInterval(this.timer);
    if (this.stop) this.stop(false);
    if (this.preview) URL.revokeObjectURL(this.preview);
  }

  load(quiet) {
    app.request({ method: 'GET', url: api('/messages?id=' + this.attrs.conversationId), errorHandler: quiet ? () => {} : undefined }).then((res) => {
      if (this.gone) return;
      const list = res.data || [];
      const known = this.messages.length;
      const fresh = list.length > known && known && senderOf(list[list.length - 1]) !== me();
      const same = quiet && list.length === known && list.every((x, i) => x.id === this.messages[i].id && x.attributes.updatedAt === this.messages[i].attributes.updatedAt && x.attributes.isStarred === this.messages[i].attributes.isStarred);
      this.loading = false;
      if (same) return;
      this.messages = list;
      if (fresh && this.attrs.onfresh) this.attrs.onfresh();
      if (!quiet) this.changed();
      this.tellPhoto();
      m.redraw();
    }).catch(() => { this.loading = false; this.failed = !quiet; m.redraw(); });
  }

  tellPhoto() {
    if (!this.attrs.onphoto) return;
    const last = [...this.messages].reverse().map((x) => (x.attributes.type === 'image' ? x.attributes.content : x.attributes.type === 'post_share' ? sharedPost(x.attributes.content).photo : null)).find(Boolean);
    this.attrs.onphoto(last || null);
  }

  changed() {
    messengerState.fetchConversations(false);
    if (this.attrs.onchange) this.attrs.onchange();
  }

  put(msg) {
    const i = this.messages.findIndex((x) => x.id === msg.id);
    if (i < 0) this.messages.push(msg);
    else this.messages[i] = msg;
  }

  post(attributes, file) {
    let body = { data: { attributes: { conversationId: this.attrs.conversationId, ...attributes } } };
    const options = {};
    if (file) {
      body = new FormData();
      body.append('data[attributes][conversationId]', this.attrs.conversationId);
      body.append('data[attributes][type]', attributes.type);
      body.append('media', file);
      options.serialize = (x) => x;
    }
    return app.request({ method: 'POST', url: api('/messages'), body, ...options }).then((res) => {
      this.put(res.data);
      const box = this.element && this.element.querySelector('.Dm-log');
      if (box) box.dataset.end = '1';
      this.tellPhoto();
    });
  }

  async send() {
    const text = this.text.trim();
    if (this.busy || (!text && !this.file)) return;
    this.busy = true;
    try {
      if (this.editing) {
        const res = await app.request({ method: 'PATCH', url: api('/messages/' + this.editing.id), body: { data: { attributes: { content: text } } } });
        this.put(res.data);
      } else {
        if (this.file) {
          await this.post({ type: 'image' }, this.file);
          this.clearFile();
        }
        if (text) await this.post({ type: 'text', content: text, ...(this.reply ? { replyToMessageId: this.reply.id } : {}) });
      }
      // Yazı yalnız gönderilince silinir; hata olursa kaybolmaz
      this.text = messengerState.drafts[this.attrs.conversationId] = '';
      this.editing = null;
      this.reply = null;
      this.changed();
    } catch (e) {}
    this.busy = false;
    m.redraw();
  }

  clearFile() {
    if (this.preview) URL.revokeObjectURL(this.preview);
    this.file = this.preview = null;
  }

  startRecording() {
    record((blob) => {
      this.stop = null;
      this.busy = true;
      m.redraw();
      this.post({ type: 'audio' }, blob).then(() => this.changed()).catch(() => {}).then(() => { this.busy = false; m.redraw(); });
    }).then((stop) => { if (this.gone) return stop(false); this.stop = stop; m.redraw(); }).catch((e) => app.alerts.show({ type: 'error' }, e.message));
  }

  star(msg) {
    app.request({ method: 'POST', url: api('/messages/' + msg.id + '/star') }).then((res) => { this.put(res.data); m.redraw(); });
  }

  remove(msg, question = 'Bu mesaj silinsin mi?') {
    if (!confirm(question)) return;
    app.request({ method: 'DELETE', url: api('/messages/' + msg.id) }).then(() => {
      this.messages = this.messages.filter((x) => x.id !== msg.id);
      this.changed();
      m.redraw();
    });
  }

  focus() {
    setTimeout(() => this.element && this.element.querySelector('.Dm-field input[type=text]').focus(), 0);
  }

  short(msg) {
    const a = msg.attributes;
    return { image: 'Fotoğraf', audio: 'Ses kaydı', post_share: 'Gönderi', meeting_invite: 'Görüntülü görüşme' }[a.type] || a.content;
  }

  body(msg, own) {
    const a = msg.attributes;
    if (a.isDeleted) return <span className="Dm-bubble is-deleted">Bu mesaj silindi</span>;
    if (a.type === 'image') return <a className="Dm-photo" href={a.content} target="_blank" rel="noopener noreferrer"><img src={a.content} alt="Fotoğraf" /></a>;
    if (a.type === 'audio') return <span className="Dm-bubble is-voice"><VoiceNote src={a.content} /></span>;
    if (a.type === 'post_share') {
      const note = sharedPost(a.content).note;
      return [postCard(a.content), note ? <span className="Dm-bubble">{linkify(note)}</span> : null];
    }
    if (a.type === 'meeting_invite') {
      const d = parseJson(a.content);
      return (
        <span className="Dm-meet">{icon('fas fa-video')}<span><b>Görüntülü görüşme</b><small>{own ? 'Siz başlattınız' : (d.hostName || 'Karşı taraf') + ' başlattı'}</small></span>
          <button type="button" onclick={() => messengerState.startMeeting(d.roomName, d.meetingTitle, !!d.audioOnly)}>Katıl</button>
        </span>
      );
    }
    return <span className="Dm-bubble">{linkify(a.content)}</span>;
  }

  row(msg, i, readAt) {
    const list = this.messages;
    const a = msg.attributes;
    const own = senderOf(msg) === me();
    const near = (x, y) => x && y && senderOf(x) === senderOf(y) && Math.abs(new Date(x.attributes.createdAt) - new Date(y.attributes.createdAt)) < 300000;
    const prev = near(list[i - 1], msg);
    const next = near(msg, list[i + 1]);
    const gap = !list[i - 1] || new Date(a.createdAt) - new Date(list[i - 1].attributes.createdAt) > 3600000;
    const group = this.attrs.conv && this.attrs.conv.attributes.isGroup;
    const replyId = msg.relationships.replyTo && msg.relationships.replyTo.data.id;
    const reply = replyId && list.find((x) => x.id === replyId);
    const cls = 'Dm-row' + (own ? ' is-own' : '') + (prev && !gap ? ' has-prev' : '') + (next ? ' has-next' : '');
    const seen = own && i === list.length - 1;
    return m.fragment({ key: msg.id }, [
      gap ? <div className="Dm-stamp">{stamp(a.createdAt)}</div> : null,
      <div className={cls}>
        {own ? null : <span className="Dm-side">{next ? null : avatar(a.senderAvatar, a.senderName, 'is-small')}</span>}
        <div className="Dm-stack" title={stamp(a.createdAt)}>
          {group && !own && !prev ? <small className="Dm-name">{a.senderName}</small> : null}
          {reply ? <span className="Dm-quote"><b>{senderOf(reply) === me() ? 'Siz' : reply.attributes.senderName}</b>{this.short(reply)}</span> : null}
          {this.body(msg, own)}
          {a.isStarred || a.isEdited ? <small className="Dm-mark">{a.isStarred ? icon('fas fa-star') : null}{a.isEdited ? 'Düzenlendi' : null}</small> : null}
        </div>
        {a.isDeleted ? null : (
          <span className="Dm-tools">
            {tool('fas fa-reply', 'Yanıtla', () => { this.reply = msg; this.editing = null; this.focus(); })}
            {tool(a.isStarred ? 'fas fa-star' : 'far fa-star', a.isStarred ? 'Yıldızı kaldır' : 'Yıldızla', () => this.star(msg))}
            {own && a.type === 'text' ? tool('fas fa-pen', 'Düzenle', () => { this.editing = msg; this.reply = null; this.text = a.content; this.focus(); }) : null}
            {own ? tool('far fa-trash-alt', a.type === 'meeting_invite' ? 'Görüşmeyi bitir' : 'Sil', () => this.remove(msg, a.type === 'meeting_invite' ? 'Görüşme daveti kaldırılsın mı?' : undefined)) : null}
          </span>
        )}
      </div>,
      seen ? <small className="Dm-seen">{readAt && new Date(a.createdAt) <= new Date(readAt) ? 'Görüldü' : 'Gönderildi ' + clock(a.createdAt)}</small> : null,
    ]);
  }

  view() {
    const conv = this.attrs.conv;
    const name = conv ? conv.attributes.title : '';
    const readAt = conv && conv.attributes.otherUserReadAt;
    const banner = this.editing
      ? { icon: 'fas fa-pen', title: 'Mesajı düzenliyorsunuz', text: '', onclose: () => { this.editing = null; this.text = ''; } }
      : this.reply ? { icon: 'fas fa-reply', title: senderOf(this.reply) === me() ? 'Kendi mesajınız' : this.reply.attributes.senderName, text: this.short(this.reply), onclose: () => { this.reply = null; } } : null;
    return (
      <div className="Dm-thread">
        <div className="Dm-log" role="log" oncreate={keepAtEnd} onupdate={followEnd}>
          {this.loading ? <LoadingIndicator /> : this.failed ? <p className="Dm-empty">Mesajlar açılamadı. Bağlantınızı denetleyip yeniden açın.</p> : this.messages.length ? this.messages.map((msg, i) => this.row(msg, i, readAt)) : (
            <p className="Dm-empty">{name ? `${name} ile ilk mesajı siz yazın.` : 'İlk mesajı siz yazın.'}</p>
          )}
        </div>
        <Composer
          value={this.text}
          placeholder="Mesaj yazın"
          oninput={(v) => { this.text = v; if (!this.editing) messengerState.drafts[this.attrs.conversationId] = v; }}
          onsend={() => this.send()}
          onfile={(f) => { if (!/^image\//.test(f.type)) return; this.clearFile(); this.editing = null; this.file = f; this.preview = URL.createObjectURL(f); }}
          preview={this.preview}
          onclear={() => this.clearFile()}
          recording={!!this.stop}
          onrecord={() => this.startRecording()}
          onstop={() => { const stop = this.stop; this.stop = null; stop(); }}
          busy={this.busy}
          banner={banner}
        />
      </div>
    );
  }
}
