<?php

namespace Framio\SocialShare\Services;

use Carbon\Carbon;
use Illuminate\Database\ConnectionInterface;

class UserSocialAccountRepository
{
    public const TABLE = 'framio_user_social_accounts';

    protected ConnectionInterface $db;
    protected TokenCrypto $crypto;

    public function __construct(ConnectionInterface $db, TokenCrypto $crypto)
    {
        $this->db = $db;
        $this->crypto = $crypto;
    }

    /**
     * Kullanıcıya ait hesapları token hariç güvenli alanlarla döndürür.
     */
    public function listForUser(int $userId): array
    {
        $rows = $this->db->table(self::TABLE)
            ->where('user_id', $userId)
            ->orderBy('sort_order', 'asc')
            ->orderBy('id', 'asc')
            ->get();

        return array_map(fn ($r) => $this->toPublicArray($r), $rows->all());
    }

    /**
     * Admin paneli için tüm üyelerin bağlı hesaplarını kullanıcı bilgisiyle birlikte (token'sız) döndürür.
     */
    public function listAllForAdmin(?string $platform = null, ?string $search = null): array
    {
        $query = $this->db->table(self::TABLE . ' as a')
            ->leftJoin('users as u', 'u.id', '=', 'a.user_id')
            ->select([
                'a.id',
                'a.user_id',
                'a.platform',
                'a.account_id',
                'a.page_id',
                'a.ig_user_id',
                'a.account_name',
                'a.profile_picture_url',
                'a.token_expires_at',
                'a.is_default',
                'a.sort_order',
                'a.created_at',
                'a.updated_at',
                'u.username as owner_username',
                'u.avatar_url as owner_avatar_url',
            ])
            ->orderBy('a.updated_at', 'desc')
            ->orderBy('a.id', 'desc');

        if ($platform && in_array($platform, ['facebook', 'instagram', 'threads'], true)) {
            $query->where('a.platform', $platform);
        }

        if ($search !== null && trim($search) !== '') {
            $term = '%' . trim($search) . '%';
            $query->where(function ($q) use ($term) {
                $q->where('a.account_name', 'like', $term)
                    ->orWhere('a.account_id', 'like', $term)
                    ->orWhere('u.username', 'like', $term);
            });
        }

        return array_map(function ($r) {
            $arr = $this->toPublicArray($r);
            $arr['owner_username'] = $r->owner_username ?? ('#' . $r->user_id);
            $arr['owner_avatar_url'] = $r->owner_avatar_url ?? null;
            return $arr;
        }, $query->get()->all());
    }

    /**
     * Belirli kullanıcıya ait seçili hesapları şifresi çözülmüş token ile döndürür (IDOR korumalı).
     */
    public function findDecryptedForUser(int $userId, array $accountIds): array
    {
        $ids = array_values(array_filter(array_map('intval', $accountIds), fn ($id) => $id > 0));
        if (empty($ids)) {
            return [];
        }

        $rows = $this->db->table(self::TABLE)
            ->where('user_id', $userId)
            ->whereIn('id', $ids)
            ->orderBy('sort_order', 'asc')
            ->get();

        return array_map(function ($r) {
            $arr = $this->toPublicArray($r);
            $arr['access_token'] = $this->crypto->decrypt($r->access_token ?? '');
            return $arr;
        }, $rows->all());
    }

    /**
     * Kuyruk (ProcessQueueCommand) için ID ile tekil hesabı şifresi çözülmüş token ile döndürür.
     */
    public function findDecryptedById(int $id, ?int $expectedUserId = null): ?array
    {
        $query = $this->db->table(self::TABLE)->where('id', $id);
        if ($expectedUserId !== null) {
            $query->where('user_id', $expectedUserId);
        }

        $row = $query->first();
        if (!$row) {
            return null;
        }

        $arr = $this->toPublicArray($row);
        $arr['access_token'] = $this->crypto->decrypt($row->access_token ?? '');
        return $arr;
    }

