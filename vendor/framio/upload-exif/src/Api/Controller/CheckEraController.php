<?php

namespace Framio\UploadExif\Api\Controller;

use Carbon\Carbon;
use Flarum\Discussion\Discussion;
use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\User;
use Framio\UploadExif\Assistant\Era;
use Illuminate\Database\ConnectionInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Manuel fotoğraf yüklemede EXIF çekim yılı ile aktif başlığın Güncel/Arşiv uyumunu denetler
 * ve kullanıcıya doğru Arşiv başlığını seçtirmek için öneri + alternatif listesi döner.
 */
class CheckEraController implements RequestHandlerInterface
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected Era $era
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        if ($this->settings->get('framio-upload-exif.era_guard_enabled', '1') === '0') {
            return new JsonResponse(['mismatch' => false]);
        }

        if (!$this->era->enabled()) {
            return new JsonResponse(['mismatch' => false]);
        }

        $params = $request->getQueryParams();
        $search = trim((string) ($params['q'] ?? ''));

        // Modal içi canlı arşiv başlığı araması
        if ($search !== '') {
            return new JsonResponse([
                'results' => $this->searchArchiveDiscussions($actor, $search, 20),
            ]);
        }

        $discussionId = (int) ($params['discussion_id'] ?? 0);
        $year = (int) ($params['year'] ?? 0);
        $nowYear = (int) Carbon::now()->format('Y');

        if ($discussionId <= 0 || $year < 1950 || $year > $nowYear + 1) {
            return new JsonResponse(['mismatch' => false]);
        }

        $wantEra = $this->era->forYear($year);
        $currentEra = $this->era->ofDiscussion($discussionId);

        // Yalnızca Güncel bir başlığa Arşiv yılına ait fotoğraf yüklenirken uyar
        if ($currentEra !== Era::CURRENT || $wantEra !== Era::ARCHIVE) {
            return new JsonResponse(['mismatch' => false]);
        }

        $current = Discussion::whereVisibleTo($actor)->find($discussionId);
        if (!$current) {
            return new JsonResponse(['mismatch' => false]);
        }

        $suggestedId = $this->era->counterpart($discussionId, Era::ARCHIVE);
        $suggested = $suggestedId ? $this->describeDiscussion($suggestedId, $actor) : null;

        // Aynı bölümdeki (veya eşleşen Arşiv üst etiketindeki) başlıklar; yoksa sitedeki popüler Arşiv başlıkları
        $sectionArchiveTags = $this->era->archiveTagIdsForDiscussion($discussionId);
        $alternatives = $this->listArchiveDiscussionsByTags($actor, $sectionArchiveTags, 30, $discussionId);
        if (empty($alternatives)) {
            $alternatives = $this->listArchiveDiscussionsByTags($actor, $this->era->allArchiveTagIds(), 25, $discussionId);
        }

        // Önerilen başlığı listenin en başına sabitle ve işaretle
        $merged = [];
        $seen = [];
        if ($suggested) {
            $suggested['recommended'] = true;
            $merged[] = $suggested;
            $seen[$suggested['id']] = true;
        }
        foreach ($alternatives as $item) {
            if (isset($seen[$item['id']])) continue;
            $item['recommended'] = false;
            $merged[] = $item;
            $seen[$item['id']] = true;
        }

        return new JsonResponse([
            'mismatch' => true,
            'photo_year' => $year,
            'current_year' => $nowYear,
            'min_current_year' => $nowYear - 1,
            'current_discussion' => [
                'id' => (int) $current->id,
                'title' => (string) $current->title,
                'slug' => (string) $current->slug,
            ],
            'suggested' => $suggested,
            'alternatives' => $merged,
        ]);
    }

    protected function describeDiscussion(int $discussionId, User $actor): ?array
    {
        $d = Discussion::whereVisibleTo($actor)->find($discussionId);
        if (!$d || $d->is_locked || $d->hidden_at) return null;
        if (!$actor->can('reply', $d)) return null;

        return [
            'id' => (int) $d->id,
            'title' => (string) $d->title,
            'slug' => (string) $d->slug,
            'url' => '/d/' . $d->id . '-' . $d->slug,
            'tags' => $this->era->discussionTagNames((int) $d->id),
        ];
    }

    protected function listArchiveDiscussionsByTags(User $actor, array $tagIds, int $limit, int $excludeId = 0): array
    {
        if (empty($tagIds)) return [];

        $ids = $this->db->table('discussions')
            ->join('discussion_tag', 'discussion_tag.discussion_id', '=', 'discussions.id')
            ->whereIn('discussion_tag.tag_id', $tagIds)
            ->whereNull('discussions.hidden_at')
            ->where('discussions.is_locked', false)
            ->when($excludeId > 0, fn ($q) => $q->where('discussions.id', '!=', $excludeId))
            ->orderByDesc('discussions.comment_count')
            ->distinct()
            ->limit($limit * 2)
            ->pluck('discussions.id')
            ->all();

        $out = [];
        foreach ($ids as $id) {
            $desc = $this->describeDiscussion((int) $id, $actor);
            if ($desc) {
                $out[] = $desc;
                if (count($out) >= $limit) break;
            }
        }

        return $out;
    }

    protected function searchArchiveDiscussions(User $actor, string $query, int $limit): array
    {
        $archiveTags = $this->era->allArchiveTagIds();
        if (empty($archiveTags)) return [];

        $ids = $this->db->table('discussions')
            ->join('discussion_tag', 'discussion_tag.discussion_id', '=', 'discussions.id')
            ->whereIn('discussion_tag.tag_id', $archiveTags)
            ->whereNull('discussions.hidden_at')
            ->where('discussions.is_locked', false)
            ->where('discussions.title', 'like', '%' . $query . '%')
            ->orderByDesc('discussions.comment_count')
            ->distinct()
            ->limit($limit * 2)
            ->pluck('discussions.id')
            ->all();

        $out = [];
        foreach ($ids as $id) {
            $desc = $this->describeDiscussion((int) $id, $actor);
            if ($desc) {
                $desc['recommended'] = false;
                $out[] = $desc;
                if (count($out) >= $limit) break;
            }
        }

        return $out;
    }
}
