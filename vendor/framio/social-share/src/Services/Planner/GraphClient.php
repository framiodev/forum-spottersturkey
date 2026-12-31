<?php

namespace Framio\SocialShare\Services\Planner;

use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\SafeClient as Client;
use Psr\Log\LoggerInterface;

/**
 * Ajans Masası için ince Graph API istemcisi. Jetonlar accounts_json ayarından okunur,
 * hiçbir yere yazılmaz / istemciye gönderilmez.
 */
class GraphClient
{
    const BASE = 'https://graph.facebook.com/v21.0/';

    protected Client $http;

    /** Son isteğin Graph hata kodu (10/200: izin yok, 100: desteklenmeyen alan); hata yoksa null */
    public ?int $lastError = null;

    /** @var array<string, true> bu çalışmada günlüğe bir kez yazılmış hatalar */
    protected array $told = [];

    public function __construct(protected SettingsRepositoryInterface $settings, protected LoggerInterface $logger)
    {
        $this->http = new Client(['timeout' => 30]);
    }

    /** Bağlı Instagram hesapları: [['ig_id'=>..,'token'=>..,'name'=>..,'role'=>showcase|feed|null], ...] */
    public function accounts(): array
    {
        $raw = json_decode((string) $this->settings->get('framio-social-share.accounts_json', '[]'), true) ?: [];
        $showcase = (string) $this->settings->get('framio-social-share.planner_showcase_ig_id', '');
        $feed = (string) $this->settings->get('framio-social-share.planner_feed_ig_id', '');
        $names = json_decode((string) $this->settings->get('framio-social-share.planner_usernames', '{}'), true) ?: [];
        $out = [];
        foreach ($raw as $acc) {
            $ig = (string) ($acc['ig_id'] ?? '');
            if ($ig === '' || empty($acc['token'])) continue;
            $out[] = [
                'ig_id' => $ig,
                'token' => (string) $acc['token'],
                'page_id' => $acc['page_id'] ?? null,
                'name' => $names[$ig] ?? ($acc['ig_username'] ?? ($acc['username'] ?? ($acc['name'] ?? $ig))),
                'role' => $ig === $showcase ? 'showcase' : ($ig === $feed ? 'feed' : null),
            ];
        }
        return $out;
    }

    public function rememberUsername(string $igId, string $username): void
    {
        $names = json_decode((string) $this->settings->get('framio-social-share.planner_usernames', '{}'), true) ?: [];
        if (($names[$igId] ?? null) !== $username) {
            $names[$igId] = $username;
            $this->settings->set('framio-social-share.planner_usernames', json_encode($names));
        }
    }

    public function account(string $igId): ?array
    {
        foreach ($this->accounts() as $a) {
            if ($a['ig_id'] === $igId) return $a;
        }
        return null;
    }

    public function get(string $path, array $query, string $token): ?array
    {
        $this->lastError = null;
        try {
            $res = $this->http->get(self::BASE . ltrim($path, '/'), [
                'query' => $query + ['access_token' => $token],
                'http_errors' => false,
            ]);
            $data = json_decode((string) $res->getBody(), true);
            if (isset($data['error'])) {
                $this->lastError = (int) ($data['error']['code'] ?? 0);
                // Aynı hata her gönderi için yinelenir; çalışma başına bir satır yeter
                $message = (string) ($data['error']['message'] ?? 'hata');
                if (!isset($this->told[$message])) {
                    $this->told[$message] = true;
                    $this->logger->info('[Framio Planner] Graph: ' . $message . " ({$path})");
                }
                return null;
            }
            return $data;
        } catch (\Throwable $e) {
            $this->lastError = -1;
            $this->logger->warning('[Framio Planner] Graph istisna: ' . $e->getMessage());
            return null;
        }
    }

    public function post(string $path, array $form, string $token): ?array
    {
        try {
            $res = $this->http->post(self::BASE . ltrim($path, '/'), [
                'form_params' => $form + ['access_token' => $token],
                'http_errors' => false,
            ]);
            $data = json_decode((string) $res->getBody(), true);
            return isset($data['error']) ? null : $data;
        } catch (\Throwable $e) {
            return null;
        }
    }

    /** Sayfalı uç noktayı limitle dolaşır */
    public function paged(string $path, array $query, string $token, int $max = 100): array
    {
        $items = [];
        $data = $this->get($path, $query, $token);
        while ($data && count($items) < $max) {
            foreach ($data['data'] ?? [] as $row) $items[] = $row;
            $next = $data['paging']['next'] ?? null;
            if (!$next) break;
            try {
                $data = json_decode((string) $this->http->get($next, ['http_errors' => false])->getBody(), true);
                if (isset($data['error'])) break;
            } catch (\Throwable $e) {
                break;
            }
        }
        return array_slice($items, 0, $max);
    }
}
