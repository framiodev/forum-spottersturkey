<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Framio\UploadExif\Database\FramioImage;
use Framio\UploadExif\Helpers\ImageData;
use Framio\UploadExif\Helpers\OriginalAccess;
use Illuminate\Support\Arr;

class ShowImageController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $id = Arr::get($request->getQueryParams(), 'id');
        $image = FramioImage::find($id);
        if (!$image) {
            return new JsonResponse(['errors' => [['status' => '404', 'code' => 'not_found']]], 404);
        }

        // Orijinal dosya: yalnızca site yöneticileri ve ayarlarda izin verilen kullanıcı/gruplar görebilir
        return new JsonResponse(ImageData::present($image, OriginalAccess::canView(RequestUtil::getActor($request))));
    }
}
