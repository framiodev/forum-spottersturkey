<?php

namespace Framio\Blog\Api\Controller;

use Flarum\Foundation\Paths;
use Flarum\Http\RequestUtil;
use Flarum\Http\UrlGenerator;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\UploadedFileInterface;
use Psr\Http\Server\RequestHandlerInterface;

class UploadBlogImageController implements RequestHandlerInterface
{
    public function __construct(
        protected Paths $paths,
        protected UrlGenerator $url
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        if (!$actor->isAdmin() && !$actor->hasPermission('framio-blog.write') && !$actor->hasPermission('framio-blog.approve')) {
            return new JsonResponse(['error' => 'Görsel yükleme yetkiniz yok.'], 403);
        }

        $files = $request->getUploadedFiles();
        /** @var UploadedFileInterface|null $file */
        $file = Arr::get($files, 'file') ?? Arr::get($files, 'image');

        if (!$file instanceof UploadedFileInterface || $file->getError() !== UPLOAD_ERR_OK) {
            return new JsonResponse(['error' => 'Geçerli bir görsel dosyası yüklenemedi.'], 422);
        }

        if ($file->getSize() > 8 * 1024 * 1024) {
            return new JsonResponse(['error' => 'Görsel boyutu en fazla 8 MB olabilir.'], 422);
        }

        $clientName = (string) $file->getClientFilename();
        $ext = strtolower(pathinfo($clientName, PATHINFO_EXTENSION));
        $allowed = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
        if (!in_array($ext, $allowed, true)) {
            return new JsonResponse(['error' => 'Sadece JPG, PNG, WebP veya GIF yükleyebilirsiniz.'], 422);
        }

        $subDir = 'blog/'.date('Y/m');
        $targetDir = $this->paths->public.'/assets/'.$subDir;
        if (!is_dir($targetDir)) {
            @mkdir($targetDir, 0755, true);
        }

        $filename = Str::random(16).'-'.time().'.'.$ext;
        $targetPath = $targetDir.'/'.$filename;
        $file->moveTo($targetPath);

        $publicUrl = rtrim($this->url->to('forum')->base(), '/').'/assets/'.$subDir.'/'.$filename;

        return new JsonResponse([
            'url' => $publicUrl,
            'path' => '/assets/'.$subDir.'/'.$filename,
        ], 201);
    }
}
