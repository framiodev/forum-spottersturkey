<?php

namespace Framio\SocialShare\Command;

use Framio\SocialShare\Services\Planner\CandidateScanner;
use Illuminate\Console\Command;

class ScanCandidatesCommand extends Command
{
    protected $signature = 'framio:social:scan {--days=30 : Kaç günlük gönderi taransın} {--limit=300} {--all : Tüm forum arşivini (1800+ gönderi) tara} {--no-hash : Görsel parmak izi hesaplama}';
    protected $description = 'Forumu tarayıp sosyal medya içerik adaylarını puanlar (Sosyal Yönetim).';

    public function handle(CandidateScanner $scanner): int
    {
        $withHash = !$this->option('no-hash');
        if ($this->option('all')) {
            $this->info('Tüm forum arşivi taranıyor...');
            $stats = $scanner->scanAll($withHash);
        } else {
            $stats = $scanner->scan((int) $this->option('days'), (int) $this->option('limit'), $withHash);
        }
        $this->info(sprintf('Taranan: %d | Yeni: %d | Güncellenen: %d | Görselsiz: %d',
            $stats['scanned'], $stats['created'], $stats['updated'], $stats['skipped']));
        return 0;
    }
}
