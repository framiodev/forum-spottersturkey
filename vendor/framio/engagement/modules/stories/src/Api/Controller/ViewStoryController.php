<?php

namespace Framio\Engagement\Stories\Api\Controller;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Framio\Engagement\Stories\Model\Story;
use Framio\Engagement\Stories\Model\StoryView;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class ViewStoryController implements RequestHandlerInterface
{
    private const ALLOWED_REACTIONS = ['🔥', '👏', '❤️', '😍', '🚌', '✈️', '🚆'];

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        if ($actor->isGuest()) {
            return new JsonResponse(['ok' => true]);
        }

        $id = (int) Arr::get($request->getQueryParams(), 'id');
        $story = Story::find($id);
        if (!$story) {
            return new JsonResponse(['error' => 'Hikaye bulunamadı.'], 404);
        }

        $body = (array) $request->getParsedBody();
        $reaction = isset($body['reaction']) ? trim((string) $body['reaction']) : null;
        if ($reaction !== null && !in_array($reaction, self::ALLOWED_REACTIONS, true)) {
            $reaction = null;
        }

        $view = StoryView::query()
            ->where('story_id', $story->id)
            ->where('user_id', $actor->id)
            ->first();

        if (!$view) {
            $view = new StoryView();
            $view->story_id = $story->id;
            $view->user_id = $actor->id;
            $view->viewed_at = Carbon::now();
        }

        if (array_key_exists('reaction', $body)) {
            $view->reaction = $reaction;
        }

        $view->save();

        return new JsonResponse([
            'ok' => true,
            'reaction' => $view->reaction,
            'viewCount' => $story->views()->count(),
        ]);
    }
}
