import app from 'flarum/forum/app';
import Link from 'flarum/common/components/Link';
import humanTime from 'flarum/common/helpers/humanTime';
import Avatar from 'flarum/common/components/Avatar';
import LatestActivity from './LatestActivity';

/**
 * Ana sayfanın "Son gönderilen mesajlar" listesi. Eski tablonun bilgilerini taşır: kullanıcı, içerik, konu, son yazanlar, cevap.
 * Veri, 30 sn'lik tazeleme ve yeni mesaj olayları LatestActivity'den gelir.
 * attrs.thumb(postId) → küçük fotoğraf adresi | null
 */
export default class HomeMessages extends LatestActivity {
  row(g) {
    const d = g.discussion;
    const src = this.attrs.thumb(g.latestPost.id);
    const replies = Math.max(0, d.replies);

    return (
      <li key={d.id}>
        <Link className="Messages-row" href={app.route('discussion.near', { id: d.slug || d.id, near: g.latestPost.number })}>
          <span className="Messages-photo">{src ? <img src={src} alt="" decoding="async" /> : <i className="icon fas fa-comment-alt" aria-hidden="true"></i>}</span>
          <span className="Messages-main">
            <strong>{g.snippet || d.title}</strong>
            <span>{d.title}</span>
          </span>
          <span className="Messages-who">
            <span className="Messages-avatars" title={'Son yazanlar: ' + g.recentUsers.map((u) => u.displayName()).join(', ')}>
              {[...new Map(g.recentUsers.map((u) => [u.id(), u])).values()].map((u) => (
                <Avatar user={u} />
              ))}
            </span>
            <span className="Messages-name">
              {g.mainUser.displayName()}
              {g.at ? <small>{humanTime(new Date(g.at))}</small> : null}
            </span>
          </span>
          <span className="Messages-replies">
            <strong>{replies}</strong> cevap
          </span>
        </Link>
      </li>
    );
  }

  view() {
    return (
      <section className="Messages">
        <header className="Home-head">
          <h2>Son gönderilen mesajlar</h2>
          <Link href={app.route('index')}>Tüm tartışmalar</Link>
        </header>
        {this.loading ? (
          <div className="Messages-loading" aria-hidden="true"></div>
        ) : this.groupedPosts.length ? (
          <ul>{this.groupedPosts.map((g) => this.row(g))}</ul>
        ) : (
          <p className="Showcase-Empty">Henüz mesaj yok. İlk konuyu siz açın.</p>
        )}
      </section>
    );
  }
}
