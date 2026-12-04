<?php

namespace Framio\Blog\Api\Controller;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Framio\Blog\Api\ArticleSerializerHelper;
use Framio\Blog\Model\Article;
use Framio\Blog\Model\Tag;
use Framio\Blog\Service\ArticleFormatter;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class ArticleSaveController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $canManage = $actor->hasPermission('framio-blog.approve') || $actor->isAdmin();
        $canWrite = $actor->hasPermission('framio-blog.write') || $canManage;
        $canPublish = $actor->hasPermission('framio-blog.publish') || $canManage;

        if (!$canWrite) {
            return new JsonResponse(['error' => 'Makale yazma yetkiniz bulunmuyor.'], 403);
        }

        $body = $request->getParsedBody();
        if (!is_array($body)) {
            $body = [];
        }

        $id = Arr::get($request->getQueryParams(), 'id');
        if ($id) {
            $article = Article::find((int) $id);
            if (!$article) {
                return new JsonResponse(['error' => 'Makale bulunamadı.'], 404);
            }
            if (!$canManage && (int) $article->author_id !== (int) $actor->id) {
                return new JsonResponse(['error' => 'Bu makaleyi düzenleme yetkiniz yok.'], 403);
            }
        } else {
            $article = new Article();
            $article->author_id = (int) $actor->id;
        }

        $title = trim((string) Arr::get($body, 'title', $article->title ?? ''));
        if ($title === '') {
            return new JsonResponse(['error' => 'Makale başlığı zorunludur.'], 422);
        }

        $markdown = (string) Arr::get($body, 'contentMarkdown', $article->content_markdown ?? '');
        if (trim($markdown) === '') {
            return new JsonResponse(['error' => 'Makale içeriği boş olamaz.'], 422);
        }

        $article->title = $title;
        $article->subtitle = Arr::get($body, 'subtitle', $article->subtitle);
        $article->summary = Arr::get($body, 'summary', $article->summary);
        $article->content_markdown = $markdown;
        $article->content_html = ArticleFormatter::toHtml($markdown);
        $article->reading_time_minutes = ArticleFormatter::estimateReadingTime($markdown);

        // Unique slug generation
        $requestedSlug = trim((string) Arr::get($body, 'slug', ''));
        $baseSlug = $requestedSlug !== ''
            ? ArticleFormatter::slugify($requestedSlug)
            : ($article->exists && $article->slug ? $article->slug : ArticleFormatter::slugify($title));

        $slug = $baseSlug;
        $suffix = 2;
        while (
            Article::query()
                ->where('slug', $slug)
                ->when($article->exists, fn ($q) => $q->where('id', '!=', $article->id))
                ->exists()
        ) {
            $slug = $baseSlug.'-'.$suffix;
            $suffix++;
        }
        $article->slug = $slug;

        if (Arr::has($body, 'categoryId')) {
            $catId = Arr::get($body, 'categoryId');
            $article->category_id = $catId ? (int) $catId : null;
        }

        $type = (string) Arr::get($body, 'articleType', $article->article_type ?: 'haber');
        $article->article_type = in_array($type, Article::VALID_TYPES, true) ? $type : 'haber';

        $article->featured_image = Arr::get($body, 'featuredImage', $article->featured_image);
        $article->featured_image_alt = Arr::get($body, 'featuredImageAlt', $article->featured_image_alt);
        $article->featured_image_caption = Arr::get($body, 'featuredImageCaption', $article->featured_image_caption);
        $article->allow_comments = (bool) Arr::get($body, 'allowComments', $article->exists ? $article->allow_comments : true);

        if ($canManage) {
            $article->is_featured = (bool) Arr::get($body, 'isFeatured', $article->is_featured ?? false);
            $article->is_breaking = (bool) Arr::get($body, 'isBreaking', $article->is_breaking ?? false);
        }

        // SEO fields
        $article->meta_title = Arr::get($body, 'metaTitle', $article->meta_title);
        $article->meta_description = Arr::get($body, 'metaDescription', $article->meta_description);
        $article->focus_keyword = Arr::get($body, 'focusKeyword', $article->focus_keyword);
        $article->canonical_url = Arr::get($body, 'canonicalUrl', $article->canonical_url);

        // Status & Scheduling
        $requestedStatus = (string) Arr::get($body, 'status', $article->status ?: Article::STATUS_DRAFT);
        if (!in_array($requestedStatus, Article::VALID_STATUSES, true)) {
            $requestedStatus = Article::STATUS_DRAFT;
        }

        if (!$canPublish && in_array($requestedStatus, [Article::STATUS_PUBLISHED, Article::STATUS_SCHEDULED], true)) {
            $requestedStatus = Article::STATUS_PENDING;
        }

        $article->status = $requestedStatus;

        $publishedAtInput = Arr::get($body, 'publishedAt');
        if ($requestedStatus === Article::STATUS_SCHEDULED && $publishedAtInput) {
            $article->published_at = Carbon::parse($publishedAtInput);
        } elseif ($requestedStatus === Article::STATUS_PUBLISHED) {
            $article->published_at = $publishedAtInput
                ? Carbon::parse($publishedAtInput)
                : ($article->published_at ?? Carbon::now());
        } elseif ($publishedAtInput) {
            $article->published_at = Carbon::parse($publishedAtInput);
        }

        $article->save();

        // Sync article tags (array of tag names)
        if (Arr::has($body, 'tags') && is_array($body['tags'])) {
            $tagIds = [];
            foreach ($body['tags'] as $tagName) {
                $cleanName = trim((string) $tagName);
                if ($cleanName === '') {
                    continue;
                }
                $tagSlug = ArticleFormatter::slugify($cleanName);
                $tag = Tag::firstOrCreate(['slug' => $tagSlug], ['name' => $cleanName]);
                $tagIds[] = $tag->id;
            }
            $article->tags()->sync(array_unique($tagIds));
        }

        $article->load(['author', 'category', 'tags']);

        return new JsonResponse([
            'data' => ArticleSerializerHelper::article($article, true),
        ], $id ? 200 : 201);
    }
}
