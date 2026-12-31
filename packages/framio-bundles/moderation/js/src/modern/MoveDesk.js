import app from 'flarum/forum/app';
import Avatar from 'flarum/common/components/Avatar';
import extractText from 'flarum/common/utils/extractText';
import { Choice, Desk, TopicPicker, icon, kit, splitPost } from './util';

/** Seçilen mesajları taşıma / kopyalama penceresi (yeni tasarım). p: MovePostsModal; denetim ve kayıt ondadır */
const STATUS = {
  simple_move: ['Mesajlar konunun sonuna eklenecek.', 'Üyelere mesajlarının taşındığı bildirilir.'],
  complex_move: ['Mesajlar tarih sırasına göre araya girecek.', 'Hedef konudaki sonraki mesajların numarası değişir. Üyelere mesajlarının taşındığı bildirilir.'],
  old_to_new_move: ['Bu mesajlar taşınamıyor.', 'Eski bir mesaj daha yeni açılmış bir konuya taşınamaz. İsterseniz kopyalayabilirsiniz.'],
};

export function moveDesk(p) {
  const { Thumb } = kit();
  const copy = p.actionMode() === 'copy';
  const isNew = p.newDiscussion();
  const n = p.postIds.length;
  const target = p.targetDiscussion;
  const checking = p.isLoading() === 'check';
  const sending = p.isLoading() === 'submit';
  const status = copy ? ['Asılları yerinde kalacak.', isNew ? 'Kopyaları yeni konuda olacak.' : 'Kopyaları hedef konunun sonuna eklenecek.'] : isNew ? null : p.checkError ? ['Bu mesajlar taşınamıyor.', p.checkError] : checking ? ['Mesajların sırasına bakılıyor.', ''] : p.checkStatus ? STATUS[p.checkStatus] : null;
  const alert = p.alertAttrs && p.alertAttrs.content;
  return (
    <Desk
      onclose={() => p.hide()}
      head={<div className="Md-seg">{[['move', 'Taşı'], ['copy', 'Kopyala']].map(([key, name]) => <button type="button" className={(key === 'copy') === copy ? 'is-on' : ''} aria-pressed={String((key === 'copy') === copy)} onclick={() => p.setActionMode(key)}>{name}</button>)}</div>}
      foot={<button type="button" className="Sh-go" disabled={sending || checking || !p.canSubmit()} onclick={() => p.onsubmit(null)}>{sending ? (copy ? 'Kopyalanıyor' : 'Taşınıyor') : `${n} mesajı ${copy ? 'kopyala' : 'taşı'}`}</button>}
      left={[
        <h2>{n} mesaj {copy ? 'kopyalanacak' : 'taşınacak'}</h2>,
        <p>{p.attrs.discussion.title()} konusundan</p>,
        <div className="Md-rows">
          {p.postIds.map((id) => {
            const post = app.store.getById('posts', id);
            if (!post) return null;
            const who = post.user();
            const { photos, text } = splitPost(post);
            return (
              <article key={id}>
                <Avatar user={who || null} />
                <span>{photos.length ? <img src={photos[0].src.replace(/w=\d+/, 'w=480')} alt="" /> : <em>Yalnız yazı</em>}</span>
                <div><b>{who ? who.displayName() : 'Silinmiş üye'}</b>{text ? <p>{text.length > 140 ? text.slice(0, 140).trim() + '…' : text}</p> : null}<small>{post.number()}. mesaj{photos.length ? `, ${photos.length} fotoğraf` : ''}</small></div>
                <button type="button" aria-label={`${post.number()}. mesajı çıkar`} title="Çıkar" onclick={() => p.removePost(id)}>{icon('xmark')}</button>
              </article>
            );
          })}
        </div>,
        !n ? <p>Seçili mesaj kalmadı.</p> : null,
      ]}
    >
      <div className="Md-field"><span>Nereye</span><Choice name="Nereye" value={isNew ? 'new' : 'old'} onchange={(k) => p.setMode(k === 'new')} options={[['old', 'Var olan bir konuya'], ['new', 'Yeni bir konuya']]} /></div>
      {isNew ? (
        <label className="Md-field"><span>Yeni konunun adı</span><input type="text" placeholder="Konu adı" value={p.newDiscussionTitle()} oninput={(e) => p.newDiscussionTitle(e.target.value)} /><small>Kategorisi bu konuyla aynı olur, sonra değiştirebilirsiniz.</small></label>
      ) : (
        <div className="Md-field"><span>Konu</span>
          {target ? (
            <div className="Md-target"><span><Thumb kind="discussions" id={target.id()} /></span><div><b>{target.title()}</b><small>{Math.max(0, target.commentCount() - 1)} yanıt</small></div><button type="button" onclick={() => p.clearTargetDiscussion()}>Başka konu seç</button></div>
          ) : <TopicPicker skip={(d) => d.id() === p.attrs.discussion.id()} onselect={(d) => p.selectTargetDiscussion(d)} />}
        </div>
      )}
      {alert ? <div className="Md-field is-bad"><b>{extractText(alert)}</b></div> : status && (copy || target) ? <div className={'Md-field' + (p.checkStatus === 'old_to_new_move' || p.checkError ? ' is-bad' : '')}><b>{status[0]}</b>{status[1] ? <p>{status[1]}</p> : null}</div> : null}
    </Desk>
  );
}
