import app from 'flarum/forum/app';
import Modal from 'flarum/common/components/Modal';
import Link from 'flarum/common/components/Link';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { reactionImage, reactionName } from './ReactButton';

/**
 * Üye listesi penceresi: mesajı görenler ve ifade bırakanlar aynı düzende.
 * attrs: heading, note; people: [{ name, href, avatar, text, side }] ya da post (ifade bırakanlar sunucudan gelir)
 */
export default class PeopleModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    const { people, post, note } = this.attrs;
    this.people = people || null;
    this.note = note;
    if (this.people) return;
    app
      .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/post-reactions/' + post.id() })
      .then((res) => {
        this.people = res.people.map((p) => ({
          name: p.name,
          href: app.route('user', { username: p.slug }),
          avatar: p.avatar,
          text: reactionName(p.reaction),
          side: reactionImage(p.reaction),
        }));
        // Ziyaretçiler ve adı görünmeyenler
        if (res.others) this.more = 've ' + res.others + ' kişi daha';
        this.note = String(res.people.length + res.others);
        m.redraw();
      })
      .catch(() => {
        this.people = [];
        m.redraw();
      });
  }

  className() {
    return 'PeopleModal Modal--small';
  }

  title() {
    return [this.attrs.heading, this.note ? <small> {this.note}</small> : null];
  }

  content() {
    if (!this.people) return <div className="PeopleModal-list"><LoadingIndicator /></div>;
    return (
      <div className="PeopleModal-list">
        {this.people.map((p) => (
          <Link href={p.href} className="PeopleModal-row" onclick={() => app.modal.close()}>
            {p.avatar ? <img className="Avatar" src={p.avatar} alt="" loading="lazy" /> : <span className="Avatar">{p.name.charAt(0).toLocaleUpperCase('tr-TR')}</span>}
            <span>
              <strong>{p.name}</strong>
              {p.text ? <small>{p.text}</small> : null}
            </span>
            <span className="PeopleModal-side">{p.side}</span>
          </Link>
        ))}
        {this.more ? <p>{this.more}</p> : null}
      </div>
    );
  }
}
