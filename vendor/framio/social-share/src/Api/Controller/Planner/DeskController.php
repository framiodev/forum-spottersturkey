<?php

namespace Framio\SocialShare\Api\Controller\Planner;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\Planner\ActionEngine;
use Framio\SocialShare\Services\Planner\ContentTypeClassifier;
use Framio\SocialShare\Services\Planner\GraphClient;
use Framio\SocialShare\Services\Planner\HeatmapService;
use Framio\SocialShare\Services\Planner\InboxService;
use Framio\SocialShare\Services\Planner\InsightsCollector;
use Framio\SocialShare\Services\Planner\ReferenceAnalyzer;
use Framio\SocialShare\Services\Planner\ReferenceImages;
use Framio\SocialShare\Services\Planner\ReportService;
use Framio\SocialShare\Services\Planner\CandidateScanner;
use Framio\SocialShare\Services\Planner\VehicleIntelService;
use Framio\SocialShare\Services\Planner\GrowthAdvisorService;
use Illuminate\Database\ConnectionInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * GET|POST /framio/social-planner/desk/{section}
 * section: summary | recommendations | insights | calendar | inbox | references | reports | settings | run
 */
class DeskController implements RequestHandlerInterface
{
    const SETTINGS = [
        'planner_users', 'planner_showcase_ig_id', 'planner_feed_ig_id', 'planner_report_emails',
        'planner_brand_accounts', 'planner_weights',
    ];

    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected GraphClient $graph,
        protected HeatmapService $heatmap
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        PlannerAccess::assert($actor, $this->settings);

        $section = (string) ($request->getAttribute('routeParameters')['section'] ?? 'summary');
        $post = $request->getMethod() === 'POST';
        $body = (array) $request->getParsedBody();
        $q = $request->getQueryParams();

