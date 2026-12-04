<?php

namespace Framio\Engagement\Stories\Service;

use Flarum\Foundation\Paths;
use Flarum\Http\UrlGenerator;
use Framio\UploadExif\Storage\CloudStorage;
use Psr\Http\Message\UploadedFileInterface;

class StoryStorageService
{
    public function __construct(
        protected Paths $paths,
        protected UrlGenerator $url
    ) {
    }

    protected function resolveCloudStorage(): ?CloudStorage
    {
        if (!class_exists(CloudStorage::class)) {
            return null;
        }
        try {
            $cs = resolve(CloudStorage::class);
            return ($cs instanceof CloudStorage && $cs->isConfigured()) ? $cs : null;
        } catch (\Throwable $e) {
            return null;
        }
    }

    /**
     * Hikaye görselini Firebase Storage'a (yapılandırılmışsa) veya yerel diske yükler.
     *
     * @return array{url: string, object: string}
     */
    public function upload(UploadedFileInterface $file, int $userId): array
    {
        $clientName = (string) $file->getClientFilename();
        $ext = strtolower(pathinfo($clientName, PATHINFO_EXTENSION));
        if (!in_array($ext, ['webp', 'jpg', 'jpeg', 'png'], true)) {
            $mime = (string) $file->getClientMediaType();
            $ext = match ($mime) {
                'image/webp' => 'webp',
                'image/png' => 'png',
                default => 'jpg',
            };
        }

        $contentType = match ($ext) {
            'webp' => 'image/webp',
            'png' => 'image/png',
            default => 'image/jpeg',
        };

        $yearMonth = date('Y/m');
        $filename = sprintf('story_%d_%s_%s.%s', $userId, date('Ymd_His'), bin2hex(random_bytes(4)), $ext);

        $stream = $file->getStream();
        $stream->rewind();
        $contents = $stream->getContents();

        $cloudStorage = $this->resolveCloudStorage();
        if ($cloudStorage) {
            $objectName = trim($cloudStorage->folder(), '/') . '/stories/' . $yearMonth . '/' . $filename;
            $bucket = $cloudStorage->bucket();
            $bucket->upload($contents, [
                'name' => $objectName,
                'metadata' => [
                    'contentType' => $contentType,
                    'cacheControl' => 'public, max-age=86400',
                ],
            ]);

            return [
                'url' => rtrim($cloudStorage->baseUrl(), '/') . '/' . $objectName,
                'object' => 'firebase:' . $objectName,
            ];
        }

        // Yerel fallback
        $relDir = 'assets/stories/' . $yearMonth;
        $absDir = $this->paths->public . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $relDir);
        if (!is_dir($absDir)) {
            mkdir($absDir, 0775, true);
        }

        $absPath = $absDir . DIRECTORY_SEPARATOR . $filename;
        file_put_contents($absPath, $contents);

        $relPath = $relDir . '/' . $filename;

        return [
            'url' => rtrim($this->url->to('forum')->base(), '/') . '/' . $relPath,
            'object' => 'local:' . $relPath,
        ];
    }

    public function delete(?string $storageObject): void
    {
        if (!$storageObject) {
            return;
        }

        if (str_starts_with($storageObject, 'firebase:')) {
            $objectName = substr($storageObject, strlen('firebase:'));
            $cloudStorage = $this->resolveCloudStorage();
            if ($cloudStorage && $objectName !== '') {
                try {
                    $object = $cloudStorage->bucket()->object($objectName);
                    if ($object->exists()) {
                        $object->delete();
                    }
                } catch (\Throwable $e) {
                }
            }
            return;
        }

        if (str_starts_with($storageObject, 'local:')) {
            $relPath = substr($storageObject, strlen('local:'));
            $absPath = $this->paths->public . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $relPath);
            if (is_file($absPath)) {
                @unlink($absPath);
            }
        }
    }
}
