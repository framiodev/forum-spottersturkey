<?php

namespace Framio\Engagement\Stories\Api\Controller;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Flarum\Post\Post;
use Framio\Engagement\Stories\Model\Story;
use Framio\Engagement\Stories\Service\StorySchema;
use Framio\Engagement\Stories\Service\StoryStorageService;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class CreateStoryController implements RequestHandlerInterface
{
    public function __construct(
        protected StoryStorageService $storage
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        StorySchema::ensureTables();
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $uploadedFiles = $request->getUploadedFiles();
        $file = $uploadedFiles['image'] ?? null;

        if (!$file || $file->getError() !== UPLOAD_ERR_OK) {
            return new JsonResponse(['error' => 'Geçerli bir hikaye görseli yüklenemedi.'], 422);
        }

        if ($file->getSize() > 12 * 1024 * 1024) {
            return new JsonResponse(['error' => 'Görsel boyutu en fazla 12 MB olabilir.'], 422);
        }

        $body = (array) $request->getParsedBody();
        $caption = isset($body['caption']) ? trim((string) $body['caption']) : null;
        if ($caption !== null) {
            $caption = mb_substr($caption, 0, 280);
            if ($caption === '') {
                $caption = null;
            }
        }

        $postId = isset($body['post_id']) && is_numeric($body['post_id']) ? (int) $body['post_id'] : null;
        $discussionId = null;

        if ($postId) {
            $post = Post::find($postId);
            if ($post) {
                $discussionId = $post->discussion_id;
            } else {
                $postId = null;
            }
        }

        try {
            $uploaded = $this->storage->upload($file, $actor->id);
        } catch (\Throwable $e) {
            return new JsonResponse(['error' => 'Görsel buluta yüklenemedi: ' . $e->getMessage()], 500);
        }

        try {
            $story = new Story();
            $story->user_id = $actor->id;
            $story->post_id = $postId;
            $story->discussion_id = $discussionId;
            $story->image_url = $uploaded['url'];
            $story->storage_object = $uploaded['object'];
            $story->caption = $caption;
            $story->expires_at = Carbon::now()->addHours(24);
            $story->save();
        } catch (\Throwable $e) {
            return new JsonResponse(['error' => 'Hikaye veritabanına kaydedilemedi: ' . $e->getMessage()], 500);
        }

        return new JsonResponse([
            'id' => $story->id,
            'imageUrl' => $story->image_url,
            'caption' => $story->caption,
            'postId' => $story->post_id,
            'discussionId' => $story->discussion_id,
            'expiresAt' => $story->expires_at->toIso8601String(),
        ], 201);
    }
}
