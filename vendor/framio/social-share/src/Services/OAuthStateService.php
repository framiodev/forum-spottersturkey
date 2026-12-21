<?php

namespace Framio\SocialShare\Services;

use Flarum\Foundation\Config;

/**
 * OAuth popup akışları için HMAC-SHA256 imzalı, süreli CSRF state üretir ve doğrular.
 */
class OAuthStateService
{
    private const TTL_SECONDS = 900; // 15 dakika

    protected Config $config;

    public function __construct(Config $config)
    {
        $this->config = $config;
    }

    private function secret(): string
    {
        return hash('sha256', implode('|', [
            (string) ($this->config['url'] ?? ''),
            (string) ($this->config['database']['password'] ?? ''),
            'framio-social-oauth-state-v1',
        ]));
    }

    public function create(int $userId, string $provider): string
    {
        $payload = [
            'uid' => $userId,
            'prv' => $provider,
            'ts' => time(),
            'rnd' => bin2hex(random_bytes(8)),
        ];
        $encoded = rtrim(strtr(base64_encode(json_encode($payload)), '+/', '-_'), '=');
        $sig = hash_hmac('sha256', $encoded, $this->secret());

        return $encoded . '.' . $sig;
    }

    /**
     * Doğrulama başarılıysa ['uid' => int, 'prv' => string, 'ts' => int] döner; aksi halde null.
     */
    public function verify(?string $state, string $expectedProvider): ?array
    {
        if (!$state || !str_contains($state, '.')) {
            return null;
        }

        [$encoded, $sig] = explode('.', $state, 2);
        $expectedSig = hash_hmac('sha256', $encoded, $this->secret());
        if (!hash_equals($expectedSig, $sig)) {
            return null;
        }

        $json = base64_decode(strtr($encoded, '-_', '+/'), true);
        if ($json === false) {
            return null;
        }

        $data = json_decode($json, true);
        if (!is_array($data) || empty($data['uid']) || ($data['prv'] ?? '') !== $expectedProvider) {
            return null;
        }

        if (abs(time() - (int) ($data['ts'] ?? 0)) > self::TTL_SECONDS) {
            return null;
        }

        return $data;
    }
}
