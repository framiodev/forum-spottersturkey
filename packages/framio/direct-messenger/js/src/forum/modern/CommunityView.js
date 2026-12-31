import app from 'flarum/forum/app';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import messengerState from '../states/messengerState';
import Composer from './Composer';
import VoiceNote from './VoiceNote';
import { api, avatar, me, icon, tool, clock, stamp, linkify, postCard, sharedPost, keepAtEnd, followEnd } from './util';

/**
 * Topluluk: yazışma kanalları ve sesli odalar (veriler VoiceRoomsWidget'ta), sağda üyeler.
 */
const members = { online: null, offline: [], at: 0, busy: false };

function loadMembers() {
  if (members.busy || Date.now() - members.at < 30000) return;
  members.busy = true;
  app.request({ method: 'GET', url: api('/community-members'), errorHandler: () => {} })
    .then((res) => { members.online = res.online; members.offline = res.offline; })
    .catch(() => { members.online = members.online || []; })
    .then(() => { members.busy = false; members.at = Date.now(); m.redraw(); });
}

export const leaveCommunity = () => app.voiceRoomsWidget && app.voiceRoomsWidget.closeTextChannel();

const roomUsers = (room) => (room.attributes && room.attributes.users) || [];

/** Aynı kategorinin eski, boş kopyası listede ikinci kez görünmez; kanal odaları yalnız doluyken yazar */
function voiceRooms(w) {
  const tagged = w.rooms.filter((r) => r.attributes.tagId).map((r) => r.attributes.name);
  return w.rooms.filter((r) => {
    if (roomUsers(r).length || String(r.id) === String(w.activeRoomId)) return true;
    if (r.attributes.channelId) return false;
    return r.attributes.tagId || !tagged.some((name) => name.startsWith(r.attributes.name));
  });
}

/** "Güncel Otobüs Fotoğrafları ve Haberler" → "Güncel Otobüs" (kategori şeridindeki kısa adlar gibi) */
const shortName = (name) => name.split(' - ').pop().replace(/\s+Fotoğrafları/i, '').replace(/\s+ve Haberler$/i, '').trim();

function voicePerson(w, u, inRoom) {
  const mine = String(u.id) === me();
  const muted = mine ? w.isMuted : u.muted;
  return (
    <button type="button" key={u.id} className={'Dm-speaker' + (inRoom && !muted && w.speaking.has(String(u.id)) ? ' is-talking' : '')} disabled={mine} title={mine ? 'Siz' : u.displayName + ' ile mesajlaş'} onclick={() => messengerState.openWithUser({ id: u.id })}>
      {avatar(u.avatarUrl, u.displayName, 'is-small')}<span>{u.displayName}</span>{muted ? icon('fas fa-microphone-slash') : null}
    </button>
  );
}

function channels(w) {
  const active = w.rooms.find((r) => String(r.id) === String(w.activeRoomId)) || w.activeRoomData;
  const user = app.session.user;
  return (
    <aside className="Dm-list is-channels">
      <header><div><h2>{app.forum.attribute('title')}</h2><small>{members.online ? members.online.length + ' üye çevrimiçi' : ' '}</small></div>{tool(w.starredMode === 'all' ? 'fas fa-star' : 'far fa-star', 'Yıldızlı mesajlar', () => (w.starredMode === 'all' ? w.closeStarredView() : w.loadStarredTextMessages(false)))}</header>
      <div className="Dm-rows">
        <h3>Yazışma kanalları</h3>
        <div>
          {w.textChannels.map((ch) => (
            <button type="button" key={ch.id} className={'Dm-channel' + (!w.starredMode && w.selectedTextChannel && w.selectedTextChannel.id === ch.id ? ' is-on' : '')} title={ch.description} onclick={() => { w.closeStarredView(); if (!w.selectedTextChannel || w.selectedTextChannel.id !== ch.id) w.selectTextChannel(ch); }}>{icon(ch.icon)}<span>{ch.name}</span></button>
          ))}
        </div>
        <h3>Sesli odalar</h3>
        <div>
          {voiceRooms(w).map((room) => {
            const on = String(room.id) === String(w.activeRoomId);
            return (
              <div key={room.id}>
                <button type="button" className={'Dm-channel is-voice' + (on ? ' is-joined' : '')} title={room.attributes.name + (on ? ': bu odadasınız' : ': odaya katıl')} onclick={() => !on && w.joinRoom(room)}>{icon('fas fa-volume-up')}<span>{shortName(room.attributes.name)}</span>{on ? null : <em>Katıl</em>}</button>
                {roomUsers(room).length ? <div>{roomUsers(room).map((u) => voicePerson(w, u, on))}</div> : null}
              </div>
            );
          })}
        </div>
      </div>
      <footer className="Dm-self">
        {w.activeRoomId && active ? <div className="is-voice"><span><b>Sesli odadasınız</b><small>{shortName(active.attributes.name)}</small></span>{tool('fas fa-phone-slash', 'Odadan ayrıl', () => w.leaveRoom())}</div> : null}
        <div>{avatar(user.avatarUrl(), user.displayName(), 'is-on')}<span><b>{user.displayName()}</b><small>{w.activeRoomId && w.isMuted ? 'Mikrofon kapalı' : 'Çevrimiçi'}</small></span>{w.activeRoomId ? tool(w.isMuted ? 'fas fa-microphone-slash' : 'fas fa-microphone', w.isMuted ? 'Mikrofonu aç' : 'Mikrofonu kapat', () => w.toggleMute(), w.isMuted ? 'is-off' : '') : null}</div>
      </footer>
    </aside>
  );
}

