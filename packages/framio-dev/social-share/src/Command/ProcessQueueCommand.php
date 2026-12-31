<?php

namespace Framio\SocialShare\Command;

use Illuminate\Console\Command;
use Illuminate\Database\ConnectionInterface;
use Framio\SocialShare\Services\MetaService;
use Carbon\Carbon;
use Psr\Log\LoggerInterface;

class ProcessQueueCommand extends Command
{
    protected $signature = 'framio:social-share:process';
    protected $description = 'Zamanı gelmiş bekleyen sosyal medya gönderilerini Meta API üzerinden paylaşır.';

    protected MetaService $metaService;
    protected ConnectionInterface $db;
    protected LoggerInterface $logger;

    public function __construct(MetaService $metaService, ConnectionInterface $db, LoggerInterface $logger)
    {
        parent::__construct();
        $this->metaService = $metaService;
        $this->db = $db;
        $this->logger = $logger;
    }

    public function handle(): int
    {
        $this->publishDue();

        return 0;
    }

    /** Zamanı gelenleri paylaşır; sonuç satırlarını döndürür (web üzerinden tetikleme de bunu kullanır) */
    public function publishDue(): array
    {
        $lines = [];
        $now = Carbon::now('Europe/Istanbul')->toDateTimeString();
        // Paylaşımdan 1 saat sonra hazırlanmış tam boy görseller silinir
        try {
            resolve(\Framio\SocialShare\Services\SocialImagePreparer::class)->clean();
        } catch (\Throwable $e) {
        }

        $posts = $this->db->table('framio_social_queue')
            ->where('status', 'pending')
            ->where('scheduled_at', '<=', $now)
            ->get();

        if ($posts->isEmpty()) {
            $this->say("[$now] Bekleyen planlanmış gönderi yok.");

            return $lines;
        }

        $this->say("[$now] " . count($posts) . " adet gönderi işleniyor...");

        foreach ($posts as $post) {
            // Aynı anda çalışan ikinci görev (sunucu cron'u + web cron) aynı gönderiyi paylaşmasın: önce sahiplenilir.
            // Paylaşım yarıda kesilirse kayıt bu notla "başarısız" kalır, kendiliğinden ikinci kez paylaşılmaz.
            $claimed = $this->db->table('framio_social_queue')->where('id', $post->id)->where('status', 'pending')->update([
                'status' => 'failed',
                'response_log' => json_encode(['error' => 'Paylaşım başladı ama tamamlanmadı. Yeniden paylaşmadan önce hesabı kontrol edin.'], JSON_UNESCAPED_UNICODE),
                'updated_at' => $now,
            ]);
            if (!$claimed) {
                continue;
            }

            $payload = json_decode($post->payload, true);

            $platform = $payload['platform'] ?? null;
            $type = $payload['type'] ?? null;
            $igId = $payload['igId'] ?? null;
            $userToken = $payload['userToken'] ?? null;
            // Bitmiş kayıtta jeton kalmaz
            $kept = $payload;
            unset($kept['userToken']);
            $kept = json_encode($kept, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

            try {
                // Yeni çoklu kullanıcı OAuth kuyruk kaydı (düz metin token yok, veritabanından şifreli çözülür)
                if (($payload['source'] ?? '') === 'user_oauth' && !empty($payload['user_account_id'])) {
                    $repo = resolve(\Framio\SocialShare\Services\UserSocialAccountRepository::class);
                    $account = $repo->findDecryptedById((int) $payload['user_account_id'], (int) $post->user_id);
                    if (!$account || empty($account['access_token'])) {
                        throw new \Exception('Bağlı kullanıcı hesabı veya jetonu bulunamadı.');
                    }
                    $targetId = $platform === 'instagram'
                        ? ($account['ig_user_id'] ?: $account['account_id'])
                        : $account['account_id'];
                    $response = $this->metaService->publishSinglePlatform(
                        (string) $platform,
                        (string) $targetId,
                        (string) ($payload['message'] ?? ''),
                        (array) ($payload['images'] ?? []),
                        (string) $account['access_token'],
                        (array) ($payload['options'] ?? [])
                    );
                } elseif ($platform === 'facebook_story') {
                    $imageUrl = $payload['image_url'] ?? ($payload['images'][0] ?? null);
                    if (!$imageUrl) {
                        throw new \Exception("Facebook hikaye görseli bulunamadı.");
                    }
                    $pageId = $payload['target_id'] ?? ($payload['pageId'] ?? null);
                    if (!$pageId) {
                        throw new \Exception("Facebook Sayfa ID bulunamadı.");
                    }
                    $response = $this->metaService->postStoryToFacebook($pageId, $imageUrl, $userToken);
                } elseif ($platform === 'instagram_story' || $type === 'story') {
                    if (!empty($payload['planner']) && empty($userToken)) {
                        $acc = \Framio\SocialShare\Services\AccountTokens::find(
                            resolve(\Flarum\Settings\SettingsRepositoryInterface::class), null, $payload['target_id'] ?? $igId
                        );
                        $userToken = $acc['token'] ?? null;
                    }
                    $imageUrl = $payload['image_url'] ?? ($payload['images'][0] ?? null);
                    if (!$imageUrl) {
                        throw new \Exception("Instagram hikaye görseli bulunamadı.");
                    }
                    $targetIgId = $payload['target_id'] ?? $igId;
                    $response = $this->metaService->postStoryToInstagram($targetIgId, $imageUrl, $userToken);
                } else {
                    // Ajans Masası taslakları jetonu kuyrukta tutmaz; yayın anında ayarlardan çözülür
                    if (!empty($payload['planner']) && empty($userToken)) {
                        $acc = \Framio\SocialShare\Services\AccountTokens::find(
                            resolve(\Flarum\Settings\SettingsRepositoryInterface::class),
                            $payload['pageId'] ?? null,
                            $igId
                        );
                        $userToken = $acc['token'] ?? null;
                        if (!$userToken) {
                            throw new \Exception('Ajans Masası taslağı için hesap jetonu bulunamadı.');
                        }
                    }

                    $message = $payload['message'] ?? '';
                    $images = $payload['images'] ?? [];
                    $pageId = $payload['pageId'] ?? null;
                    $threadsId = $payload['threadsId'] ?? null;

                    $messageFb = $platform === 'facebook' ? $message : ($platform ? '' : $message);
                    $messageIg = $platform === 'instagram' ? $message : ($platform ? '' : $message);
                    $messageThreads = $platform === 'threads' ? $message : ($platform ? '' : $message);

                    $response = $this->metaService->publish(
                        $messageFb,
                        $messageIg,
                        $images,
                        $pageId,
                        $igId,
                        $userToken,
                        null,
                        $post->user_id,
                        true,
                        $messageThreads,
                        $threadsId
                    );
                }

                $this->db->table('framio_social_queue')
                    ->where('id', $post->id)
                    ->update([
                        'status' => 'success',
                        'payload' => $kept,
                        'response_log' => json_encode($response),
                        'updated_at' => Carbon::now('Europe/Istanbul')->toDateTimeString()
                    ]);

                // Ajans Masası: paylaşılan içeriği tekrar paylaşım korumasına kaydet
                if (!empty($payload['planner'])) {
                    try {
                        $p = $payload['planner'];
                        resolve(\Framio\SocialShare\Services\Planner\DuplicateGuard::class)->record([
                            'account_key' => (string) $igId,
                            'media_id' => $response['instagram']['id'] ?? ($response['instagram_id'] ?? null),
                            'queue_id' => $post->id,
                            'post_id' => $p['post_id'] ?? null,
                            'plate' => $p['plate'] ?? null,
                            'image_hash' => $p['image_hash'] ?? null,
                        ]);
                        if (!empty($p['candidate_id'])) {
                            $this->db->table('framio_social_candidates')->where('id', $p['candidate_id'])
                                ->update(['status' => 'published', 'updated_at' => Carbon::now()]);
                        }
                        // Çapraz akış: vitrin gönderisi yayınlanınca yayın hesabı için hikâye TASLAĞI açılır (onaysız yayınlanmaz)
                        $feedIg = (string) resolve(\Flarum\Settings\SettingsRepositoryInterface::class)->get('framio-social-share.planner_feed_ig_id', '');
                        if (($p['target'] ?? '') === 'showcase' && $feedIg !== '' && !empty($payload['images'][0])) {
                            $this->db->table('framio_social_queue')->insert([
                                'user_id' => $post->user_id,
                                'status' => 'draft',
                                'scheduled_at' => Carbon::now('Europe/Istanbul')->addHours(2)->toDateTimeString(),
                                'payload' => json_encode([
                                    'platform' => 'instagram_story',
                                    'type' => 'story',
                                    'image_url' => $payload['images'][0],
                                    'target_id' => $feedIg,
                                    'igId' => $feedIg,
                                    'message' => 'Vitrin hesabındaki yeni gönderi için hikâye paylaşımı',
                                    'planner' => ['target' => 'feed_story', 'source_queue_id' => $post->id],
                                ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                                'created_at' => Carbon::now('Europe/Istanbul'),
                                'updated_at' => Carbon::now('Europe/Istanbul'),
                            ]);
                        }
                    } catch (\Throwable $e) {
                        $this->logger->warning('[Framio Planner] Parmak izi kaydı başarısız: ' . $e->getMessage());
                    }
                }

                $lines[] = "ID {$post->id}: Basarili";
                $this->say("✓ ID {$post->id} ({$platform}): Başarıyla paylaşıldı.");
                $this->logger->info("[Framio Social Share] Zamanlanmış Gönderi/Hikaye Paylaşıldı: ID {$post->id}");

            } catch (\Throwable $e) {
                $this->db->table('framio_social_queue')
                    ->where('id', $post->id)
                    ->update([
                        'status' => 'failed',
                        'response_log' => json_encode(['error' => $e->getMessage()]),
                        'updated_at' => Carbon::now('Europe/Istanbul')->toDateTimeString()
                    ]);

                $lines[] = "ID {$post->id}: Hata - " . $e->getMessage();
                $this->say("✗ ID {$post->id} ({$platform}): Hata - " . $e->getMessage());
                $this->logger->error("[Framio Social Share] Zamanlanmış Gönderi/Hikaye Hatası: ID {$post->id} - " . $e->getMessage());
            }
        }

        return $lines;
    }

    /** Web'den çalışınca konsol çıktısı yoktur */
    private function say(string $line): void
    {
        if ($this->output) {
            $this->line($line);
        }
    }
}
