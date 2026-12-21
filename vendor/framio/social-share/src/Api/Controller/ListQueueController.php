<?php

namespace Framio\SocialShare\Api\Controller;

use Flarum\Http\RequestUtil;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Illuminate\Database\ConnectionInterface;

class ListQueueController implements RequestHandlerInterface
{
    protected $db;

    public function __construct(ConnectionInterface $db)
    {
        $this->db = $db;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertAdmin();

        $queue = $this->db->table('framio_social_queue as q')
            ->leftJoin('users as u', 'u.id', '=', 'q.user_id')
            ->select([
                'q.*',
                'u.username as owner_username',
                'u.avatar_url as owner_avatar_url',
            ])
            ->orderBy('q.created_at', 'desc')
            ->limit(100)
            ->get();

        $formatted = $queue->map(function ($item) {
            $payload = json_decode((string) $item->payload, true);
            if (is_array($payload)) {
                unset($payload['userToken'], $payload['access_token'], $payload['token']);
                $item->payload = (object) $payload;
            } else {
                $item->payload = null;
            }
            $item->owner_username = $item->owner_username ?? ('#' . ($item->user_id ?? '0'));
            return $item;
        });

        return new JsonResponse($formatted->values()->all());
    }
}