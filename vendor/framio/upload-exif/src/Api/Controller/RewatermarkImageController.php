<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Post\CommentPost;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\UploadExif\Database\FramioImage;
use Framio\UploadExif\Storage\CloudStorage;
use Illuminate\Support\Arr;
use Intervention\Image\Drivers\Gd\Driver as GdDriver;
use Intervention\Image\Drivers\Imagick\Driver as ImagickDriver;
use Intervention\Image\ImageManager;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Yüklenmiş bir görselin imzasını (original_path üzerinden) sıfırdan yeniden uygular,
 * yeni imzalı kopyaları buluta yükler, DB + gönderi BBCode URL'sini günceller ve
 * eski imzalı kopyaları buluttan güvenli şekilde siler.
 */
class RewatermarkImageController implements RequestHandlerInterface
{
    public function __construct(
        protected SettingsRepositoryInterface $settings,
        protected CloudStorage $cloud
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        if ($actor->isGuest()) {
            return new JsonResponse(['error' => 'Bu işlem için giriş yapmalısınız.'], 401);
        }

        $id = (int) Arr::get($request->getQueryParams(), 'id', 0);
        $image = FramioImage::find($id);
        if (!$image) {
            return new JsonResponse(['error' => 'Görsel bulunamadı.'], 404);
        }

        $body = (array) $request->getParsedBody();
        $postId = (int) Arr::get($body, 'post_id', 0);
        $post = $postId > 0 ? CommentPost::find($postId) : null;

        $isOwner = $actor->isAdmin()
            || ((int) $image->user_id === (int) $actor->id)
            || ($post && (int) $post->user_id === (int) $actor->id);

        if (!$isOwner) {
            return new JsonResponse(['error' => 'Bu görselin imzasını düzenleme yetkiniz yok.'], 403);
        }

        if (!$this->cloud->isConfigured()) {
            return new JsonResponse(['error' => 'Bulut depolama yapılandırılmamış.'], 500);
        }

        $sourceUrl = trim((string) ($image->original_path ?: $image->path));
        if ($sourceUrl === '') {
            return new JsonResponse(['error' => 'Görselin kaynak dosyası bulunamadı.'], 422);
        }

        $watermarkMode = trim((string) Arr::get($body, 'watermark_mode', 'target_site'));
        $watermarkId = trim((string) Arr::get($body, 'watermark_id', ''));
        $customWatermark = Arr::get($body, 'custom_watermark', null);

        $oldPath = (string) $image->path;
        $oldThumbPath = (string) $image->thumb_path;
        $originalPath = (string) $image->original_path;

        $tempOriginal = tempnam(sys_get_temp_dir(), 'framio_rwm_orig_');
        $tempWatermarked = tempnam(sys_get_temp_dir(), 'framio_rwm_out_');
        $tempThumb = tempnam(sys_get_temp_dir(), 'framio_rwm_thumb_');
        $tempCustomWm = null;

        try {
            // 1. Orijinal (imzasız) dosyayı indir
            $ctx = stream_context_create([
                'http' => ['timeout' => 45, 'header' => "User-Agent: FramioRewatermark/1.0\r\n"],
                'ssl' => ['verify_peer' => false, 'verify_peer_name' => false],
            ]);
            $bytes = @file_get_contents($sourceUrl, false, $ctx);
            if ($bytes === false || strlen($bytes) < 100) {
                return new JsonResponse(['error' => 'Orijinal görsel buluttan indirilemedi.'], 502);
            }
            file_put_contents($tempOriginal, $bytes);

            // 2. Intervention Image ile aç ve yeni imzayı uygula
            $driver = extension_loaded('imagick') ? new ImagickDriver() : new GdDriver();
            $manager = new ImageManager($driver);
            $img = $manager->read($tempOriginal);
            // Yüklemedeki en büyük genişlik (orijinal boyutu yayına çıkmaz)
            $img->scaleDown(width: (int) ($this->settings->get('framio-upload-exif.resize_width', 3840) ?: 3840));
            $wmPath = null;

            if ($watermarkMode === 'custom' && is_string($customWatermark) && $customWatermark !== '') {
                $raw = preg_replace('/^data:image\/\w+;base64,/', '', $customWatermark);
                $decoded = base64_decode($raw, true);
                if ($decoded) {
                    $tempCustomWm = tempnam(sys_get_temp_dir(), 'framio_rwm_cwm_') . '.png';
                    file_put_contents($tempCustomWm, $decoded);
                    $this->applyWatermarkFile($manager, $img, $tempCustomWm);
                }
            } elseif ($watermarkMode === 'target_site') {
                $ownerUsername = $image->user ? $image->user->username : $actor->username;
                $wmPath = $this->resolveWatermarkFile($watermarkId, $ownerUsername);
                if (!$wmPath || !is_file($wmPath)) {
                    return new JsonResponse(['error' => 'Seçilen imza dosyası sunucuda bulunamadı (' . $watermarkId . ').'], 422);
                }
                $this->applyWatermarkFile($manager, $img, $wmPath);
            }
            // watermarkMode === 'none' -> imzasız olarak kaydedilir

            // 3. Çıktı formatı (mevcut uzantıya göre webp veya jpg)
            $useWebp = str_ends_with(strtolower(parse_url($oldPath, PHP_URL_PATH) ?: ''), '.webp');
            $ext = $useWebp ? 'webp' : 'jpg';
            $mime = $useWebp ? 'image/webp' : 'image/jpeg';

            if ($useWebp) {
                $img->toWebp(90)->save($tempWatermarked);
            } else {
                $img->toJpeg(90)->save($tempWatermarked);
            }

            // Thumbnail oluştur
            $thumbImg = $manager->read($tempWatermarked);
            $thumbMaxW = 1200;
            if ($thumbImg->width() > $thumbMaxW) {
                $thumbImg->scaleDown(width: $thumbMaxW);
            }
            if ($useWebp) {
                $thumbImg->toWebp(85)->save($tempThumb);
            } else {
                $thumbImg->toJpeg(85)->save($tempThumb);
            }

            // 4. Yeni imzalı kopyaları buluta yükle
            $bucket = $this->cloud->bucket();
            $subDir = date('Y/m');
            $cloudFolder = $this->cloud->folder() . '/' . $subDir . '/';
            $rawFilename = (string) ($image->filename ?: 'image.' . $ext);
            $baseName = preg_replace('/[^a-zA-Z0-9_-]/', '_', pathinfo($rawFilename, PATHINFO_FILENAME) ?: 'photo');
            $ts = time() . '_' . rand(1000, 9999);

            $mainName = $ts . '_' . $baseName . '.' . $ext;
            $thumbName = 'thumb_' . $ts . '_' . $baseName . '.' . $ext;
            $downloadName = $baseName . '.' . $ext;

            $put = function (string $localFile, string $name, string $disp) use ($bucket, $cloudFolder, $mime) {
                $bucket->upload(fopen($localFile, 'r'), [
                    'name' => $cloudFolder . $name,
                    'predefinedAcl' => 'publicRead',
                    'metadata' => [
                        'contentType' => $mime,
                        'cacheControl' => 'public, max-age=31536000',
                        'contentDisposition' => 'inline; filename="' . $disp . '"',
                    ],
                ]);
                return $this->cloud->baseUrl() . '/' . $cloudFolder . rawurlencode($name);
            };

            $newMainUrl = $put($tempWatermarked, $mainName, $downloadName);
            $newThumbUrl = $put($tempThumb, $thumbName, 'thumb_' . $downloadName);

            // 5. DB görsel kaydını güncelle (original_path korunur!)
            $image->path = $newMainUrl;
            $image->thumb_path = $newThumbUrl;
            // Sosyal paylaşımda orijinalin üstüne yeni imza basılır
            if ($image->getConnection()->getSchemaBuilder()->hasColumn('framio_media_images', 'watermark')) {
                $image->watermark = $wmPath ? basename($wmPath) : null;
                $image->watermark_owner = $wmPath ? basename(dirname($wmPath)) : null;
            }
            $image->save();

            // 6. Gönderi içeriğindeki BBCode url="..." adresini güncelle. Aynı gönderinin fotoğrafları aynı anda işlenir:
            // içerik kilitlenip yeniden okunur, yoksa son biten istek öbürlerinin yeni adreslerini eskisiyle ezer
            if ($post) {
                $post->getConnection()->transaction(function () use ($post, $image, $oldPath, $oldThumbPath, $newThumbUrl) {
                    $fresh = CommentPost::query()->whereKey($post->id)->lockForUpdate()->first();
                    if (!$fresh || empty($fresh->content)) {
                        return;
                    }
                    $updatedContent = $this->replaceImageUrlInContent($fresh->content, $image->id, $oldPath, $oldThumbPath, $newThumbUrl);
                    if ($updatedContent !== $fresh->content) {
                        $fresh->content = $updatedContent;
                        $fresh->save();
                    }
                });
            }

            // 7. Eski imzalı kopyaları buluttan güvenli şekilde sil (original_path ASLA silinmez)
            $deletedOld = 0;
            $protectedUrls = array_filter([$originalPath, $newMainUrl, $newThumbUrl]);
            $candidates = array_unique(array_filter([$oldPath, $oldThumbPath]));

            foreach ($candidates as $oldUrl) {
                if (in_array($oldUrl, $protectedUrls, true)) {
                    continue;
                }
                $objName = $this->cloud->objectName($oldUrl);
                if ($objName) {
                    try {
                        $obj = $bucket->object($objName);
                        if ($obj->exists()) {
                            $obj->delete();
                            $deletedOld++;
                        }
                    } catch (\Throwable $e) {
                        // Eski dosya zaten yoksa veya silinemediyse ana işlemi bozma
                    }
                }
            }

            return new JsonResponse([
                'success' => true,
                'id' => $image->id,
                'path' => $newMainUrl,
                'thumb_path' => $newThumbUrl,
                'deleted_old' => $deletedOld,
                'message' => 'Görselin imzası güncellendi ve eski imzalı kopyalar temizlendi.',
            ]);
        } catch (\Throwable $e) {
            return new JsonResponse(['error' => 'İmza güncellenirken hata oluştu: ' . $e->getMessage()], 500);
        } finally {
            @unlink($tempOriginal);
            @unlink($tempWatermarked);
            @unlink($tempThumb);
            if ($tempCustomWm) {
                @unlink($tempCustomWm);
            }
        }
    }

