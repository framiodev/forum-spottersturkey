<?php

namespace Framio\Blog\Content;

use Flarum\Frontend\Document;
use Flarum\Http\UrlGenerator;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\Blog\Model\Article;
use Illuminate\Support\Arr;
use Psr\Http\Message\ServerRequestInterface;

class BlogArticleContent
{
    public function __construct(
        protected SettingsRepositoryInterface $settings,
        protected UrlGenerator $url
    ) {
    }

    public function __invoke(Document $document, ServerRequestInterface $request): void
    {
        $slug = (string) Arr::get($request->getQueryParams(), 'slug', '');
        $article = Article::query()
            ->with(['author', 'category', 'tags'])
            ->where('slug', $slug)
            ->first();

        if (!$article || !$article->isPubliclyVisible()) {
            $document->title = 'Makale Bulunamadı';

            return;
        }

        $baseUrl = rtrim($this->url->to('forum')->base(), '/');
        $siteTitle = (string) $this->settings->get('forum_title', 'Forum');
        $blogTitle = (string) $this->settings->get('framio_blog_title', 'Haberler & Blog');

        $title = $article->meta_title ?: $article->title;
        $description = $article->meta_description
            ?: ($article->summary ?: mb_substr(strip_tags((string) $article->content_html), 0, 160));
        $canonical = $article->canonical_url ?: ($baseUrl.'/blog/'.$article->slug);
        $image = $article->featured_image ?: '';
        if ($image !== '' && str_starts_with($image, '/')) {
            $image = $baseUrl.$image;
        }

        $document->title = $title;
        $document->meta['description'] = $description;
        $document->canonicalUrl = $canonical;

        $esc = fn (string $v) => htmlspecialchars($v, ENT_QUOTES, 'UTF-8');

        $document->head[] = '<meta property="og:type" content="article" />';
        $document->head[] = '<meta property="og:title" content="'.$esc($title).'" />';
        $document->head[] = '<meta property="og:description" content="'.$esc($description).'" />';
        $document->head[] = '<meta property="og:url" content="'.$esc($canonical).'" />';
        if ($image !== '') {
            $document->head[] = '<meta property="og:image" content="'.$esc($image).'" />';
            $document->head[] = '<meta name="twitter:card" content="summary_large_image" />';
            $document->head[] = '<meta name="twitter:image" content="'.$esc($image).'" />';
        } else {
            $document->head[] = '<meta name="twitter:card" content="summary" />';
        }
        $document->head[] = '<meta name="twitter:title" content="'.$esc($title).'" />';
        $document->head[] = '<meta name="twitter:description" content="'.$esc($description).'" />';

        if ($article->published_at) {
            $document->head[] = '<meta property="article:published_time" content="'.$esc($article->published_at->toIso8601String()).'" />';
        }
        if ($article->updated_at) {
            $document->head[] = '<meta property="article:modified_time" content="'.$esc($article->updated_at->toIso8601String()).'" />';
        }
        if ($article->category) {
            $document->head[] = '<meta property="article:section" content="'.$esc($article->category->name).'" />';
        }

        // JSON-LD: NewsArticle / BlogPosting
        $schemaType = $article->article_type === 'haber' ? 'NewsArticle' : 'BlogPosting';
        $jsonLd = [
            '@context' => 'https://schema.org',
            '@type' => $schemaType,
            'headline' => $article->title,
            'description' => $description,
            'mainEntityOfPage' => [
                '@type' => 'WebPage',
                '@id' => $canonical,
            ],
            'datePublished' => ($article->published_at ?? $article->created_at)?->toIso8601String(),
            'dateModified' => $article->updated_at?->toIso8601String(),
            'author' => [
                '@type' => 'Person',
                'name' => $article->author?->display_name ?? $article->author?->username ?? $siteTitle,
            ],
            'publisher' => [
                '@type' => 'Organization',
                'name' => $siteTitle,
            ],
        ];
        if ($image !== '') {
            $jsonLd['image'] = [$image];
        }
        if ($article->category) {
            $jsonLd['articleSection'] = $article->category->name;
        }

        // BreadcrumbList
        $breadcrumbs = [
            '@context' => 'https://schema.org',
            '@type' => 'BreadcrumbList',
            'itemListElement' => [
                ['@type' => 'ListItem', 'position' => 1, 'name' => $siteTitle, 'item' => $baseUrl],
                ['@type' => 'ListItem', 'position' => 2, 'name' => $blogTitle, 'item' => $baseUrl.'/blog'],
            ],
        ];
        $pos = 3;
        if ($article->category) {
            $breadcrumbs['itemListElement'][] = [
                '@type' => 'ListItem',
                'position' => $pos++,
                'name' => $article->category->name,
                'item' => $baseUrl.'/blog/category/'.$article->category->slug,
            ];
        }
        $breadcrumbs['itemListElement'][] = [
            '@type' => 'ListItem',
            'position' => $pos,
            'name' => $article->title,
            'item' => $canonical,
        ];

        $document->head[] = '<script type="application/ld+json">'.json_encode($jsonLd, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES).'</script>';
        $document->head[] = '<script type="application/ld+json">'.json_encode($breadcrumbs, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES).'</script>';
    }
}
