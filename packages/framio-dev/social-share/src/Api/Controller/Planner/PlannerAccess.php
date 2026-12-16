<?php

namespace Framio\SocialShare\Api\Controller\Planner;

use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\Exception\PermissionDeniedException;
use Flarum\User\User;

/**
 * Ajans Masası erişimi: adminler + framio-social-share.planner_users ayarındaki kullanıcı adları
 * (varsayılan: spottersturkey, alikaankaya).
 */
class PlannerAccess
{
    public static function assert(User $actor, SettingsRepositoryInterface $settings): void
    {
        $actor->assertRegistered();
        if ($actor->isAdmin()) return;

        $raw = (string) $settings->get('framio-social-share.planner_users', 'spottersturkey,alikaankaya');
        $allowed = array_filter(array_map(fn ($u) => mb_strtolower(trim($u)), explode(',', $raw)));
        if (!in_array(mb_strtolower((string) $actor->username), $allowed, true)) {
            throw new PermissionDeniedException();
        }
    }

    /** Hedef ("showcase" | "feed") için ayarlardaki Instagram hesabını döndürür. */
    public static function account(SettingsRepositoryInterface $settings, string $target): ?array
    {
        $igId = (string) $settings->get($target === 'showcase'
            ? 'framio-social-share.planner_showcase_ig_id'
            : 'framio-social-share.planner_feed_ig_id', '');
        $accounts = json_decode((string) $settings->get('framio-social-share.accounts_json', '[]'), true) ?: [];
        foreach ($accounts as $acc) {
            if ($igId !== '' && (string) ($acc['ig_id'] ?? '') === $igId) return $acc;
        }
        return null;
    }
}
