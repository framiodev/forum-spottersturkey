<?php

namespace Framio\Blog\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\Blog\Service\ArticleFormatter;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class PreviewMarkdownController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $body = is_array($request->getParsedBody()) ? $request->getParsedBody() : [];
        $markdown = (string) Arr::get($body, 'markdown', '');

        return new JsonResponse([
            'html' => ArticleFormatter::toHtml($markdown),
            'readingTimeMinutes' => ArticleFormatter::estimateReadingTime($markdown),
        ]);
    }
}
