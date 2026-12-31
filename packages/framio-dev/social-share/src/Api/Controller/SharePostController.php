<?php

namespace Framio\SocialShare\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\SocialShare\Services\MetaService;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Psr\Log\LoggerInterface;

use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\Planner\EditorialMemoryService;
use Illuminate\Database\ConnectionInterface;

class SharePostController implements RequestHandlerInterface
{
    protected $metaService;
    protected $logger;
    protected $settings;
    protected $db;

    public function __construct(MetaService $metaService, LoggerInterface $logger, SettingsRepositoryInterface $settings, ConnectionInterface $db)
    {
        $this->metaService = $metaService;
        $this->logger = $logger;
        $this->settings = $settings;
        $this->db = $db;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        // 1. Güvenlik: Admin yetki kontrolü, Grup İzni veya Spesifik Kullanıcı
        $actor = RequestUtil::getActor($request);
        $allowedUsersStr = $this->settings->get('framio-social-share.allowed_share_users', '');
        $allowedUsers = array_filter(array_map(function($val) {
            return strtolower(trim($val));
        }, explode(',', $allowedUsersStr)));

        $currentUsername = strtolower($actor->username ?? '');
        $currentId = (string)$actor->id;

        $isSpecificUser = in_array($currentUsername, $allowedUsers, true) || in_array($currentId, $allowedUsers, true);

        if (!$actor->isAdmin() && !$actor->hasPermission('framio-social-share.share-posts') && !$isSpecificUser) {
            $actor->assertPermission('framio-social-share.share-posts');
        }

        // 2. Verileri Al
        $data = $request->getParsedBody();

        $messageFb = $data['messageFb'] ?? $data['message'] ?? '';
        $messageIg = $data['messageIg'] ?? $data['message'] ?? '';
        $messageThreads = $data['messageThreads'] ?? $data['message'] ?? '';
        $images = $data['images'] ?? [];
        $pageId = $data['pageId'] ?? null;
        $igId = $data['igId'] ?? null;
        $threadsId = $data['threadsId'] ?? null;
        // Jetonlar artık foruma gönderilmiyor; kimliklere göre sunucuda bulunur
        $account = \Framio\SocialShare\Services\AccountTokens::find($this->settings, $pageId, $igId, $threadsId);
        $token = $account['token'] ?? ($actor->isAdmin() ? ($data['token'] ?? null) : null);
        $threadsToken = ($account['threads_token'] ?? null) ?: ($account ? $token : ($actor->isAdmin() ? ($data['threadsToken'] ?? $token) : $token));
        $scheduleTime = $data['scheduleTime'] ?? null;

        // Editör AI'ın ürettiği metni elle revize edip paylaştıysa öğrenme hafızasına kaydet
        $aiOriginal = trim((string) ($data['aiOriginal'] ?? ''));
        $finalEdited = trim((string) ($messageIg ?: $messageFb));
        if ($aiOriginal !== '' && $finalEdited !== '') {
            try {
                $showcaseIgId = trim((string) $this->settings->get('framio-social-share.planner_showcase_ig_id', ''));
                $target = ($showcaseIgId !== '' && (string) $igId === $showcaseIgId) ? 'showcase' : 'feed';
                $pm = is_array($data['postMeta'] ?? null) ? $data['postMeta'] : [];
                (new EditorialMemoryService($this->db, $this->settings))->recordRevision(
                    $target,
                    $aiOriginal,
                    $finalEdited,
                    $pm['sirket'] ?? null,
                    $pm['model'] ?? null,
                    $pm['plaka'] ?? null
                );
            } catch (\Throwable $e) {
            }
        }

        // 3. Doğrulama
        if (!$token) {
            return new JsonResponse(['success' => false, 'errors' => ['Erişim Jetonu (Token) eksik.']]);
        }

        if (empty($images) && empty($messageThreads)) {
            return new JsonResponse(['success' => false, 'errors' => ['Paylaşılacak bir görsel veya Threads metni girmelisiniz.']]);
        }

        // 4. Servisi Çalıştır
        $igOptions = [];
        $userTags = [];
        $seenTagUsers = [];
        if (is_array($data['igPinnedTags'] ?? null)) {
            foreach (array_slice($data['igPinnedTags'], 0, 20) as $pt) {
                $uname = ltrim(trim((string) ($pt['username'] ?? '')), '@');
                if ($uname === '' || isset($seenTagUsers[strtolower($uname)])) continue;
                $seenTagUsers[strtolower($uname)] = true;
                $x = min(0.95, max(0.05, (float) ($pt['x'] ?? 0.5)));
                $y = min(0.95, max(0.05, (float) ($pt['y'] ?? 0.5)));
                $userTags[] = ['username' => $uname, 'x' => round($x, 2), 'y' => round($y, 2)];
            }
        }
        $rawTags = trim((string) ($data['igUserTags'] ?? ''));
        if ($rawTags !== '') {
            $tagList = array_values(array_filter(array_map(
                fn ($u) => ltrim(trim($u), '@'),
                preg_split('/[\s,]+/', $rawTags) ?: []
            )));
            foreach (array_slice($tagList, 0, 20) as $idx => $uname) {
                if ($uname !== '' && !isset($seenTagUsers[strtolower($uname)])) {
                    $seenTagUsers[strtolower($uname)] = true;
                    $x = min(0.85, max(0.15, 0.25 + ($idx % 4) * 0.18));
                    $y = min(0.85, max(0.2, 0.45 + intdiv($idx, 4) * 0.12));
                    $userTags[] = ['username' => $uname, 'x' => round($x, 2), 'y' => round($y, 2)];
                }
            }
        }
        if ($userTags) $igOptions['user_tags'] = array_slice($userTags, 0, 20);
        $rawCollabs = trim((string) ($data['igCollaborators'] ?? ''));
        if ($rawCollabs !== '') {
            $collabList = array_values(array_filter(array_map(
                fn ($u) => ltrim(trim($u), '@'),
                preg_split('/[\s,]+/', $rawCollabs) ?: []
            )));
            if ($collabList) $igOptions['collaborators'] = array_slice($collabList, 0, 3);
        }

        try {
            $results = $this->metaService->publish(
                $messageFb,
                $messageIg,
                $images,
                $pageId,
                $igId,
                $token,
                $scheduleTime,
                $actor->id,
                false,
                $messageThreads,
                $threadsId,
                $threadsToken,
                $igOptions
            );
            return new JsonResponse(['success' => true, 'data' => $results, 'errors' => $this->metaService->lastErrors]);
        } catch (\Exception $e) {
            $this->logger->error('[Framio Social Share Error] ' . $e->getMessage());
            
            return new JsonResponse([
                'success' => false, 
                'errors' => [$e->getMessage()] 
            ]);
        }
    }
}