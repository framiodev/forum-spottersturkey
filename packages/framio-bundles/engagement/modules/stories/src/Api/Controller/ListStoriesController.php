<?php

namespace Framio\Engagement\Stories\Api\Controller;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Framio\Engagement\Stories\Model\Story;
use Framio\Engagement\Stories\Model\StoryView;
use Framio\Engagement\Stories\Service\StorySchema;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class ListStoriesController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        StorySchema::ensureTables();
        $actor = RequestUtil::getActor($request);
        $now = Carbon::now();

        $stories = Story::query()
            ->with(['user', 'discussion', 'post'])
            ->withCount('views')
            ->where('expires_at', '>', $now)
            ->orderBy('created_at', 'asc')
            ->get();

        $storyIds = $stories->pluck('id')->all();

        $myViews = [];
        if (!$actor->isGuest() && !empty($storyIds)) {
            $rows = StoryView::query()
                ->where('user_id', $actor->id)
                ->whereIn('story_id', $storyIds)
                ->get();
            foreach ($rows as $row) {
                $myViews[$row->story_id] = [
                    'viewed' => true,
                    'reaction' => $row->reaction,
                ];
            }
        }

        $isMod = !$actor->isGuest() && ($actor->isAdmin() || $actor->can('framio-stories.moderate'));

        $grouped = [];
        foreach ($stories as $story) {
            if (!$story->user) {
                continue;
            }
            $uid = $story->user_id;
            if (!isset($grouped[$uid])) {
                $grouped[$uid] = [
                    'user' => [
                        'id' => $story->user->id,
                        'username' => $story->user->username,
                        'displayName' => $story->user->display_name,
                        'avatarUrl' => $story->user->avatar_url,
                    ],
                    'hasUnviewed' => false,
                    'latestAt' => $story->created_at ? $story->created_at->toIso8601String() : null,
                    'stories' => [],
                ];
            }

            $viewedByMe = isset($myViews[$story->id]);
            if (!$viewedByMe) {
                $grouped[$uid]['hasUnviewed'] = true;
            }
            if ($story->created_at) {
                $iso = $story->created_at->toIso8601String();
                if (!$grouped[$uid]['latestAt'] || $iso > $grouped[$uid]['latestAt']) {
                    $grouped[$uid]['latestAt'] = $iso;
                }
            }

            $grouped[$uid]['stories'][] = [
                'id' => $story->id,
                'imageUrl' => $story->image_url,
                'caption' => $story->caption,
                'postId' => $story->post_id,
                'photoUrl' => $this->photoOf($story),
                'discussionId' => $story->discussion_id,
                'discussionTitle' => $story->discussion ? $story->discussion->title : null,
                'discussionSlug' => $story->discussion ? ($story->discussion->id . '-' . $story->discussion->slug) : null,
                'createdAt' => $story->created_at ? $story->created_at->toIso8601String() : null,
                'expiresAt' => $story->expires_at ? $story->expires_at->toIso8601String() : null,
                'viewCount' => (int) ($story->views_count ?? 0),
                'viewedByMe' => $viewedByMe,
                'myReaction' => $myViews[$story->id]['reaction'] ?? null,
                'canDelete' => $isMod || (!$actor->isGuest() && $actor->id === $story->user_id),
            ];
        }

        // Sıralama: Kendi hikayesi en başa, sonra izlenmeyenler, sonra en yeni
        $actorId = $actor->isGuest() ? null : $actor->id;
        $list = array_values($grouped);
        usort($list, function ($a, $b) use ($actorId) {
            $aIsMe = $actorId && $a['user']['id'] === $actorId;
            $bIsMe = $actorId && $b['user']['id'] === $actorId;
            if ($aIsMe !== $bIsMe) {
                return $aIsMe ? -1 : 1;
            }
            if ($a['hasUnviewed'] !== $b['hasUnviewed']) {
                return $a['hasUnviewed'] ? -1 : 1;
            }
            return strcmp((string) $b['latestAt'], (string) $a['latestAt']);
        });

        return new JsonResponse([
            'groups' => $list,
            'canCreate' => !$actor->isGuest() && ($actor->isAdmin() || $actor->can('framio-stories.create') || true),
        ]);
    }

    /** Hikâyenin geldiği gönderinin ilk fotoğrafı (izleme ekranındaki konu satırı için) */
    private function photoOf(Story $story): ?string
    {
        $xml = $story->post ? (string) $story->post->getRawOriginal('content') : '';

        return preg_match('/<[A-Z][A-Z0-9_-]*IMAGE\b[^>]*?\surl="(https?:[^"]+)"/', $xml, $m) ? html_entity_decode($m[1]) : null;
    }
}
