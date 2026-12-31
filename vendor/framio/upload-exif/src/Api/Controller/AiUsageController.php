<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\UploadExif\Ai\AiUsage;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** Panel → Yapay zekâ: GET /api/framio-media/ai-usage, son yedi günün kullanımı */
class AiUsageController implements RequestHandlerInterface
{
    public function __construct(protected AiUsage $usage)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        RequestUtil::getActor($request)->assertAdmin();

        return new JsonResponse(['today' => $this->usage->today(), 'limit' => $this->usage->limit(), 'days' => $this->usage->days(), 'models' => $this->usage->models()]);
    }
}
