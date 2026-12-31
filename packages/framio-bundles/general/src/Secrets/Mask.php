<?php

namespace Framio\General\Secrets;

/**
 * Metindeki erişim anahtarlarını maskeler. Bağlantı hatalarında istek adresi hata metnine girer;
 * Meta, Gemini ve Telegram anahtarları adreste taşındığı için olduğu gibi günlüğe düşüyordu.
 */
class Mask
{
    private const PATTERNS = [
        // Adresteki ve form/JSON içindeki anahtar alanları
        '/((?:access|input|refresh|id|user|page)_?token|client_secret|app_?secret(?:_proof)?|fb_exchange_token|api_?key)(["\']?\s*(?:=>|[=:])\s*["\']?)[^&\s"\'<>)\]}\\\\]{6,}/i' => '$1$2***',
        '/([?&](?:key|token|secret|password)=)[^&\s"\'<>)\]\\\\]+/i' => '$1***',
        '/\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/=-]{12,}/i' => '$1 ***',
        // Biçiminden tanınan anahtarlar (Meta, Threads, Google, Telegram, yapay zekâ sağlayıcıları)
        '/\b(?:EAA|THAA|IGAA|IGQV)[A-Za-z0-9_-]{20,}/' => '***',
        '/\bAIza[A-Za-z0-9_-]{20,}/' => '***',
        '/\bya29\.[A-Za-z0-9._-]{20,}/' => '***',
        '/\bbot\d{6,}:[A-Za-z0-9_-]{20,}/' => 'bot***',
        '/\b(?:sk|gsk|nvapi|tvly|xai)[-_][A-Za-z0-9_-]{16,}/' => '***',
    ];

    public static function text(string $text): string
    {
        return preg_replace(array_keys(self::PATTERNS), array_values(self::PATTERNS), $text) ?? $text;
    }

    public static function value(mixed $value): mixed
    {
        return match (true) {
            is_string($value) => self::text($value),
            is_array($value) => array_map([self::class, 'value'], $value),
            // Nesne olarak kalırsa biçimlendirici metni maskesiz yazar
            $value instanceof \Throwable => self::text((string) $value),
            default => $value,
        };
    }
}
