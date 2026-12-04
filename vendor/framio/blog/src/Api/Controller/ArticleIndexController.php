<?php

namespace Framio\Blog\Api\Controller;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Framio\Blog\Api\ArticleSerializerHelper;
use Framio\Blog\Model\Article;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class ArticleIndexController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $params = $request->getQueryParams();

        // Auto-promote due scheduled articles on read so delayed cron never hides due posts
        Article::query()
            ->where('status', Article::STATUS_SCHEDULED)
            ->whereNotNull('published_at')
            ->where('published_at', '<=', Carbon::now())
            ->update(['status' => Article::STATUS_PUBLISHED]);

        $query = Article::query()->with(['author', 'category', 'tags']);

        $canManage = $actor->hasPermission('framio-blog.approve') || $actor->isAdmin();
        $canWrite = $actor->hasPermission('framio-blog.write') || $canManage;
        $mine = filter_var(Arr::get($params, 'mine', false), FILTER_VALIDATE_BOOLEAN);
        $requestedStatus = Arr::get($params, 'status');

        if ($mine && $canWrite && !$actor->isGuest()) {
            $query->where('author_id', $actor->id);
            if ($requestedStatus && in_array($requestedStatus, Article::VALID_STATUSES, true)) {
                $query->where('status', $requestedStatus);
            }
        } elseif ($canManage && $requestedStatus && in_array($requestedStatus, Article::VALID_STATUSES, true)) {
            $query->where('status', $requestedStatus);
        } elseif ($canManage && $requestedStatus === 'all') {
            // show all statuses
        } else {
            $query->publiclyVisible();
        }

        if ($categorySlug = Arr::get($params, 'category')) {
            $query->whereHas('category', fn ($q) => $q->where('slug', $categorySlug));
        }

        if ($tagSlug = Arr::get($params, 'tag')) {
            $query->whereHas('tags', fn ($q) => $q->where('slug', $tagSlug));
        }

        if ($type = Arr::get($params, 'type')) {
            if (in_array($type, Article::VALID_TYPES, true)) {
                $query->where('article_type', $type);
            }
        }

        if (Arr::has($params, 'featured')) {
            $query->where('is_featured', filter_var(Arr::get($params, 'featured'), FILTER_VALIDATE_BOOLEAN));
        }

        if (Arr::has($params, 'breaking')) {
            $query->where('is_breaking', filter_var(Arr::get($params, 'breaking'), FILTER_VALIDATE_BOOLEAN));
        }

        if ($search = trim((string) Arr::get($params, 'q', ''))) {
            $like = '%'.str_replace(['%', '_'], ['\\%', '\\_'], $search).'%';
            $query->where(function ($q) use ($like) {
                $q->where('title', 'like', $like)
                    ->orWhere('subtitle', 'like', $like)
                    ->orWhere('summary', 'like', $like);
            });
        }

        $sort = Arr::get($params, 'sort', 'latest');
        if ($sort === 'popular') {
            $query->orderByDesc('views_count')->orderByDesc('published_at');
        } else {
            $query->orderByDesc('published_at')->orderByDesc('created_at');
        }

        $limit = max(1, min(50, (int) Arr::get($params, 'limit', 12)));
        $offset = max(0, (int) Arr::get($params, 'offset', 0));

        $total = (clone $query)->count();
        $items = $query->skip($offset)->take($limit)->get();

        return new JsonResponse([
            'data' => $items->map(fn (Article $a) => ArticleSerializerHelper::article($a, false))->values()->all(),
            'meta' => [
                'total' => $total,
                'limit' => $limit,
                'offset' => $offset,
                'hasMore' => ($offset + $items->count()) < $total,
            ],
        ]);
    }
}
