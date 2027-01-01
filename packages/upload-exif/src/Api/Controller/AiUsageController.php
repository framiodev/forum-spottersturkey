<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\UploadExif\Ai\AiUsage;
use Framio\UploadExif\Ai\VisionAnalyzer;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** Panel → Yapay zekâ: GET /api/framio-media/ai-usage, son yedi günün kullanımı */
class AiUsageController implements RequestHandlerInterface
{
    public function __construct(protected AiUsage $usage, protected VisionAnalyzer $vision)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        RequestUtil::getActor($request)->assertAdmin();

        $used = $this->usage->todayBySource();
        $rows = $this->vision->backups();
        $names = array_column($rows, 'name', 'source');
        $models = array_map(fn ($m) => ['project' => $m['source'] === 'site' ? '' : ($names[$m['source']] ?? 'Kaldırılan yedek')] + array_diff_key($m, ['source' => 1]), $this->usage->models());
        $backups = array_map(fn ($r) => ['i' => $r['i'], 'today' => $used[$r['source']] ?? 0, 'limit' => $r['limit']], $rows);

        return new JsonResponse(['today' => $this->usage->today(), 'limit' => $this->usage->limit(), 'backups' => $backups, 'days' => $this->usage->days(), 'models' => $models]);
    }
}
