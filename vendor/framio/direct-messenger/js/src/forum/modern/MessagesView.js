import app from 'flarum/forum/app';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import messengerState from '../states/messengerState';
import Thread from './Thread';
import SendModal from './SendModal';
import communityView, { leaveCommunity } from './CommunityView';
import { api, convAvatar, icon, tool, presence, snippet, ago } from './util';

/**
 * Mesajlar sayfasının yeni tasarımı. p: MessagesPage (aramalar ve süzgeç orada)
 */
const urlOf = (p) => api('/conversations') + ({ archived: '?filter[is_archived]=true', starred: '?filter[is_starred]=true' }[p.activeTab] || '?filter[is_archived]=false');

/** Listeyi sessizce tazeler: görüldü bilgisi, çevrimiçi durumu ve yeni sohbetler */
export function refresh(p) {
  const tab = p.activeTab;
  return app.request({ method: 'GET', url: urlOf(p), errorHandler: () => {} }).then((res) => {
    if (tab !== p.activeTab) return;
    // Açık sohbet süzgeç yüzünden listeden düşse de başlığı ve görüldü bilgisi durur
    const open = p.conversations.find((c) => c.id === p.activeConversationId);
    p.openConversation = res.data.find((c) => c.id === p.activeConversationId) || open || p.openConversation;
    p.conversations = res.data;
    m.redraw();
  }).catch(() => {});
}

export function openChat(p, id) {
  p.area = 'dm';
  p.showingStarred = false;
  p.menuOpen = false;
  p.activeConversationId = String(id);
  const conv = p.conversations.find((c) => c.id === p.activeConversationId);
  if (conv) conv.attributes.unreadCount = 0;
  p.openConversation = conv || messengerState.conversations.find((c) => String(c.id) === String(id)) || null;
  if (!conv) refresh(p);
}

const setTab = (p, tab) => {
  p.activeTab = tab;
  p.loadConversations();
};

const newMessage = (p) => app.modal.show(SendModal, { onConversationCreated: (id) => { p.activeTab = 'all'; refresh(p).then(() => { openChat(p, id); m.redraw(); }); } });

const setState = (p, conv, change) => {
  p.menuOpen = false;
  app.request({ method: 'PATCH', url: api('/conversations/' + conv.id + '/state'), body: { data: { attributes: change } } }).then(() => {
    if ('isStarred' in change) conv.attributes.isStarred = change.isStarred;
    if ('isArchived' in change) conv.attributes.isArchived = change.isArchived;
    if (change.isDeleted || change.isArchived) p.activeConversationId = p.openConversation = null;
    messengerState.fetchConversations(false);
    refresh(p);
  });
};

/** Geniş ekrandan çıkar. small: açık sohbet, geldiğin sayfada küçük pencerede sürer */
function leave(p, small) {
  const s = messengerState;
  s.leaving = true;
  s.activeConversationId = small ? p.activeConversationId : null;
  s.isDockOpen = !!small && !p.activeConversationId;
  m.route.set(s.returnTo || '/');
}

/** Telefonda liste ile yazışma ayrı ekranlardır; bu düğme listeye döner (bilgisayarda gizli) */
export const back = (p) => tool('fas fa-arrow-left', 'Listeye dön', () => {
  if (p.area === 'community') p.inChannel = false;
  else { p.activeConversationId = p.openConversation = null; p.showingStarred = false; }
}, 'Dm-back');

/** Pencerenin sağ üstü: küçült ve kapat. Topluluk'un küçük penceresi yok, orada yalnız kapat */
export const windowTools = (p) => (
  <span className="Dm-window-tools">
    {p.area === 'dm' ? tool('fas fa-compress-alt', 'Küçük pencereye al', () => leave(p, true)) : null}
    {tool('fas fa-times', 'Kapat', () => leave(p, false))}
  </span>
);

function rail(p) {
  const w = app.voiceRoomsWidget;
  const unread = messengerState.conversations.filter((c) => c.attributes.unreadCount > 0);
  const go = (area) => () => {
    if (p.area === area) return;
    p.area = area;
    if (area === 'dm') leaveCommunity();
  };
  return (
    <nav className="Dm-rail" aria-label="İletişim">
      <button type="button" className={p.area === 'dm' ? 'is-on' : ''} title="Mesajlar" aria-label="Mesajlar" onclick={go('dm')}>{icon('fas fa-paper-plane')}{p.area !== 'dm' && unread.length ? <i className="Dm-count">{unread.length}</i> : null}</button>
      <button type="button" className={p.area === 'community' ? 'is-on' : ''} title="Topluluk" aria-label="Topluluk" onclick={go('community')}>{icon('fas fa-users')}{p.area !== 'community' && w && w.activeRoomId ? <i className="Dm-live"></i> : null}</button>
      {p.area === 'community' && unread.length ? [
        <hr />,
        unread.slice(0, 5).map((c) => (
          <button type="button" className="is-face" title={c.attributes.title} aria-label={c.attributes.title} onclick={() => { leaveCommunity(); openChat(p, c.id); }}>{convAvatar(c)}<i className="Dm-count">{Math.min(99, c.attributes.unreadCount)}</i></button>
        )),
      ] : null}
      <button type="button" className="is-last" title="Yeni mesaj" aria-label="Yeni mesaj" onclick={() => newMessage(p)}>{icon('fas fa-plus')}</button>
    </nav>
  );
}

