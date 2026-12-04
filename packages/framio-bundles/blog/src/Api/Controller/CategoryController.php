<?php

namespace Framio\Blog\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\Blog\Api\ArticleSerializerHelper;
use Framio\Blog\Model\Article;
use Framio\Blog\Model\Category;
use Framio\Blog\Service\ArticleFormatter;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class CategoryController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $method = strtoupper($request->getMethod());
        $actor = RequestUtil::getActor($request);

        if ($method === 'GET') {
            $includeInactive = filter_var(Arr::get($request->getQueryParams(), 'all', false), FILTER_VALIDATE_BOOLEAN)
                && ($actor->isAdmin() || $actor->hasPermission('framio-blog.manageCategories'));

            $categories = Category::query()
                ->when(!$includeInactive, fn ($q) => $q->where('is_active', true))
                ->orderBy('sort_order')
                ->orderBy('name')
                ->get();

            $counts = Article::query()
                ->publiclyVisible()
                ->selectRaw('category_id, COUNT(*) as cnt')
                ->groupBy('category_id')
                ->pluck('cnt', 'category_id');

            return new JsonResponse([
                'data' => $categories->map(
                    fn (Category $c) => ArticleSerializerHelper::category($c, (int) ($counts[$c->id] ?? 0))
                )->values()->all(),
            ]);
        }

        if (!$actor->isAdmin() && !$actor->hasPermission('framio-blog.manageCategories')) {
            return new JsonResponse(['error' => 'Kategori yönetme yetkiniz yok.'], 403);
        }

        $id = Arr::get($request->getQueryParams(), 'id');

        if ($method === 'DELETE') {
            $category = Category::find((int) $id);
            if (!$category) {
                return new JsonResponse(['error' => 'Kategori bulunamadı.'], 404);
            }
            $category->delete();

            return new JsonResponse(['deleted' => true]);
        }

        $body = $request->getParsedBody();
        if (!is_array($body)) {
            $body = [];
        }

        $category = $id ? Category::find((int) $id) : new Category();
        if (!$category) {
            return new JsonResponse(['error' => 'Kategori bulunamadı.'], 404);
        }

        $name = trim((string) Arr::get($body, 'name', $category->name ?? ''));
        if ($name === '') {
            return new JsonResponse(['error' => 'Kategori adı zorunludur.'], 422);
        }

        $category->name = $name;
        $reqSlug = trim((string) Arr::get($body, 'slug', ''));
        $baseSlug = $reqSlug !== '' ? ArticleFormatter::slugify($reqSlug) : ArticleFormatter::slugify($name);
        $slug = $baseSlug;
        $suffix = 2;
        while (
            Category::query()
                ->where('slug', $slug)
                ->when($category->exists, fn ($q) => $q->where('id', '!=', $category->id))
                ->exists()
        ) {
            $slug = $baseSlug.'-'.$suffix;
            $suffix++;
        }
        $category->slug = $slug;
        $category->parent_id = Arr::get($body, 'parentId') ? (int) Arr::get($body, 'parentId') : null;
        $category->description = Arr::get($body, 'description', $category->description);
        $category->color = (string) Arr::get($body, 'color', $category->color ?: '#e74c3c');
        $category->icon = Arr::get($body, 'icon', $category->icon);
        $category->sort_order = (int) Arr::get($body, 'sortOrder', $category->sort_order ?? 0);
        $category->is_active = (bool) Arr::get($body, 'isActive', $category->exists ? $category->is_active : true);
        $category->meta_title = Arr::get($body, 'metaTitle', $category->meta_title);
        $category->meta_description = Arr::get($body, 'metaDescription', $category->meta_description);
        $category->save();

        return new JsonResponse([
            'data' => ArticleSerializerHelper::category($category, 0),
        ], $id ? 200 : 201);
    }
}
