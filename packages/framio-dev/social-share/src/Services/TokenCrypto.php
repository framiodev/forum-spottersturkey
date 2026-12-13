<?php

namespace Framio\SocialShare\Services;

use Flarum\Foundation\Config;

/**
 * Şahsi OAuth erişim jetonlarını veritabanında AES-256-GCM ile şifreler / çözer.
 */
class TokenCrypto
{
    private const CIPHER = 'aes-256-gcm';
    private const PREFIX = 'enc:v1:';

    protected Config $config;

    public function __construct(Config $config)
    {
        $this->config = $config;
    }

    private function deriveKey(): string
    {
        $seed = implode('|', [
            (string) ($this->config['url'] ?? ''),
            (string) ($this->config['database']['password'] ?? ''),
            (string) ($this->config['database']['database'] ?? ''),
            'framio-social-share-token-key-v1',
        ]);

        return hash('sha256', $seed, true);
    }

    public function encrypt(string $plaintext): string
    {
        if ($plaintext === '') {
            return '';
        }

        if (str_starts_with($plaintext, self::PREFIX)) {
            return $plaintext;
        }

        $ivLen = openssl_cipher_iv_length(self::CIPHER);
        $iv = random_bytes($ivLen);
        $tag = '';
        $ciphertext = openssl_encrypt(
            $plaintext,
            self::CIPHER,
            $this->deriveKey(),
            OPENSSL_RAW_DATA,
            $iv,
            $tag,
            '',
            16
        );

        if ($ciphertext === false) {
            throw new \RuntimeException('Token şifrelenemedi.');
        }

        return self::PREFIX . base64_encode($iv . $tag . $ciphertext);
    }

    public function decrypt(?string $stored): string
    {
        if ($stored === null || $stored === '') {
            return '';
        }

        if (!str_starts_with($stored, self::PREFIX)) {
            return $stored;
        }

        $raw = base64_decode(substr($stored, strlen(self::PREFIX)), true);
        if ($raw === false) {
            return '';
        }

        $ivLen = openssl_cipher_iv_length(self::CIPHER);
        if (strlen($raw) <= $ivLen + 16) {
            return '';
        }

        $iv = substr($raw, 0, $ivLen);
        $tag = substr($raw, $ivLen, 16);
        $ciphertext = substr($raw, $ivLen + 16);

        $plaintext = openssl_decrypt(
            $ciphertext,
            self::CIPHER,
            $this->deriveKey(),
            OPENSSL_RAW_DATA,
            $iv,
            $tag
        );

        return $plaintext === false ? '' : $plaintext;
    }
}
