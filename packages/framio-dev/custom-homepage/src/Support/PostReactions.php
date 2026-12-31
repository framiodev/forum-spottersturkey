<?php

namespace Framio\CustomHomepage\Support;

use Flarum\Http\SlugManager;
use Flarum\Post\Post;
use Flarum\User\User;
use Illuminate\Database\ConnectionInterface;
use Psr\Http\Message\ServerRequestInterface;

/**
 * Mesajın beğenileri ve ifadeleri tek yerde (yeni tasarımdaki tek "Beğen" düğmesi).
 *
 * Kayıtlar iki ayrı tabloda durur: beğeni flarum/likes, diğerleri ifadeler. Bir üye ikisini de bırakmışsa bir kez, ifadesiyle
 * sayılır. İfade bırakanların adları yalnız "ifadeleri görebilir" izni olana gider; beğenenler zaten herkese açıktır.
 */
class PostReactions
{
    /** Satırda adı yazılan en çok üye */
    private const NAMES = 3;

    /** @var array<int, array{members: array<int, int>, guests: array<int, int>}> mesaj → üye → ifade; mesaj → ifade → ziyaretçi sayısı */
    private static array $posts = [];
    private static ?array $tables = null;
    private static ?int $like = null;

    public function __construct(protected ConnectionInterface $db, protected SlugManager $slugs)
    {
    }

    public static function forget(int $postId): void
    {
        unset(self::$posts[$postId]);
    }

    /** @param int[] $ids Bir sayfanın bütün mesajları birkaç sorguda hazırlanır */
    public function load(array $ids): void
    {
        $ids = array_values(array_diff(array_unique(array_map('intval', $ids)), array_keys(self::$posts)));
        if (!$ids) return;
        foreach ($ids as $id) self::$posts[$id] = ['members' => [], 'guests' => []];

        if ($this->has('post_likes')) {
            foreach ($this->db->table('post_likes')->whereIn('post_id', $ids)->orderByDesc('created_at')->get(['post_id', 'user_id']) as $r) {
                self::$posts[$r->post_id]['members'][(int) $r->user_id] = $this->likeId();
            }
        }
        if ($this->has('post_reactions')) {
            foreach ($this->db->table('post_reactions')->whereIn('post_id', $ids)->whereNotNull('reaction_id')->orderByDesc('id')->get(['post_id', 'user_id', 'reaction_id']) as $r) {
                if ($r->user_id) self::$posts[$r->post_id]['members'][(int) $r->user_id] = (int) $r->reaction_id;
            }
        }
        if ($this->has('post_anonymous_reactions')) {
            $rows = $this->db->table('post_anonymous_reactions')->whereIn('post_id', $ids)->whereNotNull('reaction_id')
                ->selectRaw('post_id, reaction_id, count(*) as n')->groupBy('post_id', 'reaction_id')->get();
            foreach ($rows as $r) self::$posts[$r->post_id]['guests'][(int) $r->reaction_id] = (int) $r->n;
        }
    }

    /**
     * @return array{like:int, total:int, counts:array<int, array{0:int, 1:int}>, mine:?int, names:array<int, array{name:string, slug:string}>, all:bool}
     */
    public function summary(Post $post, User $actor): array
    {
        $this->load([$post->id]);
        ['members' => $members, 'guests' => $guests] = self::$posts[$post->id];

        $counts = $guests;
        foreach ($members as $reaction) $counts[$reaction] = ($counts[$reaction] ?? 0) + 1;
        arsort($counts);

        $all = $this->canSee($post, $actor);
        $named = array_filter($members, fn ($reaction, $id) => $id !== (int) $actor->id && ($all || $reaction === $this->likeId()), ARRAY_FILTER_USE_BOTH);
        $users = $named ? User::query()->whereIn('id', array_slice(array_keys($named), 0, self::NAMES))->get()->keyBy('id') : collect();
        $names = [];
        foreach (array_keys($named) as $id) {
            if ($user = $users->get($id)) $names[] = ['name' => $user->display_name, 'slug' => $this->slugs->forResource(User::class)->toSlug($user)];
        }

        return [
            'like' => $this->likeId(),
            'total' => array_sum($counts),
            'counts' => array_map(fn ($id, $n) => [$id, $n], array_keys($counts), $counts),
            'mine' => $actor->isGuest() ? null : ($members[$actor->id] ?? null),
            'names' => $names,
            'all' => $all,
        ];
    }

    /** Pencerede bütün liste: [{ name, slug, avatar, reaction }], ziyaretçiler sayı olarak */
    public function people(Post $post, User $actor): array
    {
        $this->load([$post->id]);
        ['members' => $members, 'guests' => $guests] = self::$posts[$post->id];
        $all = $this->canSee($post, $actor);
        $shown = array_filter($members, fn ($reaction) => $all || $reaction === $this->likeId());
        $users = User::query()->whereIn('id', array_slice(array_keys($shown), 0, 300))->get()->keyBy('id');

        $people = [];
        foreach ($shown as $id => $reaction) {
            if (!$user = $users->get($id)) continue;
            $people[] = ['name' => $user->display_name, 'slug' => $this->slugs->forResource(User::class)->toSlug($user), 'avatar' => $user->avatar_url, 'reaction' => $reaction];
        }

        return ['people' => $people, 'others' => count($members) - count($people) + array_sum($guests)];
    }

    /** Akış: hazır belgedeki mesajlara "Beğen" düğmesinin bilgileri (tartışma sayfasında çekirdeğin kendi alanları) */
    public function decorate(array $document, User $actor, ServerRequestInterface $request): array
    {
        $ids = array_map(fn ($row) => (int) $row['id'], $document['data']);
        $posts = Post::query()->whereIn('id', $ids)->with('discussion.tags')->get()->keyBy('id');
        $this->load($ids);

        $resolver = '\\Framio\\Engagement\\Reactions\\ReactionCountResolver';
        $resolver = $this->has('post_reactions') && class_exists($resolver) ? resolve($resolver) : null;
        if ($resolver) $resolver->load($ids, $actor, $request);

        foreach ($document['data'] as &$row) {
            if (!$post = $posts->get((int) $row['id'])) continue;
            $row['attributes'] += [
                'framioReactions' => $this->summary($post, $actor),
                'canLike' => $this->has('post_likes') && $actor->can('like', $post),
                'canReact' => $resolver && $actor->can('react', $post),
                'userReaction' => $resolver ? $resolver->userReactionFor($post->id, $actor, $request) : null,
            ];
        }
        unset($row);

        return $document;
    }

    private function canSee(Post $post, User $actor): bool
    {
        return $post->discussion !== null && $actor->can('canSeeReactions', $post->discussion);
    }

    /** İfadelerdeki 👍'nin kimliği; beğeniler onunla gösterilir. Kapalıysa 0. */
    private function likeId(): int
    {
        return self::$like ??= $this->has('reactions') ? (int) $this->db->table('reactions')->where('identifier', 'thumbsup')->value('id') : 0;
    }

    private function has(string $table): bool
    {
        self::$tables ??= array_combine(
            $names = ['post_likes', 'post_reactions', 'post_anonymous_reactions', 'reactions'],
            array_map(fn ($t) => $this->db->getSchemaBuilder()->hasTable($t), $names)
        );

        return self::$tables[$table];
    }
}
