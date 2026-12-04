<?php

namespace Framio\Blog\Content;

use Flarum\Frontend\Document;
use Flarum\Http\UrlGenerator;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\Blog\Model\Category;
use Illuminate\Support\Arr;
use Psr\Http\Message\ServerRequestInterface;

class BlogOverviewContent
{
    public function __construct(
        protected SettingsRepositoryInterface $settings,
        protected UrlGenerator $url
    ) {
    }

    public function __invoke(Document $document, ServerRequestInterface $request): void
    {
        $baseUrl = rtrim($this->url->to('forum')->base(), '/');
        $siteTitle = (string) $this->settings->get('forum_title', 'Forum');
        $blogTitle = (string) $this->settings->get('framio_blog_title', 'Haberler & Blog');
        $blogDesc = (string) $this->settings->get('framio_blog_description', $siteTitle.' güncel haberler, incelemeler ve özel dosyalar.');

        $categorySlug = Arr::get($request->getQueryParams(), 'category');
        $canonical = $baseUrl.'/blog';
        $title = $blogTitle;
        $description = $blogDesc;

        if ($categorySlug) {
            $category = Category::where('slug', $categorySlug)->first();
            if ($category) {
                $title = $category->meta_title ?: ($category->name.' — '.$blogTitle);
                $description = $category->meta_description ?: ($category->description ?: $blogDesc);
                $canonical = $baseUrl.'/blog/category/'.$category->slug;
            }
        }

        $document->title = $title;
        $document->meta['description'] = $description;
        $document->canonicalUrl = $canonical;
        $document->head[] = '<meta property="og:type" content="website" />';
        $document->head[] = '<meta property="og:title" content="'.htmlspecialchars($title, ENT_QUOTES, 'UTF-8').'" />';
        $document->head[] = '<meta property="og:description" content="'.htmlspecialchars($description, ENT_QUOTES, 'UTF-8').'" />';
        $document->head[] = '<meta property="og:url" content="'.htmlspecialchars($canonical, ENT_QUOTES, 'UTF-8').'" />';
        $document->head[] = '<link rel="alternate" type="application/rss+xml" title="'.htmlspecialchars($blogTitle, ENT_QUOTES, 'UTF-8').' RSS" href="'.$baseUrl.'/blog/rss.xml" />';
    }
}