export function conversationRow(c, on, onclick) {
  const a = c.attributes;
  const unread = !on && a.unreadCount > 0;
  return (
    <button type="button" key={c.id} className={'Dm-conv' + (on ? ' is-on' : '') + (unread ? ' is-new' : '')} onclick={onclick}>
      {convAvatar(c)}
      <span className="Dm-convText"><b>{a.title}</b><span>{snippet(c)}</span></span>
      <span className="Dm-convEnd"><small>{ago(a.lastMessageCreatedAt || a.updatedAt || a.createdAt)}</small>{unread ? <i className="Dm-count">{Math.min(99, a.unreadCount)}</i> : a.isStarred ? icon('fas fa-star') : null}</span>
    </button>
  );
}

function list(p) {
  const q = p.searchQuery.trim().toLocaleLowerCase('tr-TR');
  const found = p.conversations.filter((c) => !q || c.attributes.title.toLocaleLowerCase('tr-TR').includes(q));
  const title = { archived: 'Arşiv', starred: 'Yıldızlı' }[p.activeTab] || 'Mesajlar';
  return (
    <aside className="Dm-list">
      <header>{p.activeTab === 'all' ? null : tool('fas fa-arrow-left', 'Bütün mesajlar', () => setTab(p, 'all'))}<h2>{title}</h2>{tool('far fa-edit', 'Yeni mesaj', () => newMessage(p))}</header>
      <label className="Dm-search">{icon('fas fa-search')}<input type="text" value={p.searchQuery} placeholder="Kişi ya da grup ara" oninput={(e) => { p.searchQuery = e.target.value; }} /></label>
      <div className="Dm-rows">
        {p.activeTab === 'starred' ? <button type="button" className={'Dm-conv is-stars' + (p.showingStarred ? ' is-on' : '')} onclick={() => { p.menuOpen = false; p.loadStarredMessages(); }}><span className="Dm-av is-group"><span>{icon('fas fa-star')}</span></span><span className="Dm-convText"><b>Yıldızlı mesajlarınız</b><span>Bütün sohbetlerden</span></span></button> : null}
        {p.loadingConversations ? <LoadingIndicator /> : found.length ? found.map((c) => conversationRow(c, c.id === p.activeConversationId, () => openChat(p, c.id))) : (
          <p className="Dm-empty">{q ? 'Bu adda bir sohbet yok.' : { archived: 'Arşivde sohbet yok.', starred: 'Yıldızladığınız sohbet yok.' }[p.activeTab] || 'Henüz sohbetiniz yok.'}</p>
        )}
      </div>
      <footer>{[['starred', 'Yıldızlı'], ['archived', 'Arşiv']].map(([key, label]) => <button type="button" className={p.activeTab === key ? 'is-on' : ''} onclick={() => setTab(p, p.activeTab === key ? 'all' : key)}>{label}</button>)}</footer>
    </aside>
  );
}

function stars(p) {
  const names = { image: 'Fotoğraf', audio: 'Ses kaydı', post_share: 'Bir gönderi', meeting_invite: 'Görüntülü görüşme' };
  return (
    <section className="Dm-chat">
      <header className="Dm-head">{back(p)}<span className="Dm-av is-group"><span>{icon('fas fa-star')}</span></span><div><b>Yıldızlı mesajlarınız</b><small>Birine basınca sohbeti açılır</small></div></header>
      <div className="Dm-log is-list">
        {p.loadingMessages ? <LoadingIndicator /> : p.messages.length ? p.messages.map((x) => (
          <button type="button" className="Dm-starred" onclick={() => openChat(p, x.relationships.conversation.data.id)}><b>{x.attributes.senderName}<small>{ago(x.attributes.createdAt)}</small></b><span>{names[x.attributes.type] || x.attributes.content}</span></button>
        )) : <p className="Dm-empty">Bir mesajın üstüne gelip yıldıza basınca burada toplanır.</p>}
      </div>
    </section>
  );
}

