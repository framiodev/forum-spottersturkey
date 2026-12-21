<?php

namespace Framio\SocialShare\Console\Planner;

use Framio\SocialShare\Services\Planner\EditorialMemoryService;
use Illuminate\Console\Command;

/**
 * Her 24 saatte bir kendi Instagram hesaplarımızın son 50 gönderisini ve
 * referans hesaplarımızın en çok etkileşim alan 35 gönderisini tarayarak
 * dinamik dil & üslup kılavuzunu günceller.
 */
class LearnStyleCommand extends Command
{
    protected $signature = 'social-planner:learn-style';
    protected $description = 'Kendi hesaplarımızdan ve referans hesaplardan güncel dil/üslup kılavuzunu öğrenir.';

    public function __construct(protected EditorialMemoryService $memory)
    {
        parent::__construct();
    }

    public function handle(): int
    {
        $res = $this->memory->refreshBrandVoice();
        if (!$res) {
            $this->warn('Dil profili güncellenemedi (gönderi verisi veya Gemini anahtarı eksik olabilir).');
            return self::SUCCESS;
        }
        foreach ($res as $target => $len) {
            $this->info("Güncellendi [{$target}]: {$len} karakterlik canlı dil kılavuzu kaydedildi.");
        }
        return self::SUCCESS;
    }
}
