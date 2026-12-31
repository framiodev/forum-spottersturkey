<?php

namespace Framio\DirectMessenger;

use Illuminate\Support\Str;
use Psr\Http\Message\UploadedFileInterface;

/**
 * Mesajlara eklenen dosyalar. Dosya herkese açık klasöre yazıldığı için uzantı gönderenin adından değil,
 * izin verilen türlerden seçilir (çalıştırılabilir dosya yüklenemez).
 */
class MediaStore
{
    const ALLOWED = [
        'image' => ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'],
        'audio' => ['webm', 'ogg', 'mp3', 'm4a', 'wav'],
        'video' => ['mp4', 'webm', 'mov', 'm4v'],
    ];

    /** @return string|null Dosyanın adresi; tür ya da uzantı uygun değilse null */
    public static function put(UploadedFileInterface $file, string $type): ?string
    {
        if (!isset(self::ALLOWED[$type]) || $file->getError() !== UPLOAD_ERR_OK) {
            return null;
        }

        $extension = strtolower(pathinfo((string) $file->getClientFilename(), PATHINFO_EXTENSION));
        // Tarayıcıda kaydedilen sesin dosya adı yoktur ("blob")
        if ($extension === '') {
            $extension = $type === 'image' ? 'jpg' : 'webm';
        }
        if (!in_array($extension, self::ALLOWED[$type], true)) {
            return null;
        }

        $dir = public_path('assets/messenger');
        if (!is_dir($dir)) {
            mkdir($dir, 0755, true);
        }

        $name = Str::random(20) . '.' . $extension;
        $file->moveTo($dir . '/' . $name);

        return '/assets/messenger/' . $name;
    }
}
