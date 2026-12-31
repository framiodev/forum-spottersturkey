<?php

namespace Framio\CustomHomepage\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\CustomHomepage\Support\InstagramFeed;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * GET  /api/framio/instagram          → ana sayfa panelinin gönderileri
 * GET  /api/framio/instagram/accounts → bağlı hesaplar (yalnızca yönetici)
 * POST /api/framio/instagram/accounts → gönderileri hemen yeniler (yalnızca yönetici)
 */
class InstagramController implements RequestHandlerInterface
{
    public function __construct(protected InstagramFeed $feed)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        if (!str_ends_with($request->getUri()->getPath(), '/accounts')) {
            return new JsonResponse(['accounts' => $this->feed->public()]);
        }

        RequestUtil::getActor($request)->assertAdmin();
        if ($request->getMethod() === 'POST') {
            $this->feed->sync(true);
        }

        return new JsonResponse(['accounts' => $this->feed->choices()]);
    }
}
