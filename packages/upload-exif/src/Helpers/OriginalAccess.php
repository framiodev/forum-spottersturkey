<?php

namespace Framio\UploadExif\Helpers;

use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\User;

class OriginalAccess
{
    public const SETTING_GROUPS = 'framio-upload-exif.original_allowed_groups';
    public const SETTING_USERS  = 'framio-upload-exif.original_allowed_users';

    public static function canView(?User $actor, ?SettingsRepositoryInterface $settings = null): bool
    {
        if (!$actor || !$actor->exists || !$actor->id) {
            return false;
        }

        // Site yöneticileri her zaman görebilir
        if ($actor->isAdmin()) {
            return true;
        }

        $settings = $settings ?? resolve(SettingsRepositoryInterface::class);

        // 1) Spesifik kullanıcı listesi
        $allowedUsersRaw = (string) $settings->get(self::SETTING_USERS, '[]');
        $allowedUsers = json_decode($allowedUsersRaw, true);
        if (is_array($allowedUsers) && !empty($allowedUsers)) {
            $actorId = (int) $actor->id;
            $actorUsername = mb_strtolower((string) $actor->username);
            foreach ($allowedUsers as $entry) {
                if (is_array($entry)) {
                    $entryId = isset($entry['id']) ? (int) $entry['id'] : 0;
                    $entryUser = isset($entry['username']) ? mb_strtolower((string) $entry['username']) : '';
                    if (($entryId > 0 && $entryId === $actorId) || ($entryUser !== '' && $entryUser === $actorUsername)) {
                        return true;
                    }
                } elseif (is_numeric($entry) && (int) $entry === $actorId) {
                    return true;
                } elseif (is_string($entry) && mb_strtolower(trim($entry)) === $actorUsername) {
                    return true;
                }
            }
        }

        // 2) Kullanıcı grupları listesi
        $allowedGroupsRaw = (string) $settings->get(self::SETTING_GROUPS, '[]');
        $allowedGroups = json_decode($allowedGroupsRaw, true);
        if (is_array($allowedGroups) && !empty($allowedGroups)) {
            $allowedGroupIds = array_values(array_filter(array_map('intval', $allowedGroups), fn ($id) => $id > 0));
            if (!empty($allowedGroupIds)) {
                $actorGroupIds = $actor->groups()->pluck('id')->map(fn ($id) => (int) $id)->all();
                if (!empty(array_intersect($allowedGroupIds, $actorGroupIds))) {
                    return true;
                }
            }
        }

        return false;
    }
}
