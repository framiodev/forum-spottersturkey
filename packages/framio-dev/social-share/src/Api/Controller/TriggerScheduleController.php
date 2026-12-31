<?php

namespace Framio\SocialShare\Api\Controller;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Framio\SocialShare\Command\ProcessQueueCommand;
use Carbon\Carbon;

class TriggerScheduleController implements RequestHandlerInterface
{
    public function __construct(protected ProcessQueueCommand $queue)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        set_time_limit(300);

        $queryParams = $request->getQueryParams();
        if (!isset($queryParams['key']) || $queryParams['key'] !== 'GizliSifreFramio123') {
            return new JsonResponse(['error' => 'Yetkisiz Giris'], 401);
        }

        // Komutla aynı yol: üyelerin kendi hesapları ve Sosyal Yönetim taslakları da burada paylaşılır
        $lines = $this->queue->publishDue();
        $now = Carbon::now('Europe/Istanbul')->toDateTimeString();

        return new JsonResponse($lines
            ? ['status' => 'calisti', 'server_time' => $now, 'processed' => count($lines), 'log' => $lines]
            : ['status' => 'Bekleyen gonderi yok', 'server_time' => $now]);
    }
}
