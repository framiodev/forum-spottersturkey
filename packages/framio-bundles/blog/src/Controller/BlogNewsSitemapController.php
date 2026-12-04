<?php

namespace Framio\Blog\Controller;

use Carbon\Carbon;
use Flarum\Http\UrlGenerator;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\Blog\Model\Article;
use Laminas\Diactoros\Response;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class BlogNewsSitemapController implements RequestHandlerInterface
{
    public function __construct(
        protected UrlGenerator $url,
        protected SettingsRepositoryInterface $settings
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $baseUrl = rtrim($this->url->to('forum')->base(), '/');
        $siteTitle = htmlspecialchars((string) $this->settings->get('forum_title', 'Forum'), ENT_XML1, 'UTF-8');

        $articles = Article::query()
            ->publiclyVisible()
            ->where('published_at', '>=', Carbon::now()->subHours(48))
            ->orderByDesc('published_at')
            ->limit(1000)
            ->get();

        $xml = ['<?xml version="1.0" encoding="UTF-8"?>'];
        $xml[] = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">';

        foreach ($articles as $article) {
            $loc = htmlspecialchars($baseUrl.'/blog/'.$article->slug, ENT_XML1, 'UTF-8');
            $title = htmlspecialchars($article->title, ENT_XML1, 'UTF-8');
            $pubDate = ($article->published_at ?? $article->created_at)?->toAtomString() ?? Carbon::now()->toAtomString();

            $xml[] = "<url>";
            $xml[] = "  <loc>{$loc}</loc>";
            $xml[] = "  <news:news>";
            $xml[] = "    <news:publication><news:name>{$siteTitle}</news:name><news:language>tr</news:language></news:publication>";
            $xml[] = "    <news:publication_date>{$pubDate}</news:publication_date>";
            $xml[] = "    <news:title>{$title}</news:title>";
            $xml[] = "  </news:news>";
            $xml[] = "</url>";
        }

        $xml[] = '</urlset>';

        $response = new Response();
        $response->getBody()->write(implode("\n", $xml));

        return $response->withHeader('Content-Type', 'application/xml; charset=utf-8');
    }
}
