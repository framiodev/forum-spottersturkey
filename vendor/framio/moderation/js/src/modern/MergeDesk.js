import Avatar from 'flarum/common/components/Avatar';
import { Choice, Desk, TopicPicker, icon, kit, splitPost } from './util';

/** Konuları birleştirme penceresi (yeni tasarım). p: DiscussionMergeModal; önizleme ve kayıt ondadır */
export function mergeDesk(p) {
  const { Thumb, people } = kit();
  const into = p.type() === 'target';
  const others = p.merging;
  const ready = others.length > 0;
  const final = into ? p.discussion : others[0] || null;
  const topics = [p.discussion, ...others];
  const total = topics.reduce((n, d) => n + (d.commentCount() || 0), 0);
  const posts = p.preview && p.preview.discussion ? (p.preview.discussion.posts() || []).filter(Boolean) : null;
  const submit = () => {
    if (!window.confirm(`${topics.length} konu birleşecek ve bu geri alınamaz. Devam edilsin mi?`)) return;
    p.submit({ preventDefault() {} });
  };
  const row = (d, note, remove) => (
    <article key={d.id()}>
      <Avatar user={d.user() || null} />
      <span><Thumb kind="discussions" id={d.id()} empty={<em>Fotoğraf yok</em>} /></span>
      <div><b>{d.title()}</b><small>{people.count(d.commentCount())} mesaj{note}</small></div>
      {remove ? <button type="button" aria-label={`${d.title()}: çıkar`} title="Çıkar" onclick={remove}>{icon('xmark')}</button> : <span></span>}
    </article>
  );
  return (
    <Desk
      onclose={() => p.hide()}
      head={<h2 className="is-on">Konuları birleştir</h2>}
      foot={[
        ready ? <p className="Md-note">Eski adresler yeni konuya yönlenir. Bu işlem geri alınamaz.</p> : null,
        <button type="button" className="Sh-go" disabled={!ready || p.loading} onclick={submit}>{p.loading ? 'Birleştiriliyor' : ready ? `${topics.length} konuyu birleştir` : 'Birleştir'}</button>,
      ]}
      left={[
        <h2>{!ready ? 'Birleşecek konuyu seç' : posts ? 'Mesajların son sırası' : `${topics.length} konu tek konu olacak`}</h2>,
        <p>{final ? `Sonuç: ${final.title()}, ${people.count(total)} mesaj` : p.discussion.title()}</p>,
        <div className="Md-rows">
          {posts
            ? posts.filter((x) => x.contentType() === 'comment').map((post, i) => {
                const { photos, text } = splitPost(post);
                const who = post.user();
                return <article key={'p' + post.id()}><Avatar user={who || null} /><span>{photos.length ? <img src={photos[0].src.replace(/w=\d+/, 'w=480')} alt="" loading="lazy" /> : <em>Yalnız yazı</em>}</span><div><b>{who ? who.displayName() : 'Silinmiş üye'}</b>{text ? <p>{text.length > 120 ? text.slice(0, 120).trim() + '…' : text}</p> : null}<small>{i + 1}. mesaj, {post.createdAt().toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} {post.createdAt().getFullYear()}</small></div><span></span></article>;
              })
            : topics.map((d) => row(d, !ready ? '' : d === final ? ', bu konu kalıyor' : ', buna katılıyor', d === p.discussion ? null : () => p.remove(d)))}
        </div>,
        ready ? <button type="button" className="Md-more" disabled={p.loadingPreview} onclick={() => (posts ? delete p.preview : p.loadPreview())}>{posts ? 'Konulara dön' : p.loadingPreview ? 'Sıra hazırlanıyor' : 'Mesajların son sırasını gör'}</button> : null,
      ]}
    >
      <div className="Md-field"><span>Yön</span><Choice name="Yön" value={p.type()} onchange={(k) => { p.changeType(k); delete p.preview; }} options={[['target', 'Seçtiklerim bu konuya katılsın', `Konunun adı ${p.discussion.title()} olarak kalır`], ['from', 'Bu konu, seçtiğim konuya katılsın', others.length > 1 ? 'Tek konu seçilir, seçiminiz temizlenir' : null]]} /></div>
      <div className="Md-field"><span>{into ? 'Birleşecek konular' : 'Katılacağı konu'}</span>
        {others.map((d) => <div className="Md-line"><b>{d.title()}</b><button type="button" aria-label={`${d.title()}: çıkar`} onclick={() => p.remove(d)}>{icon('xmark')}</button></div>)}
        {!p.disabled() ? <TopicPicker skip={(d) => topics.some((x) => x.id() === d.id())} onselect={(d) => p.select(d)} /> : null}
      </div>
      <div className="Md-field"><span>Mesajların sırası</span><Choice name="Mesajların sırası" value={p.order()} onchange={(k) => p.changeOrdering(k)} options={[['date', 'Tarihe göre'], ['suffix', 'Sona eklensin']]} /></div>
    </Desk>
  );
}
