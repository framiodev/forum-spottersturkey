<?php

namespace Framio\Blog\Controller;

use Flarum\Http\UrlGenerator;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\Blog\Model\Article;
use Laminas\Diactoros\Response;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class BlogRssController implements RequestHandlerInterface
{
    public function __construct(
        protected UrlGenerator $url,
        protected SettingsRepositoryInterface $settings
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $baseUrl = rtrim($this->url->to('forum')->base(), '/');
        $siteTitle = (string) $this->settings->get('forum_title', 'Forum');
        $blogTitle = (string) $this->settings->get('framio_blog_title', $siteTitle.' Haberler & Blog');
        $blogDesc = (string) $this->settings->get('framio_blog_description', $siteTitle.' güncel haberler ve makaleler.');

        $articles = Article::query()
            ->with(['author', 'category'])
            ->publiclyVisible()
            ->orderByDesc('published_at')
            ->limit(30)
            ->get();

        $esc = fn (string $v) => htmlspecialchars($v, ENT_XML1, 'UTF-8');

        $xml = ['<?xml version="1.0" encoding="UTF-8"?>'];
        $xml[] = '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">';
        $xml[] = '<channel>';
        $xml[] = '  <title>'.$esc($blogTitle).'</title>';
        $xml[] = '  <link>'.$esc($baseUrl.'/blog').'</link>';
        $xml[] = '  <description>'.$esc($blogDesc).'</description>';
        $xml[] = '  <language>tr</language>';
        $xml[] = '  <atom:link href="'.$esc($baseUrl.'/blog/rss.xml').'" rel="self" type="application/rss+xml" />';

        foreach ($articles as $article) {
            $link = $baseUrl.'/blog/'.$article->slug;
            $desc = $article->summary ?: mb_substr(strip_tags((string) $article->content_html), 0, 240);
            $pubDate = ($article->published_at ?? $article->created_at)?->toRssString() ?? '';

            $xml[] = '  <item>';
            $xml[] = '    <title>'.$esc($article->title).'</title>';
            $xml[] = '    <link>'.$esc($link).'</link>';
            $xml[] = '    <guid isPermaLink="true">'.$esc($link).'</guid>';
            if ($pubDate !== '') {
                $xml[] = '    <pubDate>'.$esc($pubDate).'</pubDate>';
            }
            if ($article->category) {
                $xml[] = '    <category>'.$esc($article->category->name).'</category>';
            }
            $xml[] = '    <description>'.$esc($desc).'</description>';
            $xml[] = '  </item>';
        }

        $xml[] = '</channel>';
        $xml[] = '</rss>';

        $response = new Response();
        $response->getBody()->write(implode("\n", $xml));

        return $response->withHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    }
}
