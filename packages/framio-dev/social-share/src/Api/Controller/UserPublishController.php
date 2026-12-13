<?php

namespace Framio\SocialShare\Api\Controller;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\MetaService;
use Framio\SocialShare\Services\SocialImagePreparer;
use Framio\SocialShare\Services\UserSocialAccountRepository;
use Illuminate\Database\ConnectionInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Psr\Log\LoggerInterface;

class UserPublishController implements RequestHandlerInterface
{
    protected MetaService $metaService;
    protected UserSocialAccountRepository $repo;
    protected ConnectionInterface $db;
    protected SettingsRepositoryInterface $settings;
    protected LoggerInterface $logger;

    public function __construct(
        MetaService $metaService,
        UserSocialAccountRepository $repo,
        ConnectionInterface $db,
        SettingsRepositoryInterface $settings,
        LoggerInterface $logger
    ) {
        $this->metaService = $metaService;
        $this->repo = $repo;
        $this->db = $db;
        $this->settings = $settings;
        $this->logger = $logger;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $data = (array) $request->getParsedBody();

        $accountIds = is_array($data['account_ids'] ?? null) ? $data['account_ids'] : [];
        $caption = (string) ($data['caption'] ?? '');
        $platformCaptions = is_array($data['platform_captions'] ?? null) ? $data['platform_captions'] : [];
        $imageUrls = is_array($data['image_urls'] ?? null) ? $data['image_urls'] : [];
        $collaborators = is_array($data['collaborators'] ?? null) ? $data['collaborators'] : [];
        $userTags = is_array($data['user_tags'] ?? null) ? $data['user_tags'] : [];
        $locationId = !empty($data['location_id']) ? trim((string) $data['location_id']) : null;
        $scheduleTime = !empty($data['schedule_time']) ? trim((string) $data['schedule_time']) : null;
        $postId = isset($data['post_id']) ? (int) $data['post_id'] : null;

        // IDOR Koruması: yalnızca oturumdaki kullanıcıya ait hesaplar çekilir
        $accounts = $this->repo->findDecryptedForUser((int) $actor->id, $accountIds);
        if (empty($accounts)) {
            return new JsonResponse([
                'success' => false,
                'errors' => ['Paylaşım için geçerli bir şahsi hesap seçilmedi.'],
            ], 400);
        }

        $options = [
            'collaborators' => array_slice(array_values(array_filter(array_map(fn ($c) => ltrim(trim((string) $c), '@'), $collaborators))), 0, 3),
            'user_tags' => $userTags,
            'location_id' => $locationId,
        ];

        $resolveCaption = function (string $platform) use ($caption, $platformCaptions): string {
            $custom = isset($platformCaptions[$platform]) ? trim((string) $platformCaptions[$platform]) : '';
            return $custom !== '' ? $custom : $caption;
        };

        // Zamanlanmış paylaşım -> framio_social_queue (düz metin token saklanmaz!)
        if ($scheduleTime) {
            try {
                $date = new \DateTime($scheduleTime, new \DateTimeZone('Europe/Istanbul'));
                $formattedTime = $date->format('Y-m-d H:i:s');
            } catch (\Throwable $e) {
                return new JsonResponse(['success' => false, 'errors' => ['Geçersiz zamanlama tarihi.']], 400);
            }

            $flatImages = array_values(array_filter(array_map(fn ($i) => is_array($i) ? ($i['url'] ?? null) : $i, $imageUrls)));
            if (!empty($flatImages)) {
                try {
                    resolve(SocialImagePreparer::class)->markQueued($flatImages);
                } catch (\Throwable $e) {
                }
            }

            $queued = [];
            foreach ($accounts as $acc) {
                $platform = $acc['platform'];
                $msg = $resolveCaption($platform);
                $payload = [
                    'source' => 'user_oauth',
                    'user_account_id' => $acc['id'],
                    'account_name' => $acc['account_name'],
                    'platform' => $platform,
                    'post_id' => $postId,
                    'message' => $msg,
                    'images' => $imageUrls,
                    'options' => $options,
                ];

                $queueId = $this->db->table('framio_social_queue')->insertGetId([
                    'user_id' => (int) $actor->id,
                    'payload' => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                    'status' => 'pending',
                    'scheduled_at' => $formattedTime,
                    'created_at' => Carbon::now('Europe/Istanbul')->toDateTimeString(),
                ]);

                $queued[] = [
                    'queue_id' => $queueId,
                    'account_id' => $acc['id'],
                    'account_name' => $acc['account_name'],
                    'platform' => $platform,
                ];
            }

            return new JsonResponse([
                'success' => true,
                'queued' => true,
                'scheduled_at' => $formattedTime,
                'results' => $queued,
            ]);
        }

        // Anlık paylaşım
        $results = [];
        $errors = [];

        foreach ($accounts as $acc) {
            $platform = $acc['platform'];
            $msg = $resolveCaption($platform);
            $targetId = $platform === 'instagram'
                ? ($acc['ig_user_id'] ?: $acc['account_id'])
                : $acc['account_id'];

            if ($platform !== 'threads' && empty($imageUrls)) {
                $errors[] = "{$acc['account_name']} ({$platform}): Paylaşılacak görsel gerekli.";
                continue;
            }

            try {
                $res = $this->metaService->publishSinglePlatform(
                    $platform,
                    (string) $targetId,
                    $msg,
                    $imageUrls,
                    (string) $acc['access_token'],
                    $options
                );

                // Admin'in anlık üye paylaşımlarını da takip edebilmesi için log kaydı
                $this->db->table('framio_social_queue')->insert([
                    'user_id' => (int) $actor->id,
                    'payload' => json_encode([
                        'source' => 'user_oauth',
                        'user_account_id' => $acc['id'],
                        'account_name' => $acc['account_name'],
                        'platform' => $platform,
                        'post_id' => $postId,
                        'message' => $msg,
                        'images' => $imageUrls,
                        'options' => $options,
                        'instant' => true,
                    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                    'status' => 'success',
                    'scheduled_at' => Carbon::now('Europe/Istanbul')->toDateTimeString(),
                    'response_log' => json_encode($res),
                    'created_at' => Carbon::now('Europe/Istanbul')->toDateTimeString(),
                    'updated_at' => Carbon::now('Europe/Istanbul')->toDateTimeString(),
                ]);

                $results[] = [
                    'account_id' => $acc['id'],
                    'account_name' => $acc['account_name'],
                    'platform' => $platform,
                    'ok' => true,
                    'data' => $res,
                ];
            } catch (\Throwable $e) {
                $errMsg = "{$acc['account_name']} ({$platform}): " . $e->getMessage();
                $errors[] = $errMsg;
                $this->logger->error('[Framio User Publish Error] ' . $errMsg);
            }
        }

        return new JsonResponse([
            'success' => !empty($results),
            'results' => $results,
            'errors' => $errors,
        ], !empty($results) ? 200 : 422);
    }
}
