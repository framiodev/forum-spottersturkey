import app from 'flarum/forum/app';
import { getNetworkButtons } from '../share-social/forum/util/networks';

/** Konudan ekranda en yakın fotoğraf (yoksa pencere fotoğrafsız açılır) */
function topicPhoto(discussion) {
  const id = String(discussion.id());
  const near = app.current.get('stream') ? Number(m.route.param('near')) || 1 : 1;
  const posts = app.store.all('posts').filter((p) => p.contentType && p.contentType() === 'comment' && p.discussion() && String(p.discussion().id()) === id && Object.keys(p.attribute('photoData') || {}).length);
  posts.sort((a, b) => Math.abs(a.number() - near) - Math.abs(b.number() - near));
  if (!posts.length) return '';
  const data = posts[0].attribute('photoData');
  // Kayıtlar kimliğe göre sıralı gelir; mesajdaki ilk fotoğraf metinden bulunur
  const first = (/data-id="(\d+)"/.exec(posts[0].contentHtml() || '') || [])[1];
  const x = data[first] || Object.values(data)[0];
  return x.thumb_url || x.path || '';
}

/** "Konuyu paylaş" penceresinin içi (yeni tasarım). p: ShareModal */
export default function shareTopic(p) {
  const d = p.discussion;
  const url = d.shareUrl();
  if (p.photo === undefined) p.photo = topicPhoto(d);
  const copy = () =>
    Promise.resolve(navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
      .then(() => { p.copied = true; })
      .catch(() => { const i = document.querySelector('.Ek-shareUrl'); if (i) window.getSelection().selectAllChildren(i); p.copied = false; })
      .then(() => m.redraw());
  return (
    <div className="Ek-share-topic">
      {p.photo ? <img src={p.photo} alt="" /> : null}
      <div className="Ek-shareName"><b>{d.title()}</b><span className="Ek-shareUrl">{url.replace(/^https?:\/\//, '')}</span></div>
      {app.forum.attribute('fof-share-social.plain-copy') ? <button type="button" className="Ek-go" onclick={copy}>{p.copied ? 'Bağlantı kopyalandı' : 'Bağlantıyı kopyala'}</button> : null}
      <div className="Ek-nets">
        {getNetworkButtons(d).toArray().map((b) => <button type="button" onclick={b.attrs.onclick}><i className={String(b.attrs.icon).replace(/ fa-(lg|fw)/g, '')} aria-hidden="true"></i>{b.children}</button>)}
      </div>
    </div>
  );
}
