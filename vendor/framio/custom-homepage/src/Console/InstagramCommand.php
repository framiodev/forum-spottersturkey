<?php

namespace Framio\CustomHomepage\Console;

use Framio\CustomHomepage\Support\InstagramFeed;
use Illuminate\Console\Command;

class InstagramCommand extends Command
{
    protected $signature = 'framio:instagram';
    protected $description = 'Ana sayfadaki Instagram panelinin gönderilerini yeniler';

    public function handle(InstagramFeed $feed): int
    {
        if (!$feed->available()) {
            $this->info('Bağlı Instagram hesabı yok.');

            return self::SUCCESS;
        }
        foreach ($feed->sync(true) as $account) {
            $this->info('@' . $account['username'] . ': ' . count($account['posts']) . ' gönderi, ' . $account['updated']);
        }

        return self::SUCCESS;
    }
}
