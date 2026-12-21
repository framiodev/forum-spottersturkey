<?php

namespace Framio\SocialShare\Command;

use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\Planner\ActionEngine;
use Framio\SocialShare\Services\Planner\CandidateScanner;
use Framio\SocialShare\Services\Planner\GrowthAdvisorService;
use Framio\SocialShare\Services\Planner\InboxService;
use Framio\SocialShare\Services\Planner\InsightsCollector;
use Framio\SocialShare\Services\Planner\ReferenceAnalyzer;
use Framio\SocialShare\Services\Planner\ReportService;
use Framio\SocialShare\Services\Planner\WeightLearner;
use Illuminate\Console\Command;

/**
 * php flarum framio:social:agency insights|references|inbox|actions|report|learn|all
 */
class AgencyCommand extends Command
{
    protected $signature = 'framio:social:agency {task : insights|references|inbox|actions|report|learn|digest|vision|all} {--email : Raporu e-postayla da gönder} {--period=daily : digest için daily|weekly|monthly} {--limit=25 : vision için tek seferde kaç fotoğraf}';
    protected $description = 'Sosyal Yönetim görevleri: istatistik, referans, gelen kutusu, öneriler, rapor, öğrenme, AI Reels e-posta bülteni.';

    public function handle(): int
    {
        $task = (string) $this->argument('task');
        $tasks = $task === 'all' ? ['insights', 'references', 'inbox', 'actions', 'report'] : [$task];

        foreach ($tasks as $t) {
            switch ($t) {
                case 'insights':
                    $r = resolve(InsightsCollector::class)->collectAll();
                    foreach ($r as $acc => $s) $this->info("İstatistik {$acc}: {$s['media']} gönderi" . ($s['account'] ? ', hesap verisi alındı' : ''));
                    break;
                case 'references':
                    foreach (resolve(ReferenceAnalyzer::class)->run() as $u => $n) $this->info("Referans @{$u}: " . (is_int($n) ? "{$n} gönderi" : $n));
                    break;
                case 'inbox':
                    $this->info('Gelen kutusu: ' . resolve(InboxService::class)->sync() . ' yeni kayıt');
                    break;
                case 'actions':
                    $this->info('Yeni öneri: ' . resolve(ActionEngine::class)->run());
                    break;
                case 'report':
                    $svc = resolve(ReportService::class);
                    $report = $svc->build();
                    $this->line($svc->toText($report));
                    if ($this->option('email')) $this->info('E-posta gönderildi: ' . $svc->email($report));
                    break;
                case 'learn':
                    $this->line(json_encode(resolve(WeightLearner::class)->learn(), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT));
                    break;
                case 'digest':
                    $d = resolve(GrowthAdvisorService::class)->sendDigest((string) $this->option('period'));
                    $this->info("{$d['subject']} → {$d['sent_to']} alıcıya gönderildi.");
                    break;
                case 'vision':
                    $settings = resolve(SettingsRepositoryInterface::class);
                    $keys = \Framio\SocialShare\Services\Planner\GeminiKeys::all($settings);
                    $r = resolve(CandidateScanner::class)->evaluateVisionBatch($keys, (int) $this->option('limit'));
                    $this->info("Vision optik kalite (" . count($keys) . " anahtar): {$r['evaluated']} fotoğraf değerlendirildi" . (!empty($r['error']) ? " ({$r['error']})" : '') . ($r['rate_limited'] ? ' (rate limit nedeniyle duraklatıldı)' : '') . '.');
                    break;
                default:
                    $this->error("Bilinmeyen görev: {$t}");
                    return 1;
            }
        }
        return 0;
    }
}
