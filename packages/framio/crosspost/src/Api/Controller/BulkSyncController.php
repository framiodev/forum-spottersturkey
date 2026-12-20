<?php

namespace Framio\NetworkCrosspost\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Post\CommentPost;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\User;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Laminas\Diactoros\ServerRequest;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Admin paneli "Toplu Aktarım" sekmesi için:
 *  - action=scan : original_path bulunan aday gönderileri listeler
 *  - action=send : tek bir gönderiyi hedef düğüme aktarır (tarayıcı sıralı işler, timeout olmaz)
 */
class BulkSyncController implements RequestHandlerInterface
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected OutboundCrosspostController $outboundController
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        if (!$actor || !$actor->isAdmin()) {
            return new JsonResponse(['error' => 'Bu işlem yalnızca yöneticiler içindir.'], 403);
        }

        $body = (array) $request->getParsedBody();
        $action = (string) Arr::get($body, 'action', 'scan');

        if ($action === 'send') {
            return $this->sendSingle($body);
        }

        return $this->scanCandidates($body);
    }

    protected function scanCandidates(array $body): ResponseInterface
    {
        $usernameFilter = trim((string) Arr::get($body, 'username', ''));
        $limit = max(1, min(500, (int) Arr::get($body, 'limit', 200)));

        $imageTable = $this->db->getSchemaBuilder()->hasTable('framio_media_images')
            ? 'framio_media_images'
            : ($this->db->getSchemaBuilder()->hasTable('spotter_images') ? 'spotter_images' : null);

        if (!$imageTable) {
            return new JsonResponse(['posts' => [], 'error' => 'Görsel tablosu bulunamadı.']);
        }

        // Yalnızca bulutta BU SİTENİN kendi Firebase'inde gerçek imzasız orijinali bulunan görselleri al
        // (Karşı siteden gelen görsellerin original_path'i karşı sitenin alan adındadır -> geri taşınmasını kesin önler)
        $origQuery = $this->db->table($imageTable)
            ->whereNotNull('original_path')
            ->where('original_path', '!=', '')
            ->whereColumn('original_path', '!=', 'path')
            ->where(function ($q) {
                $q->where('original_path', 'LIKE', '%/orig_%')
                  ->orWhere('original_path', 'LIKE', '%-orijinal.%')
                  ->orWhere('original_path', 'LIKE', '%_orijinal.%')
                  ->orWhere('original_path', 'LIKE', '%/original%');
            });

        if (class_exists(\Framio\UploadExif\Storage\CloudStorage::class)) {
            try {
                $cloud = resolve(\Framio\UploadExif\Storage\CloudStorage::class);
                if ($cloud->isConfigured()) {
                    $ownBase = rtrim($cloud->baseUrl(), '/') . '/';
                    $ownGcs = 'https://storage.googleapis.com/' . $cloud->bucketName() . '/';
                    $origQuery->where(function ($q) use ($ownBase, $ownGcs) {
                        $q->where('original_path', 'LIKE', $ownBase . '%')
                          ->orWhere('original_path', 'LIKE', $ownGcs . '%');
                    });
                }
            } catch (\Throwable $e) {
            }
        }

        $origImageIds = $origQuery
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();

        if (empty($origImageIds)) {
            return new JsonResponse(['posts' => []]);
        }
        $origSet = array_flip($origImageIds);

        $query = CommentPost::query()
            ->with(['user', 'discussion'])
            ->whereNull('hidden_at')
            ->where(function ($q) {
                $q->whereNull('crosspost_source_platform')->orWhere('crosspost_source_platform', '');
            })
            ->orderBy('id', 'asc');

        if ($usernameFilter !== '') {
            $u = User::where('username', $usernameFilter)->first();
            if (!$u) {
                return new JsonResponse(['posts' => [], 'error' => 'Kullanıcı bulunamadı: ' . $usernameFilter]);
            }
            $query->where('user_id', $u->id);
        }

        $items = [];
        foreach ($query->cursor() as $post) {
            $content = (string) $post->content;
            if (!preg_match_all('/\[(?:framio-image|ulasimarsiv-image|spotter-image)[^\]]*\bid=[\'"]?(\d+)[\'"]?[^\]]*\]/i', $content, $m)) {
                continue;
            }
            // Gönderideki TÜM görsellerin gerçek imzasız orijinali olmalı (biri bile imzalıysa çift imza olmasın)
            $allHaveOrig = true;
            foreach ($m[1] as $imgId) {
                if (!isset($origSet[(int) $imgId])) {
                    $allHaveOrig = false;
                    break;
                }
            }
            if ($allHaveOrig && $post->user && $post->discussion) {
                $items[] = [
                    'post_id' => $post->id,
                    'discussion_id' => $post->discussion->id,
                    'discussion_title' => $post->discussion->title,
                    'username' => $post->user->username,
                    'created_at' => $post->created_at ? $post->created_at->format('d.m.Y H:i') : '',
                ];
            }
        }

        // Çeşitlilik için rastgele karıştır ve aynı tartışmadan (aynı marka/model) üst üste gelmesini engelle
        shuffle($items);
        $diversified = [];
        $pool = $items;
        $lastDiscId = null;
        while (!empty($pool) && count($diversified) < $limit) {
            $pickedIdx = 0;
            foreach ($pool as $idx => $cand) {
                if ($cand['discussion_id'] !== $lastDiscId) {
                    $pickedIdx = $idx;
                    break;
                }
            }
            $chosen = $pool[$pickedIdx];
            array_splice($pool, $pickedIdx, 1);
            $diversified[] = $chosen;
            $lastDiscId = $chosen['discussion_id'];
        }

        return new JsonResponse(['posts' => $diversified]);
    }

    protected function sendSingle(array $body): ResponseInterface
    {
        $postId = (int) Arr::get($body, 'post_id', 0);
        $nodeId = trim((string) Arr::get($body, 'node_id', ''));
        $delayHours = max(0, min(168, (int) Arr::get($body, 'delay_hours', 0)));
        $draftIfUnmatched = (bool) Arr::get($body, 'draft_if_unmatched', true);

        if ($postId <= 0 || $nodeId === '') {
            return new JsonResponse(['success' => false, 'error' => 'Eksik parametre (post_id veya node_id).'], 422);
        }

        $post = CommentPost::with('user')->find($postId);
        if (!$post || !$post->user) {
            return new JsonResponse(['success' => false, 'error' => 'Gönderi veya yazarı bulunamadı.'], 404);
        }

        $payload = [
            'post_id' => $post->id,
            'target_nodes' => [$nodeId],
            'watermark_mode' => 'target_site',
            'delay_hours' => $delayHours,
            'draft_if_unmatched' => $draftIfUnmatched,
            'require_exact_user' => true,
            'auto_match_discussion' => true,
            'require_clean_original' => true,
        ];

        try {
            $req = RequestUtil::withActor(new ServerRequest(), $post->user)
                ->withParsedBody($payload);

            $resp = $this->outboundController->handle($req);
            $data = json_decode((string) $resp->getBody(), true);
            $res = Arr::get($data, 'results.0', []);

            return new JsonResponse([
                'success' => (bool) Arr::get($res, 'success', false),
                'duplicate' => (bool) Arr::get($res, 'duplicate', false),
                'is_draft' => (bool) Arr::get($res, 'is_draft', false),
                'skipped' => (bool) Arr::get($res, 'skipped', false),
                'message' => Arr::get($res, 'message', ''),
                'error' => Arr::get($res, 'error', Arr::get($data, 'error', '')),
                'url' => Arr::get($res, 'url', ''),
            ]);
        } catch (\Throwable $e) {
            return new JsonResponse([
                'success' => false,
                'error' => $e->getMessage() . ' (' . basename($e->getFile()) . ':' . $e->getLine() . ')',
            ], 200);
        }
    }
}
