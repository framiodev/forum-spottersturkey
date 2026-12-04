<?php

namespace Framio\Blog\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\Blog\Api\ArticleSerializerHelper;
use Framio\Blog\Model\Article;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class ArticleShowController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $key = (string) Arr::get($request->getQueryParams(), 'slugOrId', '');

        $query = Article::query()->with(['author', 'category', 'tags']);
        $article = ctype_digit($key)
            ? $query->where('id', (int) $key)->first()
            : $query->where('slug', $key)->first();

        if (!$article) {
            return new JsonResponse(['error' => 'Makale bulunamadı.'], 404);
        }

        $canManage = $actor->hasPermission('framio-blog.approve') || $actor->isAdmin();
        $isOwner = !$actor->isGuest() && (int) $article->author_id === (int) $actor->id;

        if (!$article->isPubliclyVisible() && !$canManage && !$isOwner) {
            return new JsonResponse(['error' => 'Bu makaleyi görüntüleme yetkiniz yok.'], 403);
        }

        // Increment view count for publicly visible articles (skip if edit=1)
        $isEdit = filter_var(Arr::get($request->getQueryParams(), 'edit', false), FILTER_VALIDATE_BOOLEAN);
        if (!$isEdit && $article->isPubliclyVisible()) {
            $article->increment('views_count');
        }

        // Related articles from same category
        $related = Article::query()
            ->with(['author', 'category', 'tags'])
            ->publiclyVisible()
            ->where('id', '!=', $article->id)
            ->when($article->category_id, fn ($q) => $q->where('category_id', $article->category_id))
            ->orderByDesc('published_at')
            ->limit(3)
            ->get();

        return new JsonResponse([
            'data' => ArticleSerializerHelper::article($article, true),
            'related' => $related->map(fn (Article $a) => ArticleSerializerHelper::article($a, false))->values()->all(),
        ]);
    }
}