    protected function applyWatermarkFile(ImageManager $manager, $img, string $wmPath): void
    {
        // UploadImageController::applyWatermark() ile birebir aynı mantık: her zaman tam fotoğraf genişliği + alt hizalama
        $wm = $manager->read($wmPath);
        if ($wm->width() <= 0 || $wm->height() <= 0) {
            return;
        }
        $wm->scale(width: $img->width());
        $img->place($wm, 'bottom');
        unset($wm);
    }

    protected function resolveWatermarkFile(string $wmId, ?string $username): ?string
    {
        $baseDir = public_path('assets/watermarks');
        if (!is_dir($baseDir)) {
            return null;
        }

        // 1. Şablon ID'si ile eşleşme (WatermarkManagementController şablonları)
        $rawTemplates = $this->settings->get('framio-upload-exif.watermark_templates', '[]');
        $templates = json_decode((string) $rawTemplates, true);
        if (is_array($templates)) {
            foreach ($templates as $tpl) {
                if ((string) Arr::get($tpl, 'id', '') === $wmId || (string) Arr::get($tpl, 'file', '') === $wmId) {
                    $file = ltrim((string) Arr::get($tpl, 'file', ''), '/');
                    foreach ([$baseDir . '/global/' . $file, $baseDir . '/' . $file] as $p) {
                        if ($file !== '' && is_file($p)) {
                            return $p;
                        }
                    }
                }
            }
        }

        // 2. Doğrudan dosya yolu veya global/kullanıcı klasörü
        if ($wmId !== '') {
            $safeId = str_replace(['..', '\\'], ['', '/'], ltrim($wmId, '/'));
            $candidates = [
                $baseDir . '/' . $safeId,
                $baseDir . '/global/' . $safeId,
            ];
            if ($username) {
                $cleanUser = preg_replace('/[^a-zA-Z0-9_-]/', '', $username);
                $candidates[] = $baseDir . '/' . $cleanUser . '/' . $safeId;
            }
            foreach ($candidates as $p) {
                if (is_file($p)) {
                    return $p;
                }
                if (is_file($p . '.png')) {
                    return $p . '.png';
                }
            }

            // 3. Alt klasörlerde dosya adıyla ara (global/, templates/, vb.)
            $baseFile = basename($safeId);
            if ($baseFile !== '') {
                $found = glob($baseDir . '/*/' . $baseFile) ?: glob($baseDir . '/*/' . $baseFile . '.png') ?: [];
                if (!empty($found) && is_file($found[0])) {
                    return $found[0];
                }
            }
        }

        return null;
    }

    protected function replaceImageUrlInContent(string $content, int $imageId, string $oldPath, string $oldThumb, string $newUrl): string
    {
        // BBCode etiketindeki url="..." değerini güncelle
        $content = preg_replace_callback(
            '/(\[(?:framio-image|ulasimarsiv-image|spotter-image)[^\]]*\bid=["\']?' . $imageId . '["\']?[^\]]*\burl=["\'])([^"\']+)(["\'])/i',
            fn ($m) => $m[1] . $newUrl . $m[3],
            $content
        );

        // Eski URL doğrudan geçiyorsa güncelle
        foreach (array_filter([$oldThumb, $oldPath]) as $old) {
            if ($old !== '' && str_contains($content, $old)) {
                $content = str_replace($old, $newUrl, $content);
            }
        }

        return $content;
    }
}
