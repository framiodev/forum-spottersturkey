<?php

namespace Framio\Blog\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\Blog\Api\ArticleSerializerHelper;
use Framio\Blog\Model\Article;
use Framio\Blog\Model\Template;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class TemplateController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $method = strtoupper($request->getMethod());
        $actor = RequestUtil::getActor($request);

        if ($method === 'GET') {
            $includeInactive = filter_var(Arr::get($request->getQueryParams(), 'all', false), FILTER_VALIDATE_BOOLEAN)
                && ($actor->isAdmin() || $actor->hasPermission('framio-blog.manageCategories'));

            $templates = Template::query()
                ->when(!$includeInactive, fn ($q) => $q->where('is_active', true))
                ->orderBy('name')
                ->get();

            return new JsonResponse([
                'data' => $templates->map(fn (Template $t) => ArticleSerializerHelper::template($t))->values()->all(),
            ]);
        }

        if (!$actor->isAdmin() && !$actor->hasPermission('framio-blog.manageCategories')) {
            return new JsonResponse(['error' => 'Şablon yönetme yetkiniz yok.'], 403);
        }

        $id = Arr::get($request->getQueryParams(), 'id');

        if ($method === 'DELETE') {
            $tpl = Template::find((int) $id);
            if (!$tpl) {
                return new JsonResponse(['error' => 'Şablon bulunamadı.'], 404);
            }
            $tpl->delete();

            return new JsonResponse(['deleted' => true]);
        }

        $body = is_array($request->getParsedBody()) ? $request->getParsedBody() : [];
        $tpl = $id ? Template::find((int) $id) : new Template();
        if (!$tpl) {
            return new JsonResponse(['error' => 'Şablon bulunamadı.'], 404);
        }

        $name = trim((string) Arr::get($body, 'name', $tpl->name ?? ''));
        if ($name === '') {
            return new JsonResponse(['error' => 'Şablon adı zorunludur.'], 422);
        }

        $type = (string) Arr::get($body, 'articleType', $tpl->article_type ?: 'haber');
        $tpl->name = $name;
        $tpl->article_type = in_array($type, Article::VALID_TYPES, true) ? $type : 'haber';
        $tpl->description = Arr::get($body, 'description', $tpl->description);
        $tpl->default_content_markdown = (string) Arr::get($body, 'defaultContentMarkdown', $tpl->default_content_markdown ?? '');
        $tpl->is_active = (bool) Arr::get($body, 'isActive', $tpl->exists ? $tpl->is_active : true);
        $tpl->save();

        return new JsonResponse([
            'data' => ArticleSerializerHelper::template($tpl),
        ], $id ? 200 : 201);
    }
}
