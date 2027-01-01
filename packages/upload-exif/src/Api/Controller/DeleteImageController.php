<?php

namespace Framio\UploadExif\Api\Controller;

use Framio\UploadExif\Helpers\ImageCleanup;
use Flarum\Http\RequestUtil;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Framio\UploadExif\Database\FramioImage;
use Illuminate\Support\Arr;
use Framio\UploadExif\Storage\CloudStorage;
use Flarum\Settings\SettingsRepositoryInterface;

class DeleteImageController implements RequestHandlerInterface
{
    protected $settings;

    public function __construct(SettingsRepositoryInterface $settings)
    {
        $this->settings = $settings;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $id = Arr::get($request->getQueryParams(), 'id');

        $image = FramioImage::findOrFail($id);

        if (!$actor->isAdmin() && (int)$actor->id !== (int)$image->user_id) {
            return new JsonResponse(['error' => 'Bu görseli silme yetkiniz yok.'], 403);
        }

        // Gönderiden çıkarılan ya da değiştirilen fotoğraf (düzenleme penceresi): kullanılmıyorsa buluttan da silinir
        if (Arr::get($request->getQueryParams(), 'if_unused')) {
            $cleanup = resolve(ImageCleanup::class);
            if ($cleanup->isUsed($image)) return new JsonResponse(['success' => true, 'kept' => true]);
            $cleanup->delete($image);

            return new JsonResponse(['success' => true, 'kept' => false]);
        }

        $target = Arr::get($request->getQueryParams(), 'target'); // 'original' veya null

        if ($target === 'original') {
            resolve(ImageCleanup::class)->deleteObjects([$image->original_path]);
            $image->original_path = null;
            $image->save();
            return new JsonResponse(['success' => true, 'message' => 'Orijinal yedek silindi.']);
        }

        // Opsiyonel: Firebase'den silme işlemi
        $deleteFromCloud = (bool) $this->settings->get('framio-upload-exif.delete_from_storage_on_delete', false);
        if ($deleteFromCloud) {
            $thumb = $image->thumb_path && !str_contains($image->thumb_path, '?') ? $image->thumb_path : null;
            resolve(ImageCleanup::class)->deleteObjects([$image->path, $thumb, $image->original_path]);
        }

        $image->delete();

        return new JsonResponse(['success' => true]);
    }
}
