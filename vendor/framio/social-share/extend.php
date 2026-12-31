<?php

namespace Framio\SocialShare;

use Flarum\Extend;
use Framio\SocialShare\Api\Controller\SharePostController;
use Framio\SocialShare\Api\Controller\TriggerScheduleController;
use Framio\SocialShare\Api\Controller\ListQueueController;
use Framio\SocialShare\Api\Controller\UpdateQueueController;

$extenders = [
    // Forum (Ön Yüz)
    (new Extend\Frontend('forum'))
        ->js(__DIR__.'/js/dist/forum.js')
        ->css(__DIR__.'/less/forum.less')
        ->css(__DIR__.'/less/agency.less')
        ->route('/sosyal-yonetim', 'framio.agency-desk'),

    // Admin Paneli
    (new Extend\Frontend('admin'))
        ->js(__DIR__.'/js/dist/admin.js'),

    // API Rotaları
    (new Extend\Routes('api'))
        // 1. Paylaşım (Forum Modalı)
        ->post('/framio/social-share', 'framio.social-share.post', SharePostController::class)
        // Görsel seçilince tam kalite imzalı kopya (Firebase, geçici)
        ->post('/framio/social-share/prepare-images', 'framio.social-share.prepare-images', Api\Controller\PrepareImagesController::class)
        
        // 2. Cron Tetikleyici (Sunucu)
        ->get('/framio/social-share/trigger-cron', 'framio.social-share.trigger-cron', TriggerScheduleController::class)

        // 3. Admin Kuyruk Listesi
        ->get('/framio/social-share/queue', 'framio.social-share.list', ListQueueController::class)

        // 4. Admin Kuyruk Güncelleme/Silme
        ->post('/framio/social-share/queue/update', 'framio.social-share.update', UpdateQueueController::class)

        // 5. Admin Hikaye Arka Planı / Video Yükleme
        ->post('/framio/social-share/upload-bg', 'framio.social-share.upload-bg', Api\Controller\UploadStoryBackgroundController::class)

        // 6. Admin Token Sağlık ve Süre Kontrolü
        ->post('/framio/social-share/check-token', 'framio.social-share.check-token', Api\Controller\CheckTokenHealthController::class)

        // 7. Yapay Zeka (AI) Metin Üretici
        ->post('/framio/social-share/ai-generate', 'framio.social-share.ai-generate', Api\Controller\GenerateAiCaptionController::class)

        // 8. Cihazdan İmzalı 4K Görsel Yükleyici (Geçici / Ephemeral)
        ->post('/framio/social-share/upload-watermarked', 'framio.social-share.upload-watermarked', Api\Controller\UploadWatermarkedController::class)

        // 9. Forum Arşivinden Kolay Görsel Seçici
        ->get('/framio/social-share/recent-images', 'framio.social-share.recent-images', Api\Controller\RecentForumImagesController::class)

        // 10. Forum Akışı Gönderi ve Görsel Seçici
        ->get('/framio/social-share/forum-feed-posts', 'framio.social-share.forum-feed-posts', Api\Controller\ForumFeedPostsController::class)

        // 11. CORS Güvenli Görsel Proxy (Canvas ve Önizleme İçin)
        ->get('/framio/social-share/proxy-image', 'framio.social-share.proxy-image', Api\Controller\ProxyImageController::class)

        // 12. Canva OAuth 2.0 PKCE Kimlik Doğrulama
        ->get('/framio/social-share/canva/auth', 'framio.social-share.canva.auth', Api\Controller\CanvaAuthController::class)
        ->get('/framio/social-share/canva/callback', 'framio.social-share.canva.callback', Api\Controller\CanvaAuthController::class)
        ->post('/framio/social-share/canva/disconnect', 'framio.social-share.canva.disconnect', Api\Controller\CanvaAuthController::class)

        // 13. Canva Tasarım Oluşturma & Dışa Aktarma
        ->post('/framio/social-share/canva/design', 'framio.social-share.canva.design', Api\Controller\CanvaDesignController::class)

        // 14. Meta Business Suite (İstatistikler, Yorumlar, Mesajlar & Hikaye Yayınlama)
        ->get('/framio/social-share/meta-business', 'framio.social-share.meta-business.get', Api\Controller\MetaBusinessController::class)
        ->post('/framio/social-share/meta-business', 'framio.social-share.meta-business.post', Api\Controller\MetaBusinessController::class)

        // 15. Hikaye Arşivi (Story Archive & Cihazdan Yükleme)
        ->get('/framio/social-share/story-archive', 'framio.social-share.story-archive.get', Api\Controller\StoryArchiveController::class)
        ->post('/framio/social-share/story-archive', 'framio.social-share.story-archive.post', Api\Controller\StoryArchiveController::class)

        // 16. Çoklu Kullanıcı Resmi Meta (FB & IG) + Threads OAuth & Hesap Yönetimi
        ->get('/framio-social/oauth/meta-url', 'framio.social.oauth.meta-url', Api\Controller\MetaOAuthController::class)
        ->get('/framio-social/oauth/meta-callback', 'framio.social.oauth.meta-callback', Api\Controller\MetaOAuthController::class)
        ->get('/framio-social/oauth/threads-url', 'framio.social.oauth.threads-url', Api\Controller\ThreadsOAuthController::class)
        ->get('/framio-social/oauth/threads-callback', 'framio.social.oauth.threads-callback', Api\Controller\ThreadsOAuthController::class)
        ->get('/framio-social/user/accounts', 'framio.social.user.accounts.list', Api\Controller\UserSocialAccountsController::class)
        ->post('/framio-social/user/accounts/reorder', 'framio.social.user.accounts.reorder', Api\Controller\UserSocialAccountsController::class)
        ->patch('/framio-social/user/accounts/{id}/default', 'framio.social.user.accounts.default', Api\Controller\UserSocialAccountsController::class)
        ->delete('/framio-social/user/accounts/{id}', 'framio.social.user.accounts.delete', Api\Controller\UserSocialAccountsController::class)
        ->get('/framio-social/admin/user-accounts', 'framio.social.admin.user-accounts', Api\Controller\UserSocialAccountsController::class)
        ->post('/framio-social/user/publish', 'framio.social.user.publish', Api\Controller\UserPublishController::class)
        ->get('/framio-social/user/access-request', 'framio.social.user.access-request.get', Api\Controller\AccessRequestController::class)
        ->post('/framio-social/user/access-request', 'framio.social.user.access-request.post', Api\Controller\AccessRequestController::class)
        ->get('/framio-social/admin/access-requests', 'framio.social.admin.access-requests.list', Api\Controller\AccessRequestController::class)
        ->patch('/framio-social/admin/access-requests/{id}', 'framio.social.admin.access-requests.update', Api\Controller\AccessRequestController::class)
        ->delete('/framio-social/admin/access-requests/{id}', 'framio.social.admin.access-requests.delete', Api\Controller\AccessRequestController::class)

        // 17. Ajans Masası (İçerik Planlayıcı) – adaylar, taslak ve onay
        ->get('/framio/social-planner/candidates', 'framio.social-planner.candidates', Api\Controller\Planner\CandidatesController::class)
        ->patch('/framio/social-planner/candidates/{id}', 'framio.social-planner.candidates.update', Api\Controller\Planner\CandidatesController::class)
        ->post('/framio/social-planner/drafts', 'framio.social-planner.drafts.create', Api\Controller\Planner\DraftController::class)
        ->post('/framio/social-planner/drafts/{id}/approve', 'framio.social-planner.drafts.approve', Api\Controller\Planner\DraftController::class)
        ->get('/framio/social-planner/desk/{section}', 'framio.social-planner.desk.get', Api\Controller\Planner\DeskController::class)
        ->post('/framio/social-planner/desk/{section}', 'framio.social-planner.desk.post', Api\Controller\Planner\DeskController::class),

    // Kullanıcı Tercihleri (Canva Per-User Token)
    (new Extend\User())
        ->registerPreference('canva_token_data')
        ->registerPreference('canva_user_profile'),

    // Saatler Türkiye saatidir (Flarum UTC çalışır). withoutOverlapping süresi: yarıda kesilen görev en çok bu kadar dakika bekletir
    // CLI Komutu ve Otomatik Zamanlayıcı (Her Dakika + Günlük Threads Token Yenileme)
    (new Extend\Console())
        ->command(Command\ProcessQueueCommand::class)
        ->command(Command\RefreshThreadsTokensCommand::class)
        ->command(Command\ScanCandidatesCommand::class)
        ->command(Command\ImportPublishedHistoryCommand::class)
        ->command(Command\AgencyCommand::class)
        ->schedule(Command\ScanCandidatesCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->dailyAt('03:30')->timezone('Europe/Istanbul')->withoutOverlapping(120);
        })
        ->schedule(Command\ImportPublishedHistoryCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->hourly()->withoutOverlapping(120);
        })
        ->schedule(Command\AgencyCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->everyTwoHours()->withoutOverlapping(120);
        }, ['insights'])
        ->schedule(Command\AgencyCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->everyFifteenMinutes()->withoutOverlapping(60);
        }, ['inbox'])
        ->schedule(Command\AgencyCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->everyFifteenMinutes()->withoutOverlapping(60);
        }, ['vision', '--limit=25'])
        ->schedule(Command\AgencyCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->dailyAt('06:30')->timezone('Europe/Istanbul')->withoutOverlapping(120);
        }, ['actions'])
        ->schedule(Command\AgencyCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->dailyAt('05:00')->timezone('Europe/Istanbul')->withoutOverlapping(120);
        }, ['references'])
        ->command(Console\Planner\LearnStyleCommand::class)
        ->schedule(Console\Planner\LearnStyleCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->dailyAt('05:30')->timezone('Europe/Istanbul')->withoutOverlapping(120);
        })
        ->schedule(Command\AgencyCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->weeklyOn(1, '08:00')->timezone('Europe/Istanbul')->withoutOverlapping(120);
        }, ['report', '--email'])
        ->schedule(Command\AgencyCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->dailyAt('08:30')->timezone('Europe/Istanbul')->withoutOverlapping(120);
        }, ['digest', '--period=daily'])
        ->schedule(Command\AgencyCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->weeklyOn(1, '08:30')->timezone('Europe/Istanbul')->withoutOverlapping(120);
        }, ['digest', '--period=weekly'])
        ->schedule(Command\AgencyCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->monthlyOn(1, '09:00')->timezone('Europe/Istanbul')->withoutOverlapping(120);
        }, ['digest', '--period=monthly'])
        ->schedule(Command\AgencyCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->monthlyOn(1, '04:00')->timezone('Europe/Istanbul')->withoutOverlapping(120);
        }, ['learn'])
        ->schedule(Command\ProcessQueueCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->everyMinute()->withoutOverlapping(15);
        })
        ->schedule(Command\RefreshThreadsTokensCommand::class, function (\Illuminate\Console\Scheduling\Event $event) {
            $event->daily();
        }),

    // Ayarlar
    // Foruma özel marka (ad, @kullanıcı adı, site, etiket, gönderi metni şablonu) — gizli bilgi içermez
    (new Extend\ApiResource(\Flarum\Api\Resource\ForumResource::class))
        ->fields(fn () => [
            \Flarum\Api\Schema\Arr::make('framioSocialBrand')->get(fn () => \Framio\SocialShare\Services\Brand::get()),
        ]),

    (new Extend\Settings())
        ->serializeToForum('framio-social-share.accounts_json', 'framio-social-share.accounts_json', [\Framio\SocialShare\Services\AccountTokens::class, 'publicJson'])
        ->serializeToForum('framio-social-share.default_account_index', 'framio-social-share.default_account_index', 'strval', '0')
        ->serializeToForum('framio-social-share.post_template', 'framio-social-share.post_template', 'strval', '')
        ->serializeToForum('framio-social-share.story_backgrounds_json', 'framio-social-share.story_backgrounds_json', 'strval', '[]')
        ->serializeToForum('framio-social-share.allowed_share_users', 'framio-social-share.allowed_share_users', 'strval', '')
        ->serializeToForum('framio-social-share.allowed_story_users', 'framio-social-share.allowed_story_users', 'strval', '')
        ->serializeToForum('framio-social-share.allowed_story_publish_users', 'framio-social-share.allowed_story_publish_users', 'strval', '')
        ->serializeToForum('framio-social-share.canva_team_users', 'framio-social-share.canva_team_users', 'strval', '')
        ->serializeToForum('framio-social-share.canva_brand_users', 'framio-social-share.canva_brand_users', 'strval', '*')
        ->serializeToForum('framio-social-share.canva_brand_profile', 'framio-social-share.canva_brand_profile', 'strval', '')
        ->serializeToForum('framio-social-share.canva_template_links', 'framio-social-share.canva_template_links', 'strval', '')
        ->serializeToForum('framio-social-share.user_instagram_map', 'framio-social-share.user_instagram_map', 'strval', '')
        ->serializeToForum('framio-social-share.user_name_map', 'framio-social-share.user_name_map', 'strval', '')
        ->serializeToForum('framio-social-share.meta_app_id', 'framio-social-share.meta_app_id', 'strval', '')
        ->serializeToForum('framio-social-share.meta_config_id', 'framio-social-share.meta_config_id', 'strval', '')
        ->serializeToForum('framio-social-share.threads_app_id', 'framio-social-share.threads_app_id', 'strval', '')
        ->serializeToForum('framio-social-share.allow_member_oauth', 'framio-social-share.allow_member_oauth', 'strval', '1')
        ->serializeToForum('framio-social-share.planner_users', 'framio-social-share.planner_users', 'strval', 'spottersturkey,alikaankaya')
        ->serializeToForum('framio-social-share.show_dev_guide', 'framio-social-share.show_dev_guide', 'strval', '1'),
];

if (is_dir(__DIR__ . '/locale')) {
    $extenders[] = (new Extend\Locales(__DIR__.'/locale'));
}

return $extenders;