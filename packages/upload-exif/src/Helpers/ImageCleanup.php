<?php

namespace Framio\UploadExif\Helpers;

use Framio\UploadExif\Ai\AutoPin;
use Framio\UploadExif\Ai\VisionSimilarity;
use Framio\UploadExif\Database\FramioImage;
use Framio\UploadExif\Storage\CloudStorage;
use Illuminate\Database\ConnectionInterface;

/**
 * Görselin kalıcı silinmesi: kayıt, bulut dosyaları ve dizin kayıtları. Gönderiden çıkarılan ya da yenisiyle değiştirilen
 * fotoğraf ancak başka hiçbir yerde kullanılmıyorsa silinir.
 */
class ImageCleanup
{
    /** Görsel adresinin geçebileceği yerler */
    protected const PLACES = [
        ['posts', 'content'], ['messages', 'content'], ['drafts', 'content'],
        ['framio_stories', 'image_url'], ['stories', 'img_url'], ['framio_social_candidates', 'images'],
    ];

    public function __construct(protected ConnectionInterface $db, protected CloudStorage $cloud)
    {
    }

    public function isUsed(FramioImage $image): bool
    {
        $schema = $this->db->getSchemaBuilder();
        // Kayıtlı içerik XML'dir: <FRAMIO-IMAGE alt="…" id="741" url="…">
        if ($this->db->table('posts')->whereRaw('content REGEXP ?', ['<[A-Z-]*IMAGE[^>]* id="' . (int) $image->id . '"'])->exists()) return true;

        $names = [];
        foreach ([$image->path, $image->thumb_path, $image->original_path] as $url) {
            $name = basename((string) parse_url(str_replace(' ', '%20', (string) $url), PHP_URL_PATH));
            if (strlen($name) < 8) continue;
            array_push($names, $name, rawurldecode($name));
        }
        $names = array_unique($names);
        if (!$names) return false;
        $match = function ($q, string $column) use ($names) {
            $q->where(function ($w) use ($names, $column) {
                foreach ($names as $n) $w->orWhere($column, 'like', '%' . addcslashes($n, '\\%_') . '%');
            });
        };
        foreach (self::PLACES as [$table, $column]) {
            if (!$schema->hasTable($table) || !$schema->hasColumn($table, $column)) continue;
            $q = $this->db->table($table);
            $match($q, $column);
            if ($q->exists()) return true;
        }
        // Sırada bekleyen sosyal medya paylaşımı fotoğrafı yayın anında okur; bitmiş olanlar engel değildir
        if ($schema->hasTable('framio_social_queue')) {
            $q = $this->db->table('framio_social_queue')->whereNotIn('status', ['published', 'done', 'success', 'completed', 'failed', 'cancelled', 'canceled', 'error', 'deleted', 'rejected']);
            $match($q, 'payload');
            if ($q->exists()) return true;
        }

        return false;
    }

    public function delete(FramioImage $image): void
    {
        $urls = array_filter([$image->path, $image->thumb_path, $image->original_path]);
        $thumb = $image->thumb_path && !str_contains($image->thumb_path, '?') ? $image->thumb_path : null;
        $image->delete();
        $this->deleteObjects([$image->path, $thumb, $image->original_path]);

        $schema = $this->db->getSchemaBuilder();
        $all = array_unique(array_merge($urls, array_map('rawurldecode', $urls)));
        foreach ([VisionSimilarity::TABLE, AutoPin::TABLE] as $table) {
            if ($schema->hasTable($table)) $this->db->table($table)->whereIn('image_url', $all)->delete();
        }
    }

    /** Verilen adreslere karşılık gelen bulut nesnelerini siler (hata siteyi etkilemez) */
    public function deleteObjects(array $urls): void
    {
        try {
            if (!$this->cloud->isConfigured()) return;
            $bucket = $this->cloud->bucket();

            $ownBase = rtrim($this->cloud->baseUrl(), '/') . '/';
            $ownGcs = 'https://storage.googleapis.com/' . $this->cloud->bucketName() . '/';

            foreach (array_unique(array_filter($urls)) as $url) {
                // Başka sitenin Firebase alan adında barınan ortak orig_ dosyasına asla dokunma
                if (!str_starts_with($url, $ownBase) && !str_starts_with($url, $ownGcs)) continue;
                $name = $this->cloud->objectName($url);
                if (!$name) continue;
                $object = $bucket->object($name);
                if ($object->exists()) $object->delete();
            }
        } catch (\Throwable $e) {
            resolve('log')->warning('[framio-upload-exif] Bulut silme hatası: ' . $e->getMessage());
        }
    }
}
