<?php

namespace Framio\SocialShare\Services;

use GuzzleHttp\Client;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Promise\Create;

/**
 * Hata metninde anahtar taşımayan istemci. Meta ve Gemini anahtarı istek adresindedir; Guzzle adresi hata metnine
 * koyar, o metin de ekrana, günlüğe ve response_log alanına yazılır. Burada, daha oluştuğu yerde silinir.
 */
class SafeClient extends Client
{
    public function __construct(array $config = [])
    {
        $stack = $config['handler'] ?? HandlerStack::create();
        if ($stack instanceof HandlerStack) {
            // En dışta durmalı: 4xx/5xx istisnaları http_errors katmanında oluşur
            $stack->unshift(fn (callable $next) => fn ($request, array $options) => $next($request, $options)->then(
                null,
                fn ($reason) => Create::rejectionFor($reason instanceof \Throwable ? self::clean($reason) : $reason)
            ), 'framio_mask');
            $config['handler'] = $stack;
        }

        parent::__construct($config);
    }

    public static function clean(\Throwable $e): \Throwable
    {
        for ($x = $e; $x; $x = $x->getPrevious()) {
            $message = new \ReflectionProperty($x instanceof \Exception ? \Exception::class : \Error::class, 'message');
            $message->setValue($x, self::mask((string) $x->getMessage()));
        }

        return $e;
    }

    public static function mask(string $text): string
    {
        return preg_replace([
            '/((?:access|input|refresh)_token|client_secret|fb_exchange_token|appsecret_proof)(["\']?\s*[=:]\s*["\']?)[^&\s"\'<>`)}\\\\]+/i',
            '/([?&]key=)[^&\s"\'<>`)]+/i',
            '/\b(?:EAA|THAA|IGAA|IGQV|AIza)[A-Za-z0-9_-]{20,}/',
        ], ['$1$2***', '$1***', '***'], $text) ?? $text;
    }
}
