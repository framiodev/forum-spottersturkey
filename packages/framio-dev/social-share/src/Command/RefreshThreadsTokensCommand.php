<?php

namespace Framio\SocialShare\Command;

use Carbon\Carbon;
use Framio\SocialShare\Services\UserSocialAccountRepository;
use Framio\SocialShare\Services\SafeClient as Client;
use Illuminate\Console\Command;
use Psr\Log\LoggerInterface;

class RefreshThreadsTokensCommand extends Command
{
    protected $signature = 'framio:social-share:refresh-threads';
    protected $description = 'Süresi 15 günden az kalan Threads erişim jetonlarını otomatik olarak 60 gün uzatır.';

    protected UserSocialAccountRepository $repo;
    protected LoggerInterface $logger;

    public function __construct(UserSocialAccountRepository $repo, LoggerInterface $logger)
    {
        parent::__construct();
        $this->repo = $repo;
        $this->logger = $logger;
    }

    public function handle(): int
    {
        $expiring = $this->repo->findExpiringThreadsAccounts(15);
        if (empty($expiring)) {
            $this->info('Yenilenmesi gereken Threads jetonu yok.');
            return 0;
        }

        $client = new Client(['timeout' => 20]);
        $refreshed = 0;

        foreach ($expiring as $acc) {
            if (empty($acc['access_token'])) {
                continue;
            }

            try {
                $res = $client->get('https://graph.threads.net/refresh_access_token', [
                    'query' => [
                        'grant_type' => 'th_refresh_token',
                        'access_token' => $acc['access_token'],
                    ],
                ]);
                $json = json_decode((string) $res->getBody(), true);
                if (!empty($json['access_token'])) {
                    $expiresIn = (int) ($json['expires_in'] ?? 5184000);
                    $expiresAt = Carbon::now('Europe/Istanbul')->addSeconds($expiresIn)->toDateTimeString();
                    $this->repo->updateRefreshedToken((int) $acc['id'], (string) $json['access_token'], $expiresAt);
                    $refreshed++;
                    $this->info("✓ Threads token yenilendi: {$acc['account_name']} (ID {$acc['id']})");
                }
            } catch (\Throwable $e) {
                $this->logger->warning("[Framio Threads Refresh] ID {$acc['id']} yenilenemedi: " . $e->getMessage());
                $this->error("✗ ID {$acc['id']} yenilenemedi: " . $e->getMessage());
            }
        }

        $this->info("Toplam {$refreshed} Threads jetonu yenilendi.");
        return 0;
    }
}
