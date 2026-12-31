<?php

namespace Framio\UploadExif\Helpers;

use Flarum\User\User;
use Framio\UploadExif\Database\FramioImage;

/**
 * Görsel kaydının ön yüze giden hali. Tek görsel uç noktası (ShowImageController) ve mesajın kendisi (photoData alanı)
 * aynı veriyi buradan alır; özgün dosyanın adresini yalnızca izinli kullanıcılar görür.
 */
class ImageData
{
    public static function present(FramioImage $image, bool $canSeeOriginal): array
    {
        $data = $image->toArray();
        if (!$canSeeOriginal) {
            unset($data['original_path']);
        }

        $data['url'] = $data['path'];
        $data['thumb_url'] = $data['thumb_path'] ?: $data['path'];
        if (!empty($data['original_path'])) {
            $data['original_url'] = $data['original_path'];
        }
        foreach (['exif_data', 'music_data'] as $key) {
            if (!empty($data[$key]) && is_string($data[$key])) {
                $data[$key] = json_decode($data[$key], true);
            }
        }
        $data['exif'] = $data['exif_data'] ?: [];
        $data['createdAt'] = $data['created_at'];

        return $data;
    }

    /**
     * Mesajlardaki görsellerin verisi, bütün mesajlar için tek sorguda.
     *
     * @param iterable<\Flarum\Post\Post> $posts
     * @return array<int, array<int, array>> mesaj kimliği → görsel kimliği → veri
     */
    public static function forPosts(iterable $posts, ?User $actor): array
    {
        $byPost = [];
        foreach ($posts as $post) {
            if ($post->type !== 'comment') continue;
            // Kayıtlı içerik XML'dir: <SPOTTER-IMAGE alt="…" id="741" url="…">
            if (preg_match_all('/<[A-Z][A-Z0-9_-]*IMAGE\b[^>]*?\sid="(\d+)"/', (string) $post->getRawOriginal('content'), $m)) {
                $byPost[$post->id] = array_values(array_unique(array_map('intval', $m[1])));
            }
        }
        if (!$byPost) return [];

        $original = OriginalAccess::canView($actor);
        $images = FramioImage::query()->whereIn('id', array_unique(array_merge(...array_values($byPost))))->get()->keyBy('id');

        return array_map(function (array $ids) use ($images, $original) {
            $out = [];
            foreach ($ids as $id) {
                if (!isset($images[$id])) continue;
                $data = self::present($images[$id], $original);
                // Renk profili gibi uzun ham alanlar ve boş değerler sayfayı şişirmesin
                $data['exif_data'] = array_filter((array) $data['exif_data'], fn ($v) => $v !== null && is_scalar($v) && strlen((string) $v) <= 300);
                unset($data['exif'], $data['createdAt'], $data['mime_type'], $data['watermark_owner']);
                $out[$id] = array_filter($data, fn ($v) => $v !== null);
            }

            return $out;
        }, $byPost);
    }
}