    /**
     * OAuth sonrası hesabı ekler veya günceller (Unique: user_id, platform, account_id).
     */
    public function upsertAccount(array $data): int
    {
        $now = Carbon::now('Europe/Istanbul')->toDateTimeString();
        $userId = (int) $data['user_id'];
        $platform = (string) $data['platform'];
        $accountId = (string) $data['account_id'];

        $existing = $this->db->table(self::TABLE)
            ->where('user_id', $userId)
            ->where('platform', $platform)
            ->where('account_id', $accountId)
            ->first();

        $encryptedToken = $this->crypto->encrypt((string) $data['access_token']);

        $payload = [
            'page_id' => $data['page_id'] ?? null,
            'ig_user_id' => $data['ig_user_id'] ?? null,
            'account_name' => (string) ($data['account_name'] ?? $accountId),
            'profile_picture_url' => $data['profile_picture_url'] ?? null,
            'access_token' => $encryptedToken,
            'token_expires_at' => $data['token_expires_at'] ?? null,
            'updated_at' => $now,
        ];

        if ($existing) {
            $this->db->table(self::TABLE)
                ->where('id', $existing->id)
                ->update($payload);

            return (int) $existing->id;
        }

        $maxOrder = (int) $this->db->table(self::TABLE)
            ->where('user_id', $userId)
            ->max('sort_order');

        return (int) $this->db->table(self::TABLE)->insertGetId(array_merge($payload, [
            'user_id' => $userId,
            'platform' => $platform,
            'account_id' => $accountId,
            'is_default' => !empty($data['is_default']) ? 1 : 0,
            'sort_order' => $maxOrder + 1,
            'created_at' => $now,
        ]));
    }

    public function toggleDefault(int $userId, int $id): ?array
    {
        $row = $this->db->table(self::TABLE)
            ->where('id', $id)
            ->where('user_id', $userId)
            ->first();

        if (!$row) {
            return null;
        }

        $newVal = $row->is_default ? 0 : 1;
        $this->db->table(self::TABLE)
            ->where('id', $id)
            ->where('user_id', $userId)
            ->update([
                'is_default' => $newVal,
                'updated_at' => Carbon::now('Europe/Istanbul')->toDateTimeString(),
            ]);

        $row->is_default = $newVal;
        return $this->toPublicArray($row);
    }

    public function reorder(int $userId, array $orderedIds): void
    {
        $now = Carbon::now('Europe/Istanbul')->toDateTimeString();
        $pos = 0;
        foreach ($orderedIds as $rawId) {
            $id = (int) $rawId;
            if ($id <= 0) {
                continue;
            }
            $this->db->table(self::TABLE)
                ->where('id', $id)
                ->where('user_id', $userId)
                ->update([
                    'sort_order' => $pos,
                    'updated_at' => $now,
                ]);
            $pos++;
        }
    }

    public function deleteForUser(int $userId, int $id): bool
    {
        return $this->db->table(self::TABLE)
            ->where('id', $id)
            ->where('user_id', $userId)
            ->delete() > 0;
    }

    public function deleteAsAdmin(int $id): bool
    {
        return $this->db->table(self::TABLE)
            ->where('id', $id)
            ->delete() > 0;
    }

    /**
     * Süresi $daysThreshold günden az kalan Threads hesaplarını şifresi çözülmüş token ile döndürür.
     */
    public function findExpiringThreadsAccounts(int $daysThreshold = 15): array
    {
        $cutoff = Carbon::now('Europe/Istanbul')->addDays($daysThreshold)->toDateTimeString();

        $rows = $this->db->table(self::TABLE)
            ->where('platform', 'threads')
            ->whereNotNull('token_expires_at')
            ->where('token_expires_at', '<=', $cutoff)
            ->get();

        return array_map(function ($r) {
            $arr = $this->toPublicArray($r);
            $arr['access_token'] = $this->crypto->decrypt($r->access_token ?? '');
            return $arr;
        }, $rows->all());
    }

    public function updateRefreshedToken(int $id, string $newToken, string $expiresAt): void
    {
        $this->db->table(self::TABLE)
            ->where('id', $id)
            ->update([
                'access_token' => $this->crypto->encrypt($newToken),
                'token_expires_at' => $expiresAt,
                'updated_at' => Carbon::now('Europe/Istanbul')->toDateTimeString(),
            ]);
    }

    private function toPublicArray(object $row): array
    {
        return [
            'id' => (int) $row->id,
            'user_id' => (int) $row->user_id,
            'platform' => (string) $row->platform,
            'account_id' => (string) $row->account_id,
            'page_id' => $row->page_id !== null ? (string) $row->page_id : null,
            'ig_user_id' => $row->ig_user_id !== null ? (string) $row->ig_user_id : null,
            'account_name' => (string) $row->account_name,
            'profile_picture_url' => $row->profile_picture_url,
            'token_expires_at' => $row->token_expires_at,
            'token_type' => $row->platform === 'threads' ? 'auto_refresh' : 'permanent',
            'is_default' => (bool) $row->is_default,
            'sort_order' => (int) $row->sort_order,
            'created_at' => $row->created_at ?? null,
            'updated_at' => $row->updated_at ?? null,
        ];
    }
}
