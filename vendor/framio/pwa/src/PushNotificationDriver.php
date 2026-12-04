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

use Flarum\Notification\Blueprint\BlueprintInterface;
use Flarum\Notification\Driver\NotificationDriverInterface;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\User;
use Framio\PWA\Job\SendPushNotificationsJob;
use Illuminate\Contracts\Queue\Queue;
use Illuminate\Support\Arr;
use ReflectionException;

class PushNotificationDriver implements NotificationDriverInterface
{
    public function __construct(protected Queue $queue, protected SettingsRepositoryInterface $settings, protected NotificationBuilder $notifications)
    {
    }

    /**
     * {@inheritDoc}
     *
     * @throws ReflectionException
     */
    public function registerType(string $blueprintClass, array $enabled): void
    {
        $defaultPrefToEmail = $this->settings->get('fof-pwa.pushNotifPreferenceDefaultToEmail');

        if ($this->notifications->supports($blueprintClass)) {
            $defaultEnabled = $defaultPrefToEmail && (
                in_array('email', $enabled, true) ||
                in_array($blueprintClass::getType(), ['postLiked', 'communityHighlight'], true)
            );

            User::registerPreference(
                User::getNotificationPreferenceKey($blueprintClass::getType(), 'push'),
                'boolval',
                $defaultEnabled
            );
        }
    }

    /**
     * {@inheritDoc}
     *
     * @throws ReflectionException
     */
    public function send(BlueprintInterface $blueprint, array $users): void
    {
        if (!$this->notifications->supports(get_class($blueprint))) {
            return;
        }

        $users = array_filter($users, function ($user) use ($blueprint) {
            return $user->getPreference(User::getNotificationPreferenceKey($blueprint->getType(), 'push'));
        });

        $userIds = array_values(Arr::pluck($users, 'id'));

        if (empty($userIds)) {
            return;
        }

        $this->queue->push(new SendPushNotificationsJob($blueprint, $userIds));
    }
}