function content(msg) {
  if (msg.is_deleted) return <p className="Dm-gone">Bu mesaj silindi</p>;
  if (msg.msg_type === 'image') return <a className="Dm-photo" href={msg.message} target="_blank" rel="noopener noreferrer"><img src={msg.message} alt="Fotoğraf" /></a>;
  if (msg.msg_type === 'video') return <video className="Dm-video" controls src={msg.message}></video>;
  if (msg.msg_type === 'audio') return <VoiceNote src={msg.message} />;
  if (msg.msg_type === 'post_share') {
    const note = sharedPost(msg.message).note;
    return [note ? <p>{linkify(note)}</p> : null, postCard(msg.message)];
  }
  return <p>{linkify(msg.message)}{msg.is_edited ? <small> düzenlendi</small> : null}</p>;
}

function entry(w, list, msg, i) {
  const prev = list[i - 1];
  const joined = prev && prev.user_id === msg.user_id && new Date(msg.created_at) - new Date(prev.created_at) < 300000 && !w.starredMode;
  const day = (x) => stamp(x.created_at).replace(/ \S+$/, '');
  const mine = String(msg.user_id) === me();
  const user = msg.user || {};
  const talk = () => messengerState.openWithUser({ id: msg.user_id });
  return m.fragment({ key: msg.id }, [
    !w.starredMode && (!prev || day(prev) !== day(msg)) ? <div className="Dm-stamp">{day(msg)}</div> : null,
    <article className={'Dm-post2' + (joined ? ' is-joined' : '')}>
      {joined ? <time>{clock(msg.created_at)}</time> : <button type="button" disabled={mine} title={mine ? null : 'Mesaj gönder'} aria-label={user.display_name} onclick={talk}>{avatar(user.avatar_url, user.display_name)}</button>}
      <div>
        {joined ? null : <h4>{user.display_name}{user.role ? <em style={user.role.color ? { '--role': user.role.color } : null}>{user.role.name}</em> : null}<small>{w.starredMode ? stamp(msg.created_at) + (msg.channel_name ? ', ' + msg.channel_name : '') : clock(msg.created_at)}</small></h4>}
        {content(msg)}
      </div>
      {msg.is_deleted ? null : (
        <span className="Dm-tools">
          {tool(msg.is_starred ? 'fas fa-star' : 'far fa-star', msg.is_starred ? 'Yıldızı kaldır' : 'Yıldızla', () => w.starTextMessage(msg))}
          {mine && msg.msg_type === 'text' && !w.starredMode ? tool('fas fa-pen', 'Düzenle', () => w.startEditTextMessage(msg)) : null}
          {mine && !w.starredMode ? tool('far fa-trash-alt', 'Sil', () => w.deleteTextMessage(msg)) : null}
        </span>
      )}
    </article>,
  ]);
}

