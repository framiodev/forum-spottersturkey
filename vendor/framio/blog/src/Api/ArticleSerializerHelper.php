<?php

namespace Framio\Blog\Api;

use Framio\Blog\Model\Article;
use Framio\Blog\Model\Category;
use Framio\Blog\Model\Comment;
use Framio\Blog\Model\Template;

class ArticleSerializerHelper
{
    public static function category(Category $cat, ?int $articleCount = null): array
    {
        $data = [
            'id' => (int) $cat->id,
            'parentId' => $cat->parent_id ? (int) $cat->parent_id : null,
            'name' => $cat->name,
            'slug' => $cat->slug,
            'description' => $cat->description,
            'color' => $cat->color ?: '#e74c3c',
            'icon' => $cat->icon,
            'sortOrder' => (int) $cat->sort_order,
            'isActive' => (bool) $cat->is_active,
            'metaTitle' => $cat->meta_title,
            'metaDescription' => $cat->meta_description,
        ];

        if ($articleCount !== null) {
            $data['articleCount'] = $articleCount;
        }

        return $data;
    }

    public static function article(Article $article, bool $includeContent = false): array
    {
        $author = $article->relationLoaded('author') ? $article->author : null;
        $category = $article->relationLoaded('category') ? $article->category : null;
        $tags = $article->relationLoaded('tags') ? $article->tags : collect();

        $data = [
            'id' => (int) $article->id,
            'authorId' => (int) $article->author_id,
            'categoryId' => $article->category_id ? (int) $article->category_id : null,
            'title' => $article->title,
            'slug' => $article->slug,
            'subtitle' => $article->subtitle,
            'summary' => $article->summary,
            'featuredImage' => $article->featured_image,
            'featuredImageAlt' => $article->featured_image_alt,
            'featuredImageCaption' => $article->featured_image_caption,
            'articleType' => $article->article_type ?: 'haber',
            'status' => $article->status,
            'isFeatured' => (bool) $article->is_featured,
            'isBreaking' => (bool) $article->is_breaking,
            'allowComments' => (bool) $article->allow_comments,
            'readingTimeMinutes' => (int) ($article->reading_time_minutes ?: 1),
            'viewsCount' => (int) $article->views_count,
            'metaTitle' => $article->meta_title,
            'metaDescription' => $article->meta_description,
            'focusKeyword' => $article->focus_keyword,
            'canonicalUrl' => $article->canonical_url,
            'publishedAt' => $article->published_at?->toIso8601String(),
            'createdAt' => $article->created_at?->toIso8601String(),
            'updatedAt' => $article->updated_at?->toIso8601String(),
            'author' => $author ? [
                'id' => (int) $author->id,
                'username' => $author->username,
                'displayName' => $author->display_name ?? $author->username,
                'avatarUrl' => $author->avatar_url,
            ] : null,
            'category' => $category ? self::category($category) : null,
            'tags' => $tags->map(fn ($t) => [
                'id' => (int) $t->id,
                'name' => $t->name,
                'slug' => $t->slug,
            ])->values()->all(),
        ];

        if ($includeContent) {
            $data['contentMarkdown'] = $article->content_markdown;
            $data['contentHtml'] = $article->content_html;
        }

        return $data;
    }

    public static function comment(Comment $comment): array
    {
        $user = $comment->relationLoaded('user') ? $comment->user : null;

        return [
            'id' => (int) $comment->id,
            'articleId' => (int) $comment->article_id,
            'userId' => (int) $comment->user_id,
            'parentId' => $comment->parent_id ? (int) $comment->parent_id : null,
            'content' => $comment->content,
            'status' => $comment->status,
            'createdAt' => $comment->created_at?->toIso8601String(),
            'updatedAt' => $comment->updated_at?->toIso8601String(),
            'user' => $user ? [
                'id' => (int) $user->id,
                'username' => $user->username,
                'displayName' => $user->display_name ?? $user->username,
                'avatarUrl' => $user->avatar_url,
            ] : null,
        ];
    }

    public static function template(Template $tpl): array
    {
        return [
            'id' => (int) $tpl->id,
            'name' => $tpl->name,
            'articleType' => $tpl->article_type,
            'description' => $tpl->description,
            'defaultContentMarkdown' => $tpl->default_content_markdown,
            'isActive' => (bool) $tpl->is_active,
        ];
    }
}
