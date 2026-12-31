import app from 'flarum/forum/app';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import messengerState from '../states/messengerState';
import Thread from './Thread';
import SendModal from './SendModal';
import { conversationRow } from './MessagesView';
import { convAvatar, icon, tool, presence, onMessagesPage } from './util';

/** Sağ alttaki mesaj penceresi: önce liste, birine basınca aynı pencerede yazışma. d: MessengerDock */
export default function dockView(d) {
  const s = messengerState;
  // Geniş ekrandan çıkılınca dönülecek sayfa
  if (!onMessagesPage()) {
    s.returnTo = m.route.get();
    s.leaving = false;
  }
  if (onMessagesPage() || (!s.isDockOpen && !s.activeConversationId)) return null;
  const full = () => { s.isDockOpen = false; m.route.set(app.route('messages')); };
  const id = s.activeConversationId && String(s.activeConversationId);

  if (id) {
    const conv = s.conversations.find((c) => String(c.id) === id);
    if (conv) conv.attributes.unreadCount = 0;
    return (
      <div className="Dm-dock" role="dialog" aria-label="Mesajlar">
        <header className="Dm-dockHead">
          {d.photo ? <i style={{ backgroundImage: `url("${String(d.photo).replace(/["\\\n]/g, '')}")` }}></i> : null}
          {tool('fas fa-arrow-left', 'Sohbetlere dön', () => s.backToList())}
          {conv ? convAvatar(conv) : null}
          <div><b>{conv ? conv.attributes.title : 'Sohbet'}</b><small>{presence(conv)}</small></div>
          <span>{tool('fas fa-video', 'Görüntülü görüşme başlat', () => d.startCall())}{tool('fas fa-expand-alt', 'Tam sayfada aç', full)}{tool('fas fa-times', 'Kapat', () => s.closeConversation())}</span>
        </header>
        {[<Thread key={id} conversationId={id} conv={conv} onphoto={(url) => { d.photo = url; }} onfresh={() => d.playNotificationSound()} />]}
      </div>
    );
  }

  const q = s.searchQuery.trim().toLocaleLowerCase('tr-TR');
  const list = s.conversations.filter((c) => !q || c.attributes.title.toLocaleLowerCase('tr-TR').includes(q));
  return (
    <div className="Dm-dock is-list" role="dialog" aria-label="Mesajlar">
      <header className="Dm-dockHead">
        <div><b>Mesajlar</b></div>
        <span>{tool('far fa-edit', 'Yeni mesaj', () => app.modal.show(SendModal, { onConversationCreated: (x) => s.openConversation(x) }))}{tool('fas fa-expand-alt', 'Tam sayfada aç', full)}{tool('fas fa-times', 'Kapat', () => s.closeDock())}</span>
      </header>
      <label className="Dm-search">{icon('fas fa-search')}<input type="text" value={s.searchQuery} placeholder="Kişi ya da grup ara" oninput={(e) => { s.searchQuery = e.target.value; }} /></label>
      <div className="Dm-rows">{s.loadingConversations && !s.conversations.length ? <LoadingIndicator /> : list.length ? list.map((c) => conversationRow(c, false, () => s.openConversation(c.id))) : <p className="Dm-empty">{q ? 'Bu adda bir sohbet yok.' : 'Henüz sohbetiniz yok.'}</p>}</div>
    </div>
  );
}
