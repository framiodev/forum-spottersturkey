<?php

namespace Framio\Engagement\Stories\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\Engagement\Stories\Model\Story;
use Framio\Engagement\Stories\Service\StoryStorageService;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class DeleteStoryController implements RequestHandlerInterface
{
    public function __construct(
        protected StoryStorageService $storage
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $id = (int) Arr::get($request->getQueryParams(), 'id');
        $story = Story::find($id);

        if (!$story) {
            return new JsonResponse(['error' => 'Hikaye bulunamadı.'], 404);
        }

        $isOwner = $story->user_id === $actor->id;
        $isMod = $actor->isAdmin() || $actor->can('framio-stories.moderate');

        if (!$isOwner && !$isMod) {
            return new JsonResponse(['error' => 'Bu hikayeyi silme yetkiniz yok.'], 403);
        }

        $this->storage->delete($story->storage_object);
        $story->delete();

        return new JsonResponse(['deleted' => true]);
    }
}
