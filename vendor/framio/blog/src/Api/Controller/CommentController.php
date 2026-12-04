<?php

namespace Framio\Blog\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\Blog\Api\ArticleSerializerHelper;
use Framio\Blog\Model\Article;
use Framio\Blog\Model\Comment;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class CommentController implements RequestHandlerInterface
{
    public function __construct(protected SettingsRepositoryInterface $settings)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $method = strtoupper($request->getMethod());
        $actor = RequestUtil::getActor($request);
        $params = $request->getQueryParams();
        $canModerate = $actor->isAdmin() || $actor->hasPermission('framio-blog.moderateComments');

        if ($method === 'GET') {
            $articleId = (int) Arr::get($params, 'articleId', 0);
            $query = Comment::query()
                ->with('user')
                ->where('article_id', $articleId)
                ->orderBy('created_at', 'asc');

            if (!$canModerate) {
                $query->where('status', Comment::STATUS_PUBLISHED);
            }

            $comments = $query->get();

            return new JsonResponse([
                'data' => $comments->map(fn (Comment $c) => ArticleSerializerHelper::comment($c))->values()->all(),
            ]);
        }

        $actor->assertRegistered();

        if ($method === 'POST') {
            if (!$actor->isAdmin() && !$actor->hasPermission('framio-blog.comment')) {
                return new JsonResponse(['error' => 'Yorum yapma yetkiniz bulunmuyor.'], 403);
            }

            $articleId = (int) Arr::get($params, 'articleId', 0);
            $article = Article::find($articleId);
            if (!$article || !$article->isPubliclyVisible()) {
                return new JsonResponse(['error' => 'Makale bulunamadı.'], 404);
            }
            if (!$article->allow_comments) {
                return new JsonResponse(['error' => 'Bu makale yorumlara kapalıdır.'], 403);
            }

            $body = $request->getParsedBody();
            $content = trim((string) Arr::get(is_array($body) ? $body : [], 'content', ''));
            if ($content === '' || mb_strlen($content) > 4000) {
                return new JsonResponse(['error' => 'Yorum içeriği 1 ile 4000 karakter arasında olmalıdır.'], 422);
            }

            $parentId = Arr::get(is_array($body) ? $body : [], 'parentId');
            $requireApproval = (bool) $this->settings->get('framio_blog_moderate_comments', false);

            $comment = new Comment();
            $comment->article_id = $article->id;
            $comment->user_id = (int) $actor->id;
            $comment->parent_id = $parentId ? (int) $parentId : null;
            $comment->content = $content;
            $comment->status = ($requireApproval && !$canModerate) ? Comment::STATUS_PENDING : Comment::STATUS_PUBLISHED;
            $comment->save();
            $comment->load('user');

            return new JsonResponse([
                'data' => ArticleSerializerHelper::comment($comment),
            ], 201);
        }

        $commentId = (int) Arr::get($params, 'id', 0);
        $comment = Comment::find($commentId);
        if (!$comment) {
            return new JsonResponse(['error' => 'Yorum bulunamadı.'], 404);
        }

        $isOwner = (int) $comment->user_id === (int) $actor->id;
        if (!$canModerate && !$isOwner) {
            return new JsonResponse(['error' => 'Bu yorum üzerinde işlem yapma yetkiniz yok.'], 403);
        }

        if ($method === 'DELETE') {
            $comment->delete();

            return new JsonResponse(['deleted' => true]);
        }

        if ($method === 'PATCH') {
            $body = is_array($request->getParsedBody()) ? $request->getParsedBody() : [];
            if (Arr::has($body, 'content')) {
                $content = trim((string) $body['content']);
                if ($content !== '') {
                    $comment->content = $content;
                }
            }
            if ($canModerate && Arr::has($body, 'status')) {
                $st = (string) $body['status'];
                if (in_array($st, [Comment::STATUS_PUBLISHED, Comment::STATUS_PENDING, Comment::STATUS_HIDDEN], true)) {
                    $comment->status = $st;
                }
            }
            $comment->save();
            $comment->load('user');

            return new JsonResponse([
                'data' => ArticleSerializerHelper::comment($comment),
            ]);
        }

        return new JsonResponse(['error' => 'Desteklenmeyen istek.'], 405);
    }
}