function talk(p, w) {
  const ch = w.selectedTextChannel;
  const stars = !!w.starredMode;
  const list = stars ? w.starredTextMessages : w.textMessages;
  const loading = stars ? w.loadingStarredText : w.loadingTextMessages;
  const room = ch && w.getChannelVoiceRoom(ch);
  const inRoom = room && String(room.id) === String(w.activeRoomId);
  if (!ch && !stars) return <section className="Dm-chat is-blank"><div>{w.textChannels.length ? <LoadingIndicator /> : <p>Henüz yazışma kanalı yok.</p>}</div></section>;
  return (
    <section className="Dm-chat">
      <header className="Dm-head">
        {tool('fas fa-arrow-left', 'Kanallara dön', () => { p.inChannel = false; }, 'Dm-back')}
        <span className="Dm-hash">{icon(w.starredMode === 'all' ? 'fas fa-star' : ch.icon)}</span>
        <div><b>{w.starredMode === 'all' ? 'Yıldızlı mesajlarınız' : ch.name}</b><small>{w.starredMode === 'all' ? 'Bütün kanallardan' : stars ? 'Yıldızladığınız mesajlar' : ch.description}</small></div>
        <span>
          {room && !stars ? tool(inRoom ? 'fas fa-phone-slash' : 'fas fa-volume-up', inRoom ? 'Sesli sohbetten ayrıl' : 'Bu kanalda sesli konuş', () => (inRoom ? w.leaveRoom() : w.joinRoom(room)), inRoom ? 'is-on' : '') : null}
          {w.starredMode === 'all' ? tool('fas fa-times', 'Kapat', () => w.closeStarredView()) : tool(stars ? 'fas fa-star' : 'far fa-star', 'Bu kanaldaki yıldızlı mesajlar', () => (stars ? w.closeStarredView() : w.loadStarredTextMessages(true)), stars ? 'is-on' : '')}
          {tool('fas fa-user-friends', p.hideMembers ? 'Üyeleri göster' : 'Üyeleri gizle', () => { p.hideMembers = !p.hideMembers; }, p.hideMembers ? 'is-off' : '')}
        </span>
      </header>
      {[
        <div key={stars ? 'stars' + w.starredMode : ch.id} className="Dm-thread">
          <div className="Dm-log is-community" id={stars ? null : 'VoiceRooms-messagesScroller'} role="log" oncreate={stars ? undefined : keepAtEnd} onupdate={stars ? undefined : followEnd}>
            {loading ? <LoadingIndicator /> : list.length ? list.map((msg, i) => entry(w, list, msg, i)) : <p className="Dm-empty">{stars ? 'Yıldızladığınız mesaj yok.' : `${ch.name} kanalında ilk mesajı siz yazın.`}</p>}
          </div>
          {stars ? null : (
            <Composer
              value={w.textMessageInput}
              inputId="VoiceRooms-chatTextInput"
              placeholder={ch.name + ' kanalına yazın'}
              accept="image/*,video/*"
              oninput={(v) => { w.textMessageInput = v; }}
              onsend={() => w.sendTextMessage()}
              onfile={(f) => w.uploadChannelMedia(f, /^video\//.test(f.type) ? 'video' : 'image')}
              recording={w.isRecordingAudio}
              onrecord={() => w.startAudioRecording()}
              onstop={() => w.stopAudioRecording()}
              busy={w.sendingTextMessage || w.isUploadingMedia}
              banner={w.editingTextMessageId ? { icon: 'fas fa-pen', title: 'Mesajı düzenliyorsunuz', text: '', onclose: () => w.cancelEditTextMessage() } : null}
            />
          )}
        </div>,
      ]}
    </section>
  );
}

function people(w) {
  const talking = new Set(w.rooms.flatMap((r) => roomUsers(r).map((u) => String(u.id))));
  const row = (u, on) => (
    <button type="button" key={u.id} disabled={u.id === me()} className={on ? '' : 'is-off'} title={u.id === me() ? 'Siz' : u.displayName + ' ile mesajlaş'} onclick={() => messengerState.openWithUser({ id: u.id })}>
      {avatar(u.avatarUrl, u.displayName, on ? 'is-on' : '')}<span>{u.displayName}{talking.has(u.id) ? <small>Sesli odada</small> : u.role ? <small>{u.role.name}</small> : null}</span>
    </button>
  );
  return (
    <aside className="Dm-people" aria-label="Üyeler">
      {members.online ? [
        <h3>Çevrimiçi, {members.online.length}</h3>, <div>{members.online.map((u) => row(u, true))}</div>,
        members.offline.length ? <h3>Çevrimdışı</h3> : null, <div>{members.offline.map((u) => row(u, false))}</div>,
      ] : <LoadingIndicator />}
    </aside>
  );
}

export default function communityView(p) {
  const w = app.voiceRoomsWidget;
  if (!w) return <section className="Dm-chat is-blank"><LoadingIndicator /></section>;
  loadMembers();
  if (!w.selectedTextChannel && w.textChannels.length) {
    const first = w.textChannels[0];
    setTimeout(() => !w.selectedTextChannel && p.area === 'community' && w.selectTextChannel(first), 0);
  }
  const last = [...w.textMessages].reverse().map((x) => (x.is_deleted ? null : x.msg_type === 'image' ? x.message : x.msg_type === 'post_share' ? sharedPost(x.message).photo : null)).find(Boolean);
  if (last) p.communityPhoto = last;
  return [channels(w), talk(p, w), p.hideMembers ? null : people(w)];
}
