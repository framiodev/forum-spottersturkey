<?php

namespace Framio\SocialShare\Command;

use Framio\SocialShare\Services\Planner\CandidateScanner;
use Illuminate\Console\Command;

class ScanCandidatesCommand extends Command
{
    protected $signature = 'framio:social:scan {--days=30 : Kaç günlük konu taransın} {--limit=300} {--no-hash : Görsel parmak izi hesaplama}';
    protected $description = 'Forumu tarayıp sosyal medya içerik adaylarını puanlar (Ajans Masası).';

    public function handle(CandidateScanner $scanner): int
    {
        $stats = $scanner->scan((int) $this->option('days'), (int) $this->option('limit'), !$this->option('no-hash'));
        $this->info(sprintf('Taranan: %d | Yeni: %d | Güncellenen: %d | Görselsiz: %d',
            $stats['scanned'], $stats['created'], $stats['updated'], $stats['skipped']));
        return 0;
    }
}
