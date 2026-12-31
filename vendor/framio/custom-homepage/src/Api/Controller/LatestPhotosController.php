<?php

namespace Framio\CustomHomepage\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Post\CommentPost;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * GET /api/framio/latest-photos?users=1,2 | ?tags=3,16 | ?discussions=5,9 | ?posts=1875
 * Üyelerin, kategorilerin, konuların son fotoğrafları ya da mesajların ilk fotoğrafı; bakanın görebildiği mesajlardan.
 * Üyelerde toplam fotoğraf sayısı da gelir.
 */
class LatestPhotosController implements RequestHandlerInterface
{
    private const MAX_IDS = 24;
    private const PER_ID = 3;

    public function __construct(protected ConnectionInterface $db)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $params = $request->getQueryParams();
        $users = $this->ids(Arr::get($params, 'users'));
        $kind = 'users';
        $ids = $users;
        foreach (['tags', 'discussions', 'posts'] as $k) {
            if (!$ids && $ids = $this->ids(Arr::get($params, $k))) $kind = $k;
        }

        $picked = [];
        foreach ($ids as $id) {
            $query = CommentPost::whereVisibleTo($actor)
                ->where('posts.type', 'comment')
                ->whereNull('posts.hidden_at')
                ->where('posts.content', 'like', '%-IMAGE %');
            if ($kind !== 'tags') {
                $query->where(['users' => 'posts.user_id', 'discussions' => 'posts.discussion_id', 'posts' => 'posts.id'][$kind], $id);
            } else {
                $query->whereIn('posts.discussion_id', $this->db->table('discussion_tag')->select('discussion_id')->where('tag_id', $id));
            }

            $picked[$id] = [];
            foreach ($query->orderByDesc('posts.id')->limit($users ? self::PER_ID : 1)->get(['posts.id', 'posts.number', 'posts.discussion_id', 'posts.content']) as $post) {
                if (preg_match('/<[A-Z][A-Z0-9_-]*IMAGE\b[^>]*?\sid="(\d+)"/', (string) $post->getRawOriginal('content'), $m)) {
                    $picked[$id][] = ['image' => (int) $m[1], 'discussion' => $post->discussion_id, 'number' => $post->number];
                }
            }
        }

        $images = $this->images(array_column(array_merge(...array_values($picked) ?: [[]]), 'image'));
        $counts = $users ? $this->counts($users) : [];

        $out = [];
        foreach ($picked as $id => $list) {
            $photos = [];
            foreach ($list as $p) {
                if ($img = $images[$p['image']] ?? null) {
                    $photos[] = $img + ['discussion' => $p['discussion'], 'number' => $p['number']];
                }
            }
            $out[$id] = ['photos' => $photos, 'count' => $counts[$id] ?? 0];
        }

        return new JsonResponse(['data' => (object) $out]);
    }

    /** @return int[] */
    private function ids(mixed $value): array
    {
        $ids = array_filter(array_map('intval', explode(',', is_string($value) ? $value : '')), fn ($id) => $id > 0);

        return array_slice(array_values(array_unique($ids)), 0, self::MAX_IDS);
    }

    private function images(array $ids): array
    {
        if (!$ids || !self::hasTable($this->db)) {
            return [];
        }
        $out = [];
        foreach ($this->db->table('framio_media_images')->whereIn('id', $ids)->get(['id', 'path', 'thumb_path', 'width', 'height']) as $row) {
            $out[$row->id] = ['src' => $row->thumb_path ?: $row->path, 'ratio' => $row->width && $row->height ? round($row->width / $row->height, 4) : null];
        }

        return $out;
    }

    private function counts(array $users): array
    {
        if (!self::hasTable($this->db)) {
            return [];
        }

        return $this->db->table('framio_media_images')->whereIn('user_id', $users)->groupBy('user_id')
            ->selectRaw('user_id, count(*) as total')->pluck('total', 'user_id')->map(fn ($n) => (int) $n)->all();
    }

    public static function hasTable(ConnectionInterface $db): bool
    {
        static $has = null;

        return $has ??= $db->getSchemaBuilder()->hasTable('framio_media_images');
    }
}
