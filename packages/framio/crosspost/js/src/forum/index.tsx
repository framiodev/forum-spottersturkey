import app from 'flarum/forum/app';
import { extend } from 'flarum/common/extend';
import CommentPost from 'flarum/forum/components/CommentPost';
import DiscussionControls from 'flarum/forum/utils/DiscussionControls';
import PostControls from 'flarum/forum/utils/PostControls';
import Button from 'flarum/common/components/Button';
import CrosspostBadge from './components/CrosspostBadge';
import CrosspostModal from './components/CrosspostModal';
import CrosspostSettingsSection from './components/CrosspostSettingsSection';
import { isModern } from './modern/util';

app.initializers.add('framio-network-crosspost', () => {
  // Başka siteden gelen gönderide kaynağı: yalnız ilk mesajda ya da tek başına aktarılan mesajda
  const isCrossposted = (post: any) => {
    if (!post || post.isHidden()) return false;
    if (post.attribute('crosspostSourcePlatform')) return true;
    const discussion = post.discussion && post.discussion();
    return post.number() === 1 && !!(discussion && discussion.attribute('crosspostSourcePlatform'));
  };

  // Yeni tasarımda künyenin hemen altında tek satır
  extend(CommentPost.prototype, 'content', function (content: any) {
    const post = this.attrs.post;
    if (isModern() && Array.isArray(content) && isCrossposted(post)) content.push(<CrosspostBadge post={post} />);
  });

  extend(CommentPost.prototype, 'footerItems', function (items) {
    const post = this.attrs.post;
    if (!isModern() && isCrossposted(post)) items.add('crosspost-attribution', <CrosspostBadge post={post} />, -50);
  });

  // 1. Tartışma menüsüne (3 nokta) "Konuyu Ağa Aktar" butonunu ekleme
  extend(DiscussionControls, 'moreControls', function (items, discussion) {
    const actor = app.session.user;
    if (!actor) return;

    // Yönetici veya yetkili kullanıcılar için butonu göster
    const canCrosspost =
      actor.isAdmin() ||
      (typeof (actor as any).hasPermission === 'function' && (actor as any).hasPermission('discussion.crosspost')) ||
      Boolean(actor.attribute('canCrosspost'));

    if (canCrosspost) {
      items.add(
        'crosspost-network',
        <Button
          icon="fas fa-network-wired"
          onclick={() => {
            app.modal.show(CrosspostModal, { discussion });
          }}
        >
          {app.translator.trans('framio-network-crosspost.forum.crosspost_button')}
        </Button>,
        5
      );
    }
  });

  // 2. Mesaj / Gönderi menüsüne (3 nokta) "Mesajı Ağa Aktar" butonunu ekleme
  extend(PostControls, 'userControls', function (items, post) {
    const actor = app.session.user;
    if (!actor) return;

    // Sadece yorum/içerik mesajlarında göster
    if (post.contentType && post.contentType() !== 'comment') return;

    const canCrosspost =
      actor.isAdmin() ||
      (typeof (actor as any).hasPermission === 'function' && (actor as any).hasPermission('discussion.crosspost')) ||
      Boolean(actor.attribute('canCrosspost'));

    if (canCrosspost) {
      items.add(
        'crosspost-post',
        <Button
          icon="fas fa-network-wired"
          onclick={() => {
            app.modal.show(CrosspostModal, { post });
          }}
        >
          Mesajı Ağa Aktar
        </Button>,
        10
      );
    }
  });

  // 3. Kullanıcı Ayarları sayfasına "Otonom Ortak Paylaşım" tercihlerini ekleme
  extend('flarum/forum/components/SettingsPage', 'settingsItems', function (items: any) {
    const actor = app.session.user;
    if (!actor) return;

    const canCrosspost =
      actor.isAdmin() ||
      (typeof (actor as any).hasPermission === 'function' && (actor as any).hasPermission('discussion.crosspost')) ||
      Boolean(actor.attribute('canCrosspost'));

    if (canCrosspost) {
      items.add(
        'framio-crosspost-auto',
        isModern() ? <CrosspostSettingsSection /> : <div className="Form-group Settings-crosspost" style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid var(--control-bg)' }}>
          <h4 style={{ marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <i className="fas fa-network-wired"></i> Ortak Paylaşım (Otonom Planlama)
          </h4>
          <CrosspostSettingsSection />
        </div>,
        -10
      );
    }
  });
});
