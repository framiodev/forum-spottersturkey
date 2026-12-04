<?php

namespace Framio\Blog;

use Flarum\Api\Resource;
use Flarum\Extend;
use Flarum\Http\Middleware\ResolveRoute;
use FoF\Blog\Middleware\RedirectTrailingSlash;
use Framio\Blog\Api\CmsForumFields;
use Framio\Blog\Api\Controller\ArticleDeleteController;
use Framio\Blog\Api\Controller\ArticleIndexController;
use Framio\Blog\Api\Controller\ArticleSaveController;
use Framio\Blog\Api\Controller\ArticleShowController;
use Framio\Blog\Api\Controller\CategoryController;
use Framio\Blog\Api\Controller\CommentController;
use Framio\Blog\Api\Controller\PreviewMarkdownController;
use Framio\Blog\Api\Controller\TemplateController;
use Framio\Blog\Api\Controller\UploadBlogImageController;
use Framio\Blog\Console\PublishScheduledArticlesCommand;
use Framio\Blog\Content\BlogArticleContent;
use Framio\Blog\Content\BlogComposeContent;
use Framio\Blog\Content\BlogOverviewContent;
use Framio\Blog\Controller\BlogNewsSitemapController;
use Framio\Blog\Controller\BlogRssController;
use Framio\Blog\Controller\BlogSitemapController;

return [
    (new Extend\Middleware('forum'))
        ->insertBefore(ResolveRoute::class, RedirectTrailingSlash::class),

    // Independent Blog / News CMS Frontend Routes
    (new Extend\Frontend('forum'))
        ->js(__DIR__.'/js/dist/forum.js')
        ->jsDirectory(__DIR__.'/js/dist/forum')
        ->css(__DIR__.'/less/Forum.less')
        ->route('/blog', 'framio-blog.overview', BlogOverviewContent::class)
        ->route('/blog/compose', 'framio-blog.compose', BlogComposeContent::class)
        ->route('/blog/category/{category}', 'framio-blog.category', BlogOverviewContent::class)
        ->route('/blog/{slug}/edit', 'framio-blog.edit', BlogComposeContent::class)
        ->route('/blog/{slug}', 'framio-blog.article', BlogArticleContent::class),

    // SEO Sitemaps & RSS Feed
    (new Extend\Routes('forum'))
        ->get('/blog/sitemap.xml', 'framio-blog.sitemap', BlogSitemapController::class)
        ->get('/blog/news-sitemap.xml', 'framio-blog.news-sitemap', BlogNewsSitemapController::class)
        ->get('/blog/rss.xml', 'framio-blog.rss', BlogRssController::class),

    (new Extend\Frontend('admin'))
        ->js(__DIR__.'/js/dist/admin.js')
        ->jsDirectory(__DIR__.'/js/dist/admin')
        ->css(__DIR__.'/less/Admin.less'),

    // Independent CMS REST API
    (new Extend\Routes('api'))
        ->get('/blog/articles', 'framio-blog.api.articles.index', ArticleIndexController::class)
        ->post('/blog/articles', 'framio-blog.api.articles.create', ArticleSaveController::class)
        ->get('/blog/articles/{slugOrId}', 'framio-blog.api.articles.show', ArticleShowController::class)
        ->patch('/blog/articles/{id}', 'framio-blog.api.articles.update', ArticleSaveController::class)
        ->delete('/blog/articles/{id}', 'framio-blog.api.articles.delete', ArticleDeleteController::class)

        ->get('/blog/categories', 'framio-blog.api.categories.index', CategoryController::class)
        ->post('/blog/categories', 'framio-blog.api.categories.create', CategoryController::class)
        ->patch('/blog/categories/{id}', 'framio-blog.api.categories.update', CategoryController::class)
        ->delete('/blog/categories/{id}', 'framio-blog.api.categories.delete', CategoryController::class)

        ->get('/blog/articles/{articleId}/comments', 'framio-blog.api.comments.index', CommentController::class)
        ->post('/blog/articles/{articleId}/comments', 'framio-blog.api.comments.create', CommentController::class)
        ->patch('/blog/comments/{id}', 'framio-blog.api.comments.update', CommentController::class)
        ->delete('/blog/comments/{id}', 'framio-blog.api.comments.delete', CommentController::class)

        ->get('/blog/templates', 'framio-blog.api.templates.index', TemplateController::class)
        ->post('/blog/templates', 'framio-blog.api.templates.create', TemplateController::class)
        ->patch('/blog/templates/{id}', 'framio-blog.api.templates.update', TemplateController::class)
        ->delete('/blog/templates/{id}', 'framio-blog.api.templates.delete', TemplateController::class)

        ->post('/blog/upload-image', 'framio-blog.api.upload-image', UploadBlogImageController::class)
        ->post('/blog/preview', 'framio-blog.api.preview', PreviewMarkdownController::class),

    new Extend\Locales(__DIR__.'/locale'),

    (new Extend\Settings())
        ->default('framio_blog_title', 'Haberler & Blog')
        ->default('framio_blog_description', 'Güncel haberler, incelemeler, rehberler ve özel dosyalar.')
        ->default('framio_blog_featured_count', 4)
        ->default('framio_blog_add_sidebar_nav', true)
        ->default('framio_blog_moderate_comments', false)
        ->default('framio_blog_default_image', '')
        ->serializeToForum('framioBlogTitle', 'framio_blog_title', 'strval')
        ->serializeToForum('framioBlogDescription', 'framio_blog_description', 'strval')
        ->serializeToForum('framioBlogFeaturedCount', 'framio_blog_featured_count', 'intval')
        ->serializeToForum('framioBlogAddSidebarNav', 'framio_blog_add_sidebar_nav', 'boolval')
        ->serializeToForum('framioBlogDefaultImage', 'framio_blog_default_image', 'strval'),

    (new Extend\ApiResource(Resource\ForumResource::class))
        ->fields(CmsForumFields::class),

    (new Extend\Console())
        ->command(PublishScheduledArticlesCommand::class),
];
