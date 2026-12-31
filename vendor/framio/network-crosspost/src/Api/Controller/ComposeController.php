<?php

namespace Framio\NetworkCrosspost\Api\Controller;

use Flarum\Discussion\Discussion;
use Flarum\Http\RequestUtil;
use Flarum\Post\CommentPost;
use Framio\NetworkCrosspost\Services\PostComposer;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Aktarma penceresinin ihtiyaç duyduğu içerik: fotoğraflar (imzasız asıllarıyla), künyeleri,
 * müzik/konum/çekim bilgileri ve kalan metin.
 */
class ComposeController implements RequestHandlerInterface
{
    public function __construct(protected ConnectionInterface $db)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        if (!$actor->isAdmin() && !$actor->hasPermission('discussion.crosspost')) {
            return new JsonResponse(['error' => 'Bu içeriği ağa aktarma yetkiniz yok.'], 403);
        }

        $params = $request->getQueryParams();
        $post = null;
        if ($postId = (int) Arr::get($params, 'post_id', 0)) {
            $post = CommentPost::whereVisibleTo($actor)->find($postId);
        } elseif ($discussionId = (int) Arr::get($params, 'discussion_id', 0)) {
            $discussion = Discussion::whereVisibleTo($actor)->find($discussionId);
            $post = $discussion
                ? CommentPost::whereVisibleTo($actor)->where('discussion_id', $discussion->id)->orderBy('number')->first()
                : null;
        }
        if (!$post) {
            return new JsonResponse(['error' => 'Aktarılacak gönderi bulunamadı.'], 404);
        }

        $parts = PostComposer::parts((string) $post->content);
        $ids = [];
        foreach ($parts as $part) {
            foreach ($part['images'] ?? [] as $img) {
                if ($img['id']) $ids[] = $img['id'];
            }
        }

        $rows = [];
        if ($ids) {
            foreach (['framio_media_images', 'spotter_images'] as $table) {
                try {
                    $rows = $this->db->table($table)->whereIn('id', $ids)->get()->keyBy('id')->all();
                } catch (\Throwable $e) {
                    $rows = [];
                }
                if ($rows) break;
            }
        }

        foreach ($parts as &$part) {
            foreach ($part['images'] ?? [] as $i => $img) {
                $row = $rows[$img['id']] ?? null;
                $exif = json_decode((string) ($row->exif_data ?? ''), true);
                $music = json_decode((string) ($row->music_data ?? ''), true);
                $part['images'][$i] = [
                    'id' => $img['id'],
                    'tag_url' => $img['url'],
                    'url' => ($row->path ?? '') ?: $img['url'],
                    'thumb' => ($row->thumb_path ?? '') ?: $img['url'],
                    'original' => ($row->original_path ?? '') ?: null,
                    'width' => (int) ($row->width ?? 0),
                    'height' => (int) ($row->height ?? 0),
                    'exif' => is_array($exif) ? $exif : [],
                    'music' => is_array($music) && $music ? $music : null,
                    'location' => ($row->location_name ?? '') ?: '',
                ];
            }
        }
        unset($part);

        return new JsonResponse([
            'post_id' => $post->id,
            'title' => $post->discussion->title,
            'author' => $post->user?->username ?? '',
            'parts' => $parts,
        ]);
    }
}
