<?php

namespace Framio\PWA\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Http\UrlGenerator;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\PWA\Util;
use Laminas\Diactoros\Response\JsonResponse;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class SendTestPushController implements RequestHandlerInterface
{
    public function __construct(
        protected SettingsRepositoryInterface $settings,
        protected UrlGenerator $url
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $vapidPublic = (string) $this->settings->get('fof-pwa.vapid.public');
        $vapidPrivate = (string) $this->settings->get('fof-pwa.vapid.private');

        if ($vapidPublic === '' || $vapidPrivate === '') {
            return new JsonResponse(['ok' => false, 'error' => 'VAPID anahtarları yapılandırılmamış.'], 400);
        }

        $subscriptions = $actor->pushSubscriptions;
        if ($subscriptions->isEmpty()) {
            return new JsonResponse(['ok' => false, 'error' => 'Bu hesap için kayıtlı tarayıcı bildirimi aboneliği bulunamadı.'], 400);
        }

        $forumTitle = (string) ($this->settings->get('forum_title') ?: 'Forum');
        $payload = json_encode([
            'title'   => $forumTitle . ' — Test Bildirimi',
            'content' => 'Tarayıcı bildirimleriniz sorunsuz çalışıyor! Yeni paylaşımlardan anında haberdar olacaksınız.',
            'link'    => $this->url->to('forum')->base(),
            'tag'     => 'pwa-test-notification',
        ]);

        try {
            $webPush = new WebPush([
                'VAPID' => [
                    'subject'    => $this->url->to('forum')->base(),
                    'publicKey'  => Util::url_encode($vapidPublic),
                    'privateKey' => Util::url_encode($vapidPrivate),
                ],
            ]);
            $webPush->setReuseVAPIDHeaders(true);
            $webPush->setAutomaticPadding(false);

            foreach ($subscriptions as $sub) {
                $webPush->queueNotification(
                    Subscription::create([
                        'endpoint' => $sub->endpoint,
                        'keys'     => $sub->keys,
                    ]),
                    $payload
                );
            }

            $sent = 0;
            $errors = [];
            foreach ($webPush->flush() as $report) {
                if ($report->isSuccess()) {
                    $sent++;
                } else {
                    $errors[] = $report->getReason();
                }
            }

            return new JsonResponse([
                'ok'     => $sent > 0,
                'sent'   => $sent,
                'total'  => $subscriptions->count(),
                'errors' => $errors,
            ]);
        } catch (\Throwable $e) {
            return new JsonResponse(['ok' => false, 'error' => $e->getMessage()], 500);
        }
    }
}
