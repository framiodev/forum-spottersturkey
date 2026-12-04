<?php

namespace Framio\Blog\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\Blog\Model\Article;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class ArticleDeleteController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $id = (int) Arr::get($request->getQueryParams(), 'id', 0);
        $article = Article::find($id);

        if (!$article) {
            return new JsonResponse(['error' => 'Makale bulunamadı.'], 404);
        }

        $canManage = $actor->hasPermission('framio-blog.approve') || $actor->isAdmin();
        $isOwner = (int) $article->author_id === (int) $actor->id;

        if (!$canManage && !$isOwner) {
            return new JsonResponse(['error' => 'Bu makaleyi silme yetkiniz yok.'], 403);
        }

        $article->delete();

        return new JsonResponse(['deleted' => true]);
    }
}