        try {
            $data = match ($section) {
                'summary' => $this->summary(),
                'recommendations' => $post ? $this->updateRecommendation($body) : $this->recommendations($q),
                'insights' => $this->insights($q),
                'post-comments' => $this->postComments($q, $body),
                'calendar' => $this->calendar($q),
                'inbox' => $post ? $this->inboxAction($body, (int) $actor->id) : $this->inbox($q),
                'references' => $post ? $this->referenceAction($body) : $this->references(),
                'reports' => $post ? resolve(ReportService::class)->build() : $this->reports(),
                'settings' => $post ? $this->saveSettings($body, $actor->isAdmin()) : $this->getSettings(),
                'intel' => resolve(VehicleIntelService::class)->lookup(
                    (int) ($body['candidate_id'] ?? $q['candidate_id'] ?? 0),
                    $body['plate'] ?? $q['plate'] ?? null,
                    $body['company'] ?? $q['company'] ?? null,
                    $body['model'] ?? $q['model'] ?? null,
                    $body['title'] ?? $q['title'] ?? null
                ),
                'advise' => resolve(GrowthAdvisorService::class)->advise(),
                'trends' => resolve(GrowthAdvisorService::class)->scanSectorTrends(),
                'ref-ideas' => resolve(GrowthAdvisorService::class)->adviseFromReferences(),
                'digest' => resolve(GrowthAdvisorService::class)->sendDigest((string) ($body['period'] ?? $q['period'] ?? 'daily')),
                'run' => $this->run((string) ($body['task'] ?? '')),
                default => throw new \InvalidArgumentException('Bilinmeyen bölüm'),
            };
            return new JsonResponse(['data' => $data]);
        } catch (\InvalidArgumentException $e) {
            return new JsonResponse(['error' => $e->getMessage()], 422);
        }
    }

    protected function roleAccounts(): array
    {
        return array_map(fn ($a) => ['ig_id' => $a['ig_id'], 'name' => $a['name'], 'role' => $a['role']], $this->graph->accounts());
    }

    protected function summary(): array
    {
        $accounts = [];
        foreach ($this->roleAccounts() as $a) {
            $last = $this->db->table('framio_social_account_daily')->where('account_key', $a['ig_id'])->orderBy('day', 'desc')->first();
            $prev = $this->db->table('framio_social_account_daily')->where('account_key', $a['ig_id'])
                ->where('day', '<=', Carbon::now()->subDays(30)->toDateString())->orderBy('day', 'desc')->first();
            $accounts[] = $a + [
                'followers' => (int) ($last->followers ?? 0),
                'followers_30d' => $prev ? (int) $last->followers - (int) $prev->followers : null,
                'best_slots' => $this->heatmap->bestSlots($a['ig_id'], 3),
            ];
        }
        return [
            'accounts' => $accounts,
            'weights' => resolve(\Framio\SocialShare\Services\Planner\PotentialScorer::class)->weights(),
            'counts' => [
                'candidates_showcase' => $this->db->table('framio_social_candidates')->where('status', 'new')->where('target', 'showcase')->count(),
                'candidates_feed' => $this->db->table('framio_social_candidates')->where('status', 'new')->where('target', 'feed')->count(),
                'drafts' => $this->db->table('framio_social_queue')->where(function ($w) {
                    $w->where('status', 'draft')->orWhere(function ($w2) {
                        $w2->where('status', '')->where('payload', 'like', '%"planner":%');
                    });
                })->count(),
                'scheduled' => $this->db->table('framio_social_queue')->where('status', 'pending')->count(),
                'recommendations' => $this->db->table('framio_social_recommendations')->where('status', 'new')->count(),
                'inbox' => $this->db->table('framio_social_inbox')->where('status', 'new')->whereIn('category', ['bilgi', 'soru', 'marka'])->count(),
            ],
            'today' => $this->db->table('framio_social_recommendations')->where('status', 'new')->where('type', 'gunun_onerisi')
                ->orderBy('id', 'desc')->limit(2)->get()->map(fn ($r) => $this->decode($r))->all(),
        ];
    }

    protected function recommendations(array $q): array
    {
        return $this->db->table('framio_social_recommendations')->where('status', $q['status'] ?? 'new')
            ->orderBy('priority', 'desc')->orderBy('id', 'desc')->limit(100)->get()->map(fn ($r) => $this->decode($r))->all();
    }

    protected function updateRecommendation(array $b): array
    {
        $status = in_array($b['status'] ?? '', ['done', 'dismissed', 'new'], true) ? $b['status'] : 'done';
        $this->db->table('framio_social_recommendations')->where('id', (int) ($b['id'] ?? 0))->update(['status' => $status, 'updated_at' => Carbon::now()]);
        return ['id' => (int) ($b['id'] ?? 0), 'status' => $status];
    }

    protected function insights(array $q): array
    {
        $acc = trim((string) ($q['account'] ?? ''));
        if ($acc === '') {
            $acc = (string) ($this->roleAccounts()[0]['ig_id'] ?? '');
        }
        $days = (int) ($q['days'] ?? 30);
        $mediaQ = $this->db->table('framio_social_media_insights')->where('account_key', $acc)->orderBy('posted_at', 'desc');
        if ($days > 0) {
            $days = min(3650, max(7, $days));
            $mediaQ->where('posted_at', '>=', Carbon::now()->subDays($days));
        }
        $media = $mediaQ->get();

        $photos = $this->forumPhotos($media);

        $byType = $media->groupBy('content_type')->map(fn ($g, $k) => [
            'type' => $k, 'label' => ContentTypeClassifier::label((string) $k), 'count' => count($g),
            'avg_reach' => (int) $g->avg('reach'), 'avg_saves' => round($g->avg('saves'), 1),
            'avg_comments' => round($g->avg('comments'), 1), 'avg_shares' => round($g->avg('shares'), 1),
        ])->values()->all();
        $byFormat = $media->groupBy('media_type')->map(fn ($g, $k) => [
            'format' => $k, 'count' => count($g), 'avg_reach' => (int) $g->avg('reach'), 'avg_saves' => round($g->avg('saves'), 1),
        ])->values()->all();

        $growthQ = $this->db->table('framio_social_account_daily')->where('account_key', $acc)->orderBy('day');
        if ($days > 0) {
            $growthQ->where('day', '>=', Carbon::now()->subDays($days)->toDateString());
        }
        $growth = $growthQ->get(['day', 'followers', 'reach'])->all();

        return [
            'account' => $acc,
            'denied' => InsightsCollector::isDenied($this->settings, $acc),
            'totals' => [
                'posts' => count($media), 'views' => (int) $media->sum('views'), 'reach' => (int) $media->sum('reach'), 'saves' => (int) $media->sum('saves'),
                'comments' => (int) $media->sum('comments'), 'shares' => (int) $media->sum('shares'), 'follows' => (int) $media->sum('follows'),
                'profile_visits' => (int) $media->sum('profile_visits'),
            ],
            'media' => $media->map(fn ($m) => [
                'photo' => $photos[$m->media_id] ?? null,
                'media_id' => $m->media_id, 'permalink' => $m->permalink, 'thumbnail' => $m->thumbnail, 'type' => $m->media_type,
                'content_type' => ContentTypeClassifier::label((string) $m->content_type),
                'title' => mb_substr(trim((string) strtok((string) $m->caption, "\n")), 0, 90),
                'caption' => (string) ($m->caption ?? ''),
                'posted_at' => $m->posted_at,
                'views' => (int) $m->views, 'reach' => (int) $m->reach, 'likes' => (int) $m->likes,
                'comments' => (int) $m->comments, 'saves' => (int) $m->saves, 'shares' => (int) $m->shares,
                'profile_visits' => (int) $m->profile_visits, 'follows' => (int) $m->follows,
                'reach_24h' => $m->reach_24h, 'saves_24h' => $m->saves_24h,
                'er' => $m->reach > 0 ? round((($m->likes + $m->comments + $m->saves + $m->shares) / $m->reach) * 100, 1) : 0,
                'from_desk' => (bool) $m->candidate_id,
            ])->all(),
            'by_type' => $byType,
            'by_format' => $byFormat,
            'growth' => $growth,
            'heatmap' => $this->heatmap->heatmap($acc),
            'accounts' => $this->roleAccounts(),
        ];
    }

    protected function postComments(array $q, array $b): array
    {
        $mediaId = trim((string) ($b['media_id'] ?? $q['media_id'] ?? ''));
        $accId = trim((string) ($b['account'] ?? $q['account'] ?? ''));
        if ($mediaId === '') return [];

        $acc = collect($this->graph->accounts())->firstWhere('ig_id', $accId) ?: ($this->graph->accounts()[0] ?? null);
        $live = [];
        if ($acc && !empty($acc['token'])) {
            $res = $this->graph->get($mediaId . '/comments', [
                'fields' => 'id,username,text,timestamp,like_count',
                'limit' => 50,
            ], $acc['token']);
            foreach ($res['data'] ?? [] as $c) {
                $live[] = [
                    'id' => $c['id'] ?? null,
                    'username' => $c['username'] ?? 'kullanici',
                    'text' => $c['text'] ?? '',
                    'likes' => (int) ($c['like_count'] ?? 0),
                    'posted_at' => $c['timestamp'] ?? null,
                ];
            }
        }
        if ($live) return $live;

        // API dönmezse gelen kutusundaki kayıtlı yorumları döndür
        return $this->db->table('framio_social_inbox')->where('media_id', $mediaId)
            ->orderBy('posted_at', 'desc')->limit(50)->get(['username', 'text', 'posted_at'])
            ->map(fn ($r) => ['username' => $r->username, 'text' => $r->text, 'likes' => 0, 'posted_at' => $r->posted_at])->all();
    }

    /**
     * Instagram'ın küçük görsel adresleri bir süre sonra geçersiz olur. Yedek olarak aynı aracın forumdaki fotoğrafı
     * döner: önce gönderinin hazırlandığı aday, yoksa metindeki plaka.
     *
     * @param iterable<object> $media media_id, candidate_id ve caption alanları olan satırlar
     * @return array<string, string> media_id → fotoğraf adresi
     */
    protected function forumPhotos(iterable $media): array
    {
        $byId = [];
        $byPlate = [];
        foreach ($media as $m) {
            if (!empty($m->candidate_id)) {
                $byId[$m->media_id] = (int) $m->candidate_id;
            } elseif ($plates = \Framio\SocialShare\Services\Planner\PlateExtractor::plates((string) $m->caption)) {
                $byPlate[$m->media_id] = $plates[0];
            }
        }
        if (!$byId && !$byPlate) return [];

        $ids = [];
        $plates = [];
        $rows = $this->db->table('framio_social_candidates')
            ->where(fn ($w) => $w->whereIn('id', array_values(array_unique($byId)))->orWhereIn('plate', array_values(array_unique($byPlate))))
            ->orderBy('score')->get(['id', 'plate', 'images']);
        foreach ($rows as $r) {
            $first = (json_decode((string) $r->images, true) ?: [])[0] ?? null;
            if (!is_string($first) || $first === '') continue;
            $ids[$r->id] = $first;
            if ($r->plate) $plates[$r->plate] = $first;
        }

        $out = [];
        foreach ($byId as $k => $id) if (isset($ids[$id])) $out[$k] = $ids[$id];
        foreach ($byPlate as $k => $plate) if (isset($plates[$plate])) $out[$k] = $plates[$plate];

        return $out;
    }

    /** `from` verilmezse son 7 gün ve sonrası; taslaklar her zaman gelir */
    protected function calendar(array $q = []): array
    {
        $from = Carbon::now()->subDays(7);
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($q['from'] ?? ''))) {
            $from = Carbon::parse($q['from'])->startOfDay();
        }
        $rows = $this->db->table('framio_social_queue')->whereIn('status', ['draft', 'pending', 'success', 'failed', ''])
            ->where(function ($w) use ($from) {
                $w->whereIn('status', ['draft', ''])->orWhereNull('scheduled_at')->orWhere('scheduled_at', '>=', $from);
            })->orderBy('scheduled_at')->limit(200)->get();
        return [
            'accounts' => $this->roleAccounts(),
            'items' => $rows->map(function ($r) {
                $p = json_decode((string) $r->payload, true) ?: [];
                $st = ($r->status === '' && !empty($p['planner'])) ? 'draft' : $r->status;
                return [
                    'id' => $r->id, 'status' => $st, 'scheduled_at' => $r->scheduled_at,
                    'platform' => $p['platform'] ?? null, 'ig_id' => $p['igId'] ?? ($p['target_id'] ?? null),
                    'target' => $p['planner']['target'] ?? null, 'post_id' => $p['planner']['post_id'] ?? null,
                    'message' => (string) ($p['message'] ?? ''),
                    'images' => array_slice((array) ($p['images'] ?? ($p['image_url'] ?? [])), 0, 10),
                    'from_desk' => !empty($p['planner']),
                ];
            })->all(),
        ];
    }

    protected function inbox(array $q): array
    {
        // Eski kuralla 'soru' olmuş etiketleri (ör. 'Setra / ?') anında 'diger' yap
        $this->db->table('framio_social_inbox')->where('status', 'new')->where('kind', 'mention')->where('category', 'soru')->update(['category' => 'diger']);

        $b = $this->db->table('framio_social_inbox')->where('status', $q['status'] ?? 'new');
        if (!empty($q['category'])) $b->where('category', $q['category']);
        $rows = $b->orderBy('posted_at', 'desc')->limit(150)->get();
        $ids = $rows->pluck('media_id')->filter()->unique()->values()->all();
        $own = $ids ? $this->db->table('framio_social_media_insights')->whereIn('media_id', $ids)
            ->get(['media_id', 'candidate_id', 'caption', 'thumbnail', 'views', 'likes'])->keyBy('media_id') : collect();
        $photos = $this->forumPhotos($own);
        return $rows->map(function ($r) use ($own, $photos) {
            $m = $own[$r->media_id] ?? null;
            $r->thumbnail = $m->thumbnail ?? null;
            $r->photo = $photos[$r->media_id] ?? null;
            $r->media_title = $m ? mb_substr(trim((string) strtok((string) $m->caption, "\n")), 0, 90) : null;
            $r->media_views = $m ? (int) $m->views : null;
            $r->media_likes = $m ? (int) $m->likes : null;
            return $r;
        })->all();
    }

    protected function inboxAction(array $b, int $userId): array
    {
        $id = (int) ($b['id'] ?? 0);
        $action = (string) ($b['action'] ?? '');
        if ($action === 'reply') {
            $msg = trim((string) ($b['message'] ?? ''));
            if ($msg === '') throw new \InvalidArgumentException('Yanıt boş olamaz.');
            return ['ok' => resolve(InboxService::class)->reply($id, $msg)];
        }
        if ($action === 'suggest_reply') {
            return $this->suggestInboxReply($id);
        }
        if ($action === 'find_discussion') {
            return $this->findMatchingDiscussions($id);
        }
        if ($action === 'forward') {
            return $this->forwardToForum($id, (int) ($b['discussion_id'] ?? 0), $userId);
        }
        if (in_array($action, ['archive', 'new'], true)) {
            $this->db->table('framio_social_inbox')->where('id', $id)->update(['status' => $action === 'archive' ? 'archived' : 'new', 'updated_at' => Carbon::now()]);
            return ['ok' => true];
        }
        if (in_array($b['category'] ?? '', ['bilgi', 'soru', 'marka', 'spam', 'diger'], true)) {
            $this->db->table('framio_social_inbox')->where('id', $id)->update(['category' => $b['category'], 'updated_at' => Carbon::now()]);
            return ['ok' => true];
        }
        throw new \InvalidArgumentException('Geçersiz işlem');
    }

    protected function suggestInboxReply(int $id): array
    {
        $row = $this->db->table('framio_social_inbox')->where('id', $id)->first();
        if (!$row) throw new \InvalidArgumentException('Kayıt bulunamadı.');
        $apiKey = \Framio\SocialShare\Services\Planner\GeminiKeys::first($this->settings);
        if ($apiKey === '') throw new \InvalidArgumentException('Gemini API anahtarı tanımlı değil.');

        $prompt = "Sen Spotters Turkey Instagram hesabının yöneticisisin. Bir takipçimiz (@{$row->username}) şu yorumu yazdı:\n\"{$row->text}\"\n\n"
            . "Samimi, bilgili, kısa (1-2 cümle), abartılı emoji kullanmayan doğal bir Türkçe Instagram yanıtı yaz. Sadece yanıt metnini döndür.";
        $client = new \Framio\SocialShare\Services\SafeClient(['timeout' => 20]);
        $res = $client->post("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={$apiKey}", [
            'json' => ['contents' => [['parts' => [['text' => $prompt]]]]],
        ]);
        $data = json_decode((string) $res->getBody(), true);
        $reply = trim((string) ($data['candidates'][0]['content']['parts'][0]['text'] ?? ''));
        return ['reply' => $reply];
    }

    protected function findMatchingDiscussions(int $id): array
    {
        $row = $this->db->table('framio_social_inbox')->where('id', $id)->first();
        if (!$row) return ['discussions' => []];
        $plates = \Framio\SocialShare\Services\Planner\PlateExtractor::plates((string) $row->text);
        $found = [];
        if ($plates) {
            $p = $plates[0];
            $rows = $this->db->table('discussions')->whereNull('hidden_at')
                ->where('title', 'like', '%' . $p . '%')->orderBy('id', 'desc')->limit(5)->get(['id', 'title']);
            foreach ($rows as $r) $found[] = ['id' => $r->id, 'title' => $r->title];
            if (!$found) {
                $postDiscs = $this->db->table('posts as p')->join('discussions as d', 'd.id', '=', 'p.discussion_id')
                    ->whereNull('d.hidden_at')->where('p.content', 'like', '%' . $p . '%')
                    ->orderBy('p.id', 'desc')->limit(5)->get(['d.id', 'd.title']);
                foreach ($postDiscs as $r) $found[$r->id] = ['id' => $r->id, 'title' => $r->title];
                $found = array_values($found);
            }
        }
        return ['plate' => $plates[0] ?? null, 'discussions' => $found];
    }

    /** Takipçinin bilgi katkısını ilgili forum konusuna alıntılı not olarak ekler */
    protected function forwardToForum(int $id, int $discussionId, int $userId): array
    {
        $row = $this->db->table('framio_social_inbox')->where('id', $id)->first();
        if (!$row || !$discussionId) throw new \InvalidArgumentException('Kayıt veya konu bulunamadı.');

        $content = "> " . str_replace("\n", "\n> ", trim((string) $row->text)) . "\n\n"
            . "— Instagram'dan @{$row->username} katkısı" . ($row->permalink ? " ([gönderi]({$row->permalink}))" : '');

        try {
            $post = \Flarum\Post\CommentPost::reply($discussionId, $content, $userId, null, \Flarum\User\User::find($userId));
            $post->save();
        } catch (\Throwable $e) {
            throw new \InvalidArgumentException('Foruma eklenemedi: ' . $e->getMessage());
        }
        $this->db->table('framio_social_inbox')->where('id', $id)->update(['status' => 'forwarded', 'updated_at' => Carbon::now()]);
        return ['ok' => true, 'post_id' => $post->id];
    }

    protected function references(): array
    {
        resolve(ReferenceAnalyzer::class)->ensureDefaults();
        $images = resolve(ReferenceImages::class);
        // Kendi diğer markamız olan ulasimarsiv'i referanslardan otomatik temizle
        $this->db->table('framio_social_reference_accounts')->where('username', 'ulasimarsiv')->delete();
        $this->db->table('framio_social_reference_media')->where('username', 'ulasimarsiv')->delete();

        $isRelevant = function (string $caption): bool {
            $low = mb_strtolower($caption, 'UTF-8');
            $hasVehicle = (bool) preg_match('/(otobüs|travego|tourismo|setra|neoplan|tourliner|starliner|scania|volvo|man |mercedes|temsa|maraton|daf|ford|f-max|iveco|renault|sitrak|otokar|karsan|bmc|çekici|tır\b|kamyon|filo|teslimat|turizm|seyahat|otogar|lojistik|nakliyat|dorse|v8|transport|truck|bus)/u', $low);
            if ($hasVehicle) return true;
            $offTopic = (bool) preg_match('/(filistin|gazze|regaip|kandil|mübarek|bayramınız|başsağlığı|vefat|şehit|stadyum|taraftar|üç aylar)/u', $low);
            return !$offTopic;
        };

        $vehicleKind = function (string $username, string $caption): string {
            $low = mb_strtolower($username . ' ' . $caption, 'UTF-8');
            $isBus = (bool) preg_match('/(busspotter|otobüs|travego|tourismo|setra|neoplan|tourliner|starliner|lion\'s coach|lions coach|temsa|maraton|safir|otokar|turizm|seyahat|otogar)/u', $low);
            $isTruck = (bool) preg_match('/(truckspotter|çekici|tır\b|kamyon|scania|actros|arocs|volvo fh|volvo fm|man tgx|man tgs|daf |xf |xg |ford f-max|f-max|iveco s-way|renault t |dorse|nakliyat|lojistik|ağır taşımacılık|tonaj|v8)/u', $low);
            if ($isTruck && !$isBus) return 'truck';
            if ($isBus && !$isTruck) return 'bus';
            return str_contains($low, 'truck') ? 'truck' : 'bus';
        };

        $accounts = $this->db->table('framio_social_reference_accounts')
            ->orderByRaw("CASE WHEN label = 'priority' THEN 0 ELSE 1 END")
            ->orderBy('followers', 'desc')->get()->map(function ($r) use ($vehicleKind, $images) {
            $r->is_priority = ($r->label === 'priority');
            $r->style_profile = json_decode((string) $r->style_profile, true);
            $r->top_media = $this->db->table('framio_social_reference_media')->where('username', $r->username)
                ->orderBy('er', 'desc')->limit(6)->get()
                ->map(function ($m) use ($vehicleKind, $images) {
                    return [
                        'username' => $m->username,
                        'vehicle' => $vehicleKind((string) $m->username, (string) $m->caption),
                        'permalink' => $m->permalink,
                        'thumbnail' => $images->url($m),
                        'likes' => (int) $m->likes,
                        'comments' => (int) $m->comments,
                        'er' => (float) $m->er,
                        'media_type' => $m->media_type,
                        'posted_at' => $m->posted_at,
                        'type' => ContentTypeClassifier::label(ContentTypeClassifier::classify((string) $m->caption)),
                        'hook' => mb_substr(trim((string) strtok((string) $m->caption, "\n")), 0, 90),
                    ];
                })->all();
            return $r;
        })->all();

        $prioSet = array_flip(array_map(fn ($a) => $a->username, array_filter($accounts, fn ($a) => $a->is_priority)));
        $recent = $this->db->table('framio_social_reference_media')
            ->orderBy('posted_at', 'desc')->limit(80)->get()
            ->filter(fn ($m) => $isRelevant((string) $m->caption))
            ->take(60)
            ->values()
            ->map(function ($m) use ($prioSet, $vehicleKind, $images) {
                return [
                    'username' => $m->username,
                    'vehicle' => $vehicleKind((string) $m->username, (string) $m->caption),
                    'is_priority' => isset($prioSet[$m->username]),
                    'permalink' => $m->permalink,
                    'thumbnail' => $images->url($m),
                    'likes' => (int) $m->likes,
                    'comments' => (int) $m->comments,
                    'er' => (float) $m->er,
                    'media_type' => $m->media_type,
                    'posted_at' => $m->posted_at,
                    'type' => ContentTypeClassifier::label(ContentTypeClassifier::classify((string) $m->caption)),
                    'hook' => mb_substr(trim((string) strtok((string) $m->caption, "\n")), 0, 95),
                ];
            })->all();

        return ['accounts' => $accounts, 'recent' => $recent];
    }

    protected function referenceAction(array $b): array
    {
        $u = ltrim(mb_strtolower(trim((string) ($b['username'] ?? ''))), '@');
        if (!preg_match('/^[a-z0-9._]{2,30}$/', $u)) throw new \InvalidArgumentException('Geçersiz kullanıcı adı');
        match ($b['action'] ?? 'add') {
            'remove' => $this->db->table('framio_social_reference_accounts')->where('username', $u)->delete(),
            'toggle' => $this->db->table('framio_social_reference_accounts')->where('username', $u)->update(['active' => (bool) ($b['active'] ?? true)]),
            'priority' => $this->db->table('framio_social_reference_accounts')->where('username', $u)->update(['label' => !empty($b['priority']) ? 'priority' : null]),
            default => $this->db->table('framio_social_reference_accounts')->updateOrInsert(['username' => $u],
                ['label' => $b['label'] ?? null, 'active' => true, 'updated_at' => Carbon::now(), 'created_at' => Carbon::now()]),
        };
        return ['ok' => true];
    }

    protected function reports(): array
    {
        return $this->db->table('framio_social_reports')->orderBy('week_start', 'desc')->limit(12)->get()
            ->map(fn ($r) => ['week_start' => $r->week_start, 'body' => json_decode((string) $r->body, true)])->all();
    }

    protected function getSettings(): array
    {
        $out = [];
        foreach (self::SETTINGS as $k) $out[$k] = $this->settings->get('framio-social-share.' . $k, '');
        $out['accounts'] = $this->roleAccounts();
        return $out;
    }

    protected function saveSettings(array $b, bool $isAdmin): array
    {
        if (!$isAdmin) throw new \InvalidArgumentException('Ayarları yalnızca yönetici değiştirebilir.');
        foreach (self::SETTINGS as $k) {
            if (array_key_exists($k, $b)) $this->settings->set('framio-social-share.' . $k, (string) $b[$k]);
        }
        return $this->getSettings();
    }

    protected function run(string $task): array
    {
        return match ($task) {
            'scan' => resolve(CandidateScanner::class)->scan(30, 300, true),
            'scan_all' => resolve(CandidateScanner::class)->scanAll(false),
            'insights' => resolve(InsightsCollector::class)->collectAll(),
            'inbox' => ['new' => resolve(InboxService::class)->sync()],
            'actions' => ['new' => resolve(ActionEngine::class)->run()],
            'advise' => ['items' => resolve(GrowthAdvisorService::class)->advise()],
            'references' => resolve(ReferenceAnalyzer::class)->run(),
            default => throw new \InvalidArgumentException('Bilinmeyen görev'),
        };
    }

    protected function decode(object $r): object
    {
        $r->payload = json_decode((string) $r->payload, true) ?: [];
        return $r;
    }
}
