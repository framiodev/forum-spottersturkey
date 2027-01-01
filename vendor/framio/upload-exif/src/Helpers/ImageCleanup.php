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
    /**
     * Görsel adresinin geçebileceği yerler. Sosyal Yönetim'in aday listesi (framio_social_candidates) kullanım değildir:
     * her fotoğraflı gönderi oraya kendiliğinden yazılır; silmede liste gönderinin yeni fotoğraflarına göre tazelenir.
     */
    protected const PLACES = [
        ['posts', 'content'], ['messages', 'content'], ['drafts', 'content'],
        ['framio_stories', 'image_url'], ['stories', 'img_url'],
    ];

    public function __construct(protected ConnectionInterface $db, protected CloudStorage $cloud)
    {
    }

    public function isUsed(FramioImage $image): bool
    {
        $schema = $this->db->getSchemaBuilder();
        // Kayıtlı içerik XML'dir: <FRAMIO-IMAGE alt="…" id="741" url="…">
        if ($this->db->table('posts')->whereRaw('content REGEXP ?', ['<[A-Z-]*IMAGE[^>]* id="' . (int) $image->id . '"'])->exists()) return true;

        $names = $this->namesOf($image);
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

    /** Dosya adları: kayıtlarda adres kodlanmış da kodlanmamış da olabilir */
    protected function namesOf(FramioImage $image): array
    {
        $names = [];
        foreach ([$image->path, $image->thumb_path, $image->original_path] as $url) {
            $name = basename((string) parse_url(str_replace(' ', '%20', (string) $url), PHP_URL_PATH));
            if (strlen($name) >= 8) array_push($names, $name, rawurldecode($name));
        }

        return array_values(array_unique($names));
    }

    public function delete(FramioImage $image): void
    {
        $names = $this->namesOf($image);
        $urls = array_filter([$image->path, $image->thumb_path, $image->original_path]);
        $thumb = $image->thumb_path && !str_contains($image->thumb_path, '?') ? $image->thumb_path : null;
        $image->delete();
        $this->deleteObjects([$image->path, $thumb, $image->original_path]);

        $schema = $this->db->getSchemaBuilder();
        $all = array_unique(array_merge($urls, array_map('rawurldecode', $urls)));
        foreach ([VisionSimilarity::TABLE, AutoPin::TABLE] as $table) {
            if ($schema->hasTable($table)) $this->db->table($table)->whereIn('image_url', $all)->delete();
        }
        if ($names && $schema->hasTable('framio_social_candidates')) $this->refreshCandidates($names);
    }

    /** Paylaşım adayı silinen fotoğrafı göstermesin: gönderinin şimdiki fotoğrafları yazılır, fotoğrafı kalmadıysa aday düşer */
    protected function refreshCandidates(array $names): void
    {
        $rows = $this->db->table('framio_social_candidates')->where(function ($w) use ($names) {
            foreach ($names as $n) $w->orWhere('images', 'like', '%' . addcslashes($n, '\\%_') . '%');
        })->get(['id', 'post_id']);
        foreach ($rows as $row) {
            $content = (string) $this->db->table('posts')->where('id', $row->post_id)->value('content');
            preg_match_all('/<[A-Z-]*IMAGE[^>]*\surl="([^"]+)"/', $content, $m);
            $images = array_map(fn ($u) => html_entity_decode($u, ENT_QUOTES | ENT_XML1, 'UTF-8'), $m[1]);
            $this->db->table('framio_social_candidates')->where('id', $row->id)->update(
                ['images' => json_encode($images, JSON_UNESCAPED_SLASHES), 'image_hash' => null] + ($images ? [] : ['status' => 'rejected'])
            );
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