function chat(p) {
  if (p.showingStarred) return stars(p);
  if (!p.activeConversationId) {
    return (
      <section className="Dm-chat is-blank">
        <div>{icon('far fa-paper-plane')}<h2>Mesajlarınız</h2><p>Üyelerle fotoğraf, gönderi ve ses paylaşın.</p><button type="button" className="Dm-main" onclick={() => newMessage(p)}>Yeni mesaj</button></div>
      </section>
    );
  }
  const conv = p.conversations.find((c) => c.id === p.activeConversationId) || p.openConversation;
  const a = conv && conv.attributes;
  const item = (name, label, onclick) => <button type="button" onclick={onclick}>{icon(name)}{label}</button>;
  return (
    <section className="Dm-chat">
      <header className="Dm-head">
        {back(p)}
        {conv ? convAvatar(conv) : null}
        <div>{a && a.otherUsername ? <a href={app.route('user', { username: a.otherUsername })} onclick={(e) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); m.route.set(app.route('user', { username: a.otherUsername })); }}><b>{a.title}</b></a> : <b>{a ? a.title : ''}</b>}<small>{presence(conv)}</small></div>
        {a ? (
          <span>
            {a.isGroup ? null : tool('fas fa-phone-alt', 'Sesli ara', () => p.startCall(false))}
            {a.isGroup ? null : tool('fas fa-video', 'Görüntülü ara', () => p.startCall(true))}
            {tool('fas fa-ellipsis-h', 'Seçenekler', () => { p.menuOpen = !p.menuOpen; })}
            {p.menuOpen ? (
              <div className="Dm-menu">
                {item(a.isStarred ? 'fas fa-star' : 'far fa-star', a.isStarred ? 'Yıldızı kaldır' : 'Sohbeti yıldızla', () => setState(p, conv, { isStarred: !a.isStarred }))}
                {item('fas fa-archive', a.isArchived ? 'Arşivden çıkar' : 'Arşivle', () => setState(p, conv, { isArchived: !a.isArchived }))}
                {item('far fa-trash-alt', 'Sohbeti sil', () => confirm('Bu sohbet listenizden silinsin mi? Yeni mesaj gelirse yeniden görünür.') && setState(p, conv, { isDeleted: true }))}
              </div>
            ) : null}
          </span>
        ) : null}
      </header>
      {[<Thread key={p.activeConversationId} conversationId={p.activeConversationId} conv={conv} onchange={() => refresh(p)} onphoto={(url) => { p.photo = url || (a && a.avatarUrl) || null; }} />]}
    </section>
  );
}

function calls(p) {
  if (p.incomingCall) {
    const id = String(p.incomingCall.peer || '').replace('spotters-user-', '');
    const from = [...p.conversations, ...messengerState.conversations].find((c) => String(c.attributes.otherUserId) === id);
    return (
      <div className="Dm-call" role="alert">
        {from ? convAvatar(from) : null}<div><b>{from ? from.attributes.title : 'Bir üye'}</b><small>Sizi arıyor</small></div>
        <button type="button" className="is-yes" onclick={() => p.answerCall()}>Aç</button><button type="button" onclick={() => p.rejectCall()}>Reddet</button>
      </div>
    );
  }
  if (!p.activeCall) return null;
  const video = p.remoteStream && p.isVideoCall;
  const track = p.localStream && p.localStream.getAudioTracks()[0];
  const id = String(p.activeCall.peer || '').replace('spotters-user-', '');
  const who = [...p.conversations, ...messengerState.conversations].find((c) => String(c.attributes.otherUserId) === id);
  return (
    <div className="Dm-callStage">
      {video ? <video id="DirectMessenger-remoteVideo" autoplay playsinline></video> : <div>{who ? convAvatar(who, 'is-big') : null}<b>{who ? who.attributes.title : 'Görüşme'}</b><small>{p.remoteStream ? 'Görüşme sürüyor' : 'Aranıyor'}</small>{p.remoteStream ? <audio id="DirectMessenger-remoteVideo" autoplay></audio> : null}</div>}
      {p.localStream && p.isVideoCall ? <video id="DirectMessenger-localVideo" className="is-me" autoplay playsinline muted></video> : null}
      <footer>
        {tool(track && !track.enabled ? 'fas fa-microphone-slash' : 'fas fa-microphone', track && !track.enabled ? 'Mikrofonu aç' : 'Mikrofonu kapat', () => { if (track) track.enabled = !track.enabled; }, track && !track.enabled ? 'is-off' : '')}
        {tool('fas fa-phone-slash', 'Görüşmeyi bitir', () => p.endCall(), 'is-end')}
      </footer>
    </div>
  );
}

export default function messagesView(p) {
  // Açılır pencereden "tam sayfada aç" ya da profildeki "Mesaj Gönder"
  if (messengerState.activeConversationId && !messengerState.leaving) {
    const id = messengerState.activeConversationId;
    messengerState.activeConversationId = null;
    openChat(p, id);
  }
  if (!messengerState.leaving) messengerState.isDockOpen = false;
  const community = p.area === 'community';
  const photo = community ? p.communityPhoto : p.photo;
  return (
    <div className={'Dm-page' + (community ? ' is-community' : '') + ((community ? p.inChannel : p.activeConversationId || p.showingStarred) ? ' has-chat' : '')} onclick={(e) => { if (community && e.target.closest('.Dm-channel:not(.is-voice)')) p.inChannel = true; if (p.menuOpen && !e.target.closest('.Dm-menu')) p.menuOpen = false; }}>
      <div className="Dm-ambient">{photo ? <i key={photo} style={{ backgroundImage: `url("${String(photo).replace(/["\\\n]/g, '')}")` }}></i> : null}</div>
      <div className="Dm-window">
        {rail(p)}
        {windowTools(p)}
        {[community ? <div key="community" className="Dm-area">{communityView(p)}</div> : <div key="dm" className="Dm-area">{list(p)}{chat(p)}</div>]}
      </div>
      {calls(p)}
    </div>
  );
}
