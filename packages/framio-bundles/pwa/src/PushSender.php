<?php

/*
 * This file is part of fof/pwa
 *
 * Copyright (c) 2021 Alexander Skvortsov.
 * Copyright (c) 2025 FriendsOfFlarum
 *
 * For detailed copyright and license information, please view the
 * LICENSE file that was distributed with this source code.
 */

namespace Framio\PWA;

use Base64Url\Base64Url;
use Carbon\Carbon;
use ErrorException;
use Exception;
use Flarum\Http\UrlGenerator;
use Flarum\Notification\Blueprint\BlueprintInterface;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\User;
use Framio\PWA\Model\PushSubscription;
use Illuminate\Contracts\Filesystem\Cloud;
use Illuminate\Contracts\Filesystem\Factory;
use Illuminate\Support\Arr;
use Minishlink\WebPush\MessageSentReport;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;
use Psr\Log\LoggerInterface;

class PushSender
{
    use PWATrait;

    protected Cloud $assetsFilesystem;

    public function __construct(
        Factory $filesystemFactory,
        protected LoggerInterface $logger,
        protected SettingsRepositoryInterface $settings,
        protected UrlGenerator $url,
        protected NotificationBuilder $notifications,
    ) {
        $this->assetsFilesystem = $filesystemFactory->disk('flarum-assets');
    }

    /**
     * @throws ErrorException
     * @throws Exception
     */
    public function notify(BlueprintInterface $blueprint, array $userIds = []): void
    {
        if (empty($userIds)) {
            return;
        }

        $vapidPublic = (string) $this->settings->get('fof-pwa.vapid.public');
        $vapidPrivate = (string) $this->settings->get('fof-pwa.vapid.private');
        if ($vapidPublic === '' || $vapidPrivate === '') {
            $this->logger->warning('[PWA PUSH] VAPID keys are not configured; skipping push delivery.');
            return;
        }

        $users = User::with('pushSubscriptions')->whereIn('id', $userIds)->get()->all();

        $this->log('[PWA PUSH] Notification Type: '.$blueprint::getType());
        $this->log('[PWA PUSH] Sending for users with ids: '.json_encode(Arr::pluck($users, 'id')));

        $notifications = [];

        $payload = json_encode($this->getPayload($blueprint));

        $sendingCounter = 0;

        foreach ($users as $user) {
            $subscriptions = $user->pushSubscriptions;
            $sendingCounter += $subscriptions->count();
            foreach ($subscriptions as $subscription) {
                $notifications[] = [
                    'subscription' => Subscription::create([
                        'endpoint' => $subscription->endpoint,
                        'keys'     => $subscription->keys,
                    ]),
                    'payload' => $payload,
                ];
            }
        }

        if (empty($notifications)) {
            $this->log('[PWA PUSH] No active push subscriptions found for target users.');
            return;
        }

        $auth = [
            'VAPID' => [
                'subject'    => $this->url->to('forum')->base(),
                'publicKey'  => Util::url_encode($vapidPublic),
                'privateKey' => Util::url_encode($vapidPrivate),
            ],
        ];

        // Safari web push seems to require that topic strings be a multiple of 4.
        // https://stackoverflow.com/questions/75685856/what-is-the-cause-of-badwebpushtopic-from-https-web-push-apple-com
        // As suggested, we Base64Url::encode, pad with 0s up to at least 32, and then trim down to exactly 32.
        $safariTopicLen = 32;
        $typeAndId = $blueprint->getType().strval($blueprint->getSubject()->id ?? -1);
        $topic = substr(str_pad(Base64Url::encode($typeAndId), $safariTopicLen, '0'), 0, $safariTopicLen);

        $this->log("[PWA PUSH] Attempting to send $sendingCounter notifications.\n\n");

        try {
            $webPush = new WebPush($auth, [
                'topic' => $topic,
                'TTL'   => (int) $this->settings->get('fof-pwa.pushNotificationTtl'),
            ]);
            $webPush->setReuseVAPIDHeaders(true);
            $webPush->setAutomaticPadding(false);

            // send multiple notifications with payload
            foreach ($notifications as $notification) {
                $webPush->queueNotification(
                    $notification['subscription'],
                    $notification['payload']
                );
            }

            $sentCounter = 0;

            /**
             * Check sent results.
             *
             * @var MessageSentReport $report
             */
            foreach ($webPush->flush() as $report) {
                if ($this->handleReport($report)) {
                    $sentCounter++;
                }
            }

            $this->log("[PWA PUSH] Sent $sentCounter notifications successfully.\n\n");
        } catch (\Throwable $e) {
            $this->logger->error('[PWA PUSH] Delivery failed: '.$e->getMessage());
        }
    }

    protected function handleReport(MessageSentReport $report): bool
    {
        if (!$report->isSuccess()) {
            if ($report->isSubscriptionExpired()) {
                PushSubscription::where('endpoint', $report->getEndpoint())->delete();
            } else {
                $this->log("[PWA PUSH] Message failed to send for subscription {$report->getEndpoint()}: {$report->getReason()}");
            }

            return false;
        }

        $subscription = PushSubscription::where('endpoint', $report->getEndpoint())->first();
        if ($subscription) {
            $subscription->last_used = Carbon::now();
            $subscription->save();
        }

        return true;
    }

    protected function getPayload(BlueprintInterface $blueprint): array
    {
        $message = $this->notifications->build($blueprint);

        $payload = [
            'title'   => $message->title(),
            'content' => $message->body(),
            'link'    => $message->url(),
            'tag'     => $blueprint->getType().'-'.strval($blueprint->getSubject()->id ?? 0),
        ];

        if ($faviconPath = $this->settings->get('favicon_path')) {
            $payload['badge'] = $this->assetsFilesystem->url($faviconPath);
        }

        $pwaIcons = array_reverse($this->getIcons());

        if (!empty($pwaIcons)) {
            $payload['icon'] = $pwaIcons[0]['src'];
        } elseif ($logoPath = $this->settings->get('logo_path')) {
            $payload['icon'] = $this->assetsFilesystem->url($logoPath);
        }

        return $payload;
    }

    protected function log(string $message): void
    {
        if ($this->settings->get('fof-pwa.debug', false)) {
            $this->logger->info($message);
        }
    }
}
