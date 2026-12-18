<?php

namespace Framio\SocialShare\Api\Controller\Planner;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\Planner\CandidateScanner;
use Illuminate\Database\ConnectionInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * GET   /framio/social-planner/candidates?target=showcase|feed&status=new&limit=30
 * PATCH /framio/social-planner/candidates/{id}  { showcase_flag?, status?: dismissed|new, note? }
 */
class CandidatesController implements RequestHandlerInterface
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected CandidateScanner $scanner
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        PlannerAccess::assert(RequestUtil::getActor($request), $this->settings);

        return $request->getMethod() === 'PATCH'
            ? $this->update($request)
            : $this->list($request);
    }

    protected function list(ServerRequestInterface $request): ResponseInterface
    {
        $q = $request->getQueryParams();
        $builder = $this->db->table('framio_social_candidates');
        if (!empty($q['discussion_id'])) {
            // Konu sayfasındaki "vitrin adayı" rozeti için: durum/hedef filtresi uygulanmaz
            $rows = $builder->where('discussion_id', (int) $q['discussion_id'])->get();
            return new JsonResponse(['data' => $rows->values()->all()]);
        }
        $builder->where('status', $q['status'] ?? 'new')
            ->orderBy('score', 'desc')
            ->orderBy('id', 'desc')
            ->limit(min(100, max(1, (int) ($q['limit'] ?? 30))));

        $search = trim((string) ($q['q'] ?? ''));
        if ($search !== '') {
            $like = '%' . addcslashes($search, '%_') . '%';
            $builder->where(function ($w) use ($like) {
                $w->where('title', 'like', $like)
                  ->orWhere('company', 'like', $like)
                  ->orWhere('plate', 'like', $like)
                  ->orWhere('model', 'like', $like);
            });
        } elseif (!empty($q['target'])) {
            $builder->where('target', $q['target']);
        } else {
            $builder->where('target', '!=', 'skip');
        }

        $rows = $builder->get()->map(function ($r) {
            $r->images = json_decode((string) $r->images, true) ?: [];
            $r->story_signals = json_decode((string) $r->story_signals, true) ?: [];
            $r->score_breakdown = json_decode((string) $r->score_breakdown, true) ?: [];
            return $r;
        });

        return new JsonResponse(['data' => $rows->values()->all()]);
    }

    protected function update(ServerRequestInterface $request): ResponseInterface
    {
        $id = (int) ($request->getAttribute('routeParameters')['id'] ?? 0);
        $body = (array) $request->getParsedBody();
        $data = ['updated_at' => Carbon::now()];

        if (array_key_exists('showcase_flag', $body)) $data['showcase_flag'] = (bool) $body['showcase_flag'];
        if (in_array($body['status'] ?? null, ['new', 'dismissed'], true)) $data['status'] = $body['status'];
        if (array_key_exists('note', $body)) $data['note'] = mb_substr((string) $body['note'], 0, 2000);

        $this->db->table('framio_social_candidates')->where('id', $id)->update($data);
        if (array_key_exists('showcase_flag', $data)) {
            $this->scanner->rescore($id); // vitrin işareti puanı ve hedef hesabı değiştirir
        }

        return new JsonResponse(['data' => $this->db->table('framio_social_candidates')->where('id', $id)->first()]);
    }
}
