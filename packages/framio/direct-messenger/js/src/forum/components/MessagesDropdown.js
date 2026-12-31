import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Icon from 'flarum/common/components/Icon';
import messengerState from '../states/messengerState';
import { isModern, onMessagesPage } from '../modern/util';

export default class MessagesDropdown extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.isOpen = false;
    this._onDocClick = (e) => {
      if (this.isOpen && this.element && !this.element.contains(e.target)) {
        this.isOpen = false;
        m.redraw();
      }
    };
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    document.addEventListener('click', this._onDocClick);
  }

  onremove(vnode) {
    super.onremove(vnode);
    document.removeEventListener('click', this._onDocClick);
  }

  view() {
    const unread = messengerState.totalUnread;
    const widget = app.voiceRoomsWidget;
    const isConnected = Boolean(widget && widget.activeRoomId);
    const activeRoom = widget && widget.activeRoomData;
    const roomName = activeRoom && activeRoom.attributes ? activeRoom.attributes.name : '';
    const modern = isModern();
    const talking = widget ? widget.rooms.reduce((n, r) => n + ((r.attributes && r.attributes.users) || []).length, 0) : 0;

    return (
      <div className={`DirectMessenger-dropdown DirectMessenger-hub ${this.isOpen ? 'open' : ''}`} style="display: inline-block; position: relative;">
        <button
          type="button"
          className={`Button Button--flat Button--icon hasIcon ${isConnected ? 'is-voice-connected' : ''}`}
          title="Sohbetler ve Topluluk Odaları"
          onclick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            this.isOpen = !this.isOpen;
            m.redraw();
          }}
        >
          <Icon name={isConnected ? 'fas fa-volume-up' : 'fas fa-paper-plane'} className="Button-icon" />
          <span className="Button-label">
            <span className="Button-labelText">İletişim</span>
          </span>
          {unread > 0 && (
            <span className="DirectMessenger-headerBadge">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
          {isConnected && (
            <span className="VoiceRooms-headerConnectedDot" title={`Ses Bağlı: ${roomName}`}></span>
          )}
        </button>

        {this.isOpen && (
          <div className="Dropdown-menu DirectMessenger-hubMenu" onclick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="DirectMessenger-hubItem"
              onclick={() => {
                this.isOpen = false;
                if (modern && onMessagesPage()) m.route.set(app.route('messages'));
                else messengerState.toggleDock();
                m.redraw();
              }}
            >
              <span className="DirectMessenger-hubIcon">
                <Icon name="fas fa-paper-plane" />
              </span>
              <span className="DirectMessenger-hubText">
                <span className="DirectMessenger-hubTitle">{modern ? 'Mesajlar' : 'Sohbetler'}</span>
                <span className="DirectMessenger-hubDesc">Özel mesajlar ve gruplar</span>
              </span>
              {unread > 0 && (
                <span className="DirectMessenger-hubBadge">{unread > 99 ? '99+' : unread}</span>
              )}
            </button>

            <button
              type="button"
              className={`DirectMessenger-hubItem ${isConnected ? 'is-active' : ''}`}
              onclick={() => {
                this.isOpen = false;
                if (modern) {
                  m.route.set(app.route('messages', { topluluk: 1 }));
                } else if (app.voiceRoomsWidget) {
                  app.voiceRoomsWidget.togglePanel();
                }
                m.redraw();
              }}
            >
              <span className="DirectMessenger-hubIcon">
                <Icon name={isConnected ? 'fas fa-volume-up' : 'fas fa-headset'} />
              </span>
              <span className="DirectMessenger-hubText">
                <span className="DirectMessenger-hubTitle">{modern ? 'Topluluk' : 'Topluluk Odaları'}</span>
                <span className="DirectMessenger-hubDesc">
                  {isConnected ? `Bağlı: ${roomName || 'Ses Kanalı'}` : modern ? (talking ? `${talking} kişi sesli odalarda` : 'Kanallar ve sesli odalar') : 'Sesli topluluk kanalları'}
                </span>
              </span>
              {isConnected && <span className="DirectMessenger-hubDot"></span>}
            </button>
          </div>
        )}
      </div>
    );
  }
}
