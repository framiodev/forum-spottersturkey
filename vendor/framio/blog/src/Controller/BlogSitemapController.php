<?php

namespace Framio\Blog\Controller;

use Flarum\Http\UrlGenerator;
use Framio\Blog\Model\Article;
use Framio\Blog\Model\Category;
use Laminas\Diactoros\Response;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class BlogSitemapController implements RequestHandlerInterface
{
    public function __construct(protected UrlGenerator $url)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $baseUrl = rtrim($this->url->to('forum')->base(), '/');
        $xml = ['<?xml version="1.0" encoding="UTF-8"?>'];
        $xml[] = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';

        $xml[] = '<url><loc>'.htmlspecialchars($baseUrl.'/blog', ENT_XML1, 'UTF-8').'</loc><changefreq>daily</changefreq><priority>0.9</priority></url>';

        foreach (Category::where('is_active', true)->orderBy('sort_order')->get() as $cat) {
            $loc = htmlspecialchars($baseUrl.'/blog/category/'.$cat->slug, ENT_XML1, 'UTF-8');
            $xml[] = "<url><loc>{$loc}</loc><changefreq>daily</changefreq><priority>0.7</priority></url>";
        }

        $articles = Article::query()
            ->publiclyVisible()
            ->orderByDesc('published_at')
            ->limit(2000)
            ->get();

        foreach ($articles as $article) {
            $loc = htmlspecialchars($baseUrl.'/blog/'.$article->slug, ENT_XML1, 'UTF-8');
            $lastmod = ($article->updated_at ?? $article->published_at)?->toAtomString();
            $lastmodTag = $lastmod ? "<lastmod>{$lastmod}</lastmod>" : '';
            $xml[] = "<url><loc>{$loc}</loc>{$lastmodTag}<changefreq>weekly</changefreq><priority>0.8</priority></url>";
        }

        $xml[] = '</urlset>';

        $response = new Response();
        $response->getBody()->write(implode("\n", $xml));

        return $response->withHeader('Content-Type', 'application/xml; charset=utf-8');
    }
}
