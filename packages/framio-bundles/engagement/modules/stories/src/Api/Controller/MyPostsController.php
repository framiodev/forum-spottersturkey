<?php

namespace Framio\Engagement\Stories\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Post\CommentPost;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class MyPostsController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $posts = CommentPost::query()
            ->with('discussion')
            ->where('user_id', $actor->id)
            ->whereNull('hidden_at')
            ->orderBy('created_at', 'desc')
            ->limit(60)
            ->get();

        $items = [];
        foreach ($posts as $post) {
            if (!$post->discussion) {
                continue;
            }
            $content = (string) $post->content;
            $images = $this->extractImageUrls($content);
            if (empty($images)) {
                continue;
            }

            $items[] = [
                'postId' => $post->id,
                'discussionId' => $post->discussion_id,
                'discussionTitle' => $post->discussion->title,
                'createdAt' => $post->created_at ? $post->created_at->toIso8601String() : null,
                'images' => array_slice($images, 0, 6),
                'thumbnail' => $images[0],
            ];

            if (count($items) >= 24) {
                break;
            }
        }

        return new JsonResponse(['posts' => $items]);
    }

    /**
     * Flarum XML/Markdown içeriğinden görsel URL'lerini ayıklar.
     *
     * @return string[]
     */
    protected function extractImageUrls(string $content): array
    {
        $urls = [];

        // XML <IMG src="..."> veya <UPL-IMAGE-PREVIEW url="...">
        if (preg_match_all('/(?:src|url)="([^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/i', $content, $m)) {
            foreach ($m[1] as $u) {
                $urls[] = html_entity_decode($u, ENT_QUOTES, 'UTF-8');
            }
        }

        // Düz https://... görsel linkleri
        if (preg_match_all('#https?://[^\s"\'<>]+\.(?:jpg|jpeg|png|webp)(?:\?[^\s"\'<>]*)?#i', $content, $m2)) {
            foreach ($m2[0] as $u) {
                $urls[] = html_entity_decode($u, ENT_QUOTES, 'UTF-8');
            }
        }

        return array_values(array_unique($urls));
    }
}
