<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\UploadExif\Ai\AutoPin;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Panel → Pin onayı.
 * GET  /api/framio-media/pins                → onay bekleyen fotoğraflar, yere göre
 * POST /api/framio-media/pins {ids, approve, place?}
 */
class PhotoPinsController implements RequestHandlerInterface
{
    public function __construct(protected AutoPin $pins, protected ConnectionInterface $db)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        RequestUtil::getActor($request)->assertAdmin();
        if (!$this->pins->ready()) return new JsonResponse(['groups' => [], 'done' => 0]);

        if ($request->getMethod() === 'POST') {
            $b = (array) $request->getParsedBody();
            $ids = array_slice(array_filter(array_map('intval', (array) Arr::get($b, 'ids', []))), 0, 500);
            $n = $this->pins->decide($ids, (bool) Arr::get($b, 'approve'), Arr::get($b, 'place') ? strip_tags((string) Arr::get($b, 'place')) : null);

            return new JsonResponse(['changed' => $n, 'skipped' => count($ids) - $n]);
        }

        $rows = $this->db->table(AutoPin::TABLE . ' as p')->leftJoin('framio_media_images as i', 'i.id', '=', 'p.image_id')
            ->where('p.status', 'pending')->orderBy('p.place')->orderByDesc('p.score')->limit(600)
            ->get(['p.id', 'p.place', 'p.reason', 'p.post_id', 'i.thumb_path', 'p.image_url']);
        $groups = [];
        foreach ($rows as $r) {
            $groups[$r->place] ??= ['place' => $r->place, 'items' => []];
            $groups[$r->place]['items'][] = ['id' => $r->id, 'image' => $r->thumb_path ?: $r->image_url, 'post' => $r->post_id, 'reason' => $r->reason];
        }

        return new JsonResponse(['groups' => array_values($groups), 'done' => $this->db->table(AutoPin::TABLE)->where('status', 'done')->count()]);
    }
}
