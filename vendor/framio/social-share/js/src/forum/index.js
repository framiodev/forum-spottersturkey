import app from 'flarum/forum/app';
import { extend } from 'flarum/common/extend';
import PostControls from 'flarum/forum/utils/PostControls';
import FieldSet from 'flarum/common/components/FieldSet';
import Button from 'flarum/common/components/Button';
import SocialActionChooserModal from './components/SocialActionChooserModal';
import ShareModal from './components/ShareModal';
import StoryModal from './components/StoryModal';
import UserShareModal from './components/UserShareModal';
import UserSocialAccountsSection from './components/UserSocialAccountsSection';
import LinkButton from 'flarum/common/components/LinkButton';
import AgencyDeskPage from './components/agency/AgencyDeskPage';
import { api as agencyApi, isPlannerUser } from './components/agency/api';
import { isModern } from './modern/util';

app.initializers.add('framio-social-share', () => {
  window.FramioSocialStoryModal = StoryModal;

  // ── Sosyal Yönetim ───────────────────────────────────────────
  app.routes['framio.agency-desk'] = { path: '/sosyal-yonetim', component: AgencyDeskPage };

  // Profil fotoğrafı altındaki menüde bağlantı (yalnızca yetkili kullanıcılar)
  extend('flarum/forum/components/SessionDropdown', 'items', function (items) {
    if (!isPlannerUser()) return;
    items.add('framio-agency-desk', LinkButton.component({
      href: app.route('framio.agency-desk'),
      icon: 'fas fa-bullhorn',
    }, 'Sosyal Yönetim'), 5);
  });

  // Konu sayfasında "vitrin adayı" rozeti ve puan (yalnızca Ajans Masası kullanıcıları)
  const candidateCache = {};
  extend('flarum/forum/components/DiscussionHero', 'items', function (items) {
    if (!isPlannerUser()) return;
    const d = this.attrs.discussion;
    const id = d && d.id();
    if (!id) return;
    if (candidateCache[id] === undefined) {
      candidateCache[id] = null;
      agencyApi.get('/candidates', { discussion_id: id }).then((rows) => {
        candidateCache[id] = rows[0] || false;
        m.redraw();
      }).catch(() => (candidateCache[id] = false));
      return;
    }
    const c = candidateCache[id];
    if (!c || c.target === 'skip' || ['dismissed'].includes(c.status)) return;
    const label = c.status === 'published' ? 'Paylaşıldı' : c.status === 'drafted' ? 'Taslakta' : c.status === 'duplicate' ? 'Daha önce paylaşılmış'
      : c.target === 'showcase' ? '📌 Vitrin adayı' : 'Yayın adayı';
    items.add('framio-agency-badge',
      <a className={'AgencyHeroBadge is-' + c.target + ' is-' + c.status} href={app.route('framio.agency-desk') + '?tab=candidates'}>
        {label} · puan {c.score}{c.plate_firms > 1 ? ` · ${c.plate_firms} firma geçmişi` : ''}
      </a>, -10);
  });

  // Profil Ayarları -> Sosyal Medya Hesaplarım sekmesi (Flarum 2.0 lazy extend)
  extend('flarum/forum/components/SettingsPage', 'settingsItems', function (items) {
    if (!app.session.user) return;
    const allowMemberOAuth = app.forum.attribute('framio-social-share.allow_member_oauth');
    if (allowMemberOAuth === '0' || allowMemberOAuth === false) return;

    items.add(
      'framio-social-accounts',
      FieldSet.component(
        {
          label: 'Sosyal Medya Hesaplarım',
          className: 'Settings-framioSocialAccounts',
        },
        [UserSocialAccountsSection.component()]
      ),
      -5
    );
  });

  extend(PostControls, 'moderationControls', function (items, post) {
    if (!app.session.user) return;

    const user = app.session.user;
    const isForumAdmin = user.isAdmin();
    
    // Spesifik yetkili kullanıcı adları ve ID'leri
    const allowedShareUsersStr = app.forum.attribute('framio-social-share.allowed_share_users') || '';
    const allowedStoryUsersStr = app.forum.attribute('framio-social-share.allowed_story_users') || '';
    const allowedStoryPublishUsersStr = app.forum.attribute('framio-social-share.allowed_story_publish_users') || '';

    const allowedShareUsers = allowedShareUsersStr.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    const allowedStoryUsers = allowedStoryUsersStr.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    const allowedStoryPublishUsers = allowedStoryPublishUsersStr.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

    const currentUsername = (user.username() || '').toLowerCase();
    const currentUserId = String(user.id());

    const isSpecificShareUser = allowedShareUsers.includes(currentUsername) || allowedShareUsers.includes(currentUserId);
    const isSpecificStoryUser = allowedStoryUsers.includes(currentUsername) || allowedStoryUsers.includes(currentUserId);
    const isSpecificStoryPublishUser = allowedStoryPublishUsers.includes(currentUsername) || allowedStoryPublishUsers.includes(currentUserId);

    // Grup İzni VEYA Spesifik Kullanıcı VEYA Admin
    const hasPerm = (perm) => typeof user.hasPermission === 'function' && user.hasPermission(perm);
    const canShare = isForumAdmin || hasPerm('framio-social-share.share-posts') || isSpecificShareUser;
    const canStory = isForumAdmin || hasPerm('framio-social-share.create-stories') || hasPerm('framio-social-share.publish-stories') || isSpecificStoryUser || isSpecificStoryPublishUser;
    const allowMemberOAuth = app.forum.attribute('framio-social-share.allow_member_oauth') !== '0';

    if (!canShare && !canStory && !allowMemberOAuth) return;

    const content = post.contentHtml();
    const div = document.createElement('div');
    div.innerHTML = content;
    const images = [];

    // 1. Önce <a> etiketleri içindeki büyük boy görselleri topla
    div.querySelectorAll('a').forEach(a => {
      const href = a.getAttribute('href') || '';
      if (/\.(jpe?g|png|webp|gif)($|\?)/i.test(href)) {
        if (!images.includes(href)) images.push(href);
      }
    });

    // 2. Eğer <a> yoksa doğrudan <img> etiketlerini al
    div.querySelectorAll('img').forEach(img => {
      const src = img.getAttribute('src') || '';
      if (src) {
        const parentA = img.closest('a');
        const parentHref = parentA ? parentA.getAttribute('href') : null;
        if (!parentHref || !/\.(jpe?g|png|webp|gif)($|\?)/i.test(parentHref)) {
          if (!images.includes(src)) images.push(src);
        }
      }
    });

    if (images.length > 0) {
      items.add('framio-social-hub', Button.component({
        icon: 'fas fa-share-alt',
        onclick: () => {
          // Yeni tasarımda ara seçim yok: gönderi ve hikâye aynı pencerenin iki sekmesi
          if (isModern() && (canShare || allowMemberOAuth)) {
            app.modal.show(ShareModal, { post, images, canGoBack: false, canBrandShare: canShare, canStory });
          } else if (canShare && canStory) {
            app.modal.show(SocialActionChooserModal, {
              post: post,
              images: images,
              canShare: canShare,
              canStory: canStory
            });
          } else if (canShare) {
            app.modal.show(ShareModal, {
              post: post,
              images: images,
              canGoBack: false
            });
          } else if (canStory) {
            app.modal.show(StoryModal, {
              post: post,
              images: images,
              imageUrl: images[0],
              canGoBack: false
            });
          } else if (allowMemberOAuth) {
            app.modal.show(ShareModal, {
              post: post,
              images: images,
              canBrandShare: false,
              canGoBack: false
            });
          }
        },
      }, 'Sosyal Medyada Paylaş'));
    }
  });
});