<?php

namespace Framio\NetworkCrosspost\Console;

use Flarum\Console\AbstractCommand;
use Flarum\Post\CommentPost;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\User;
use Framio\NetworkCrosspost\Api\Controller\OutboundCrosspostController;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Laminas\Diactoros\ServerRequest;
use Symfony\Component\Console\Input\InputOption;

/**
 * Orijinal (imzasız) kopyası bulunan gönderileri tek seferde hedef ağ forumuna aktarır.
 *
 * Örnekler:
 *   php flarum crosspost:bulk-sync --dry-run
 *   php flarum crosspost:bulk-sync --node=spotters --limit=50 --draft-if-unmatched
 *   php flarum crosspost:bulk-sync --node=ulasimarsiv --user=alikaankaya --spread-hours=48
 */
class BulkSyncCommand extends AbstractCommand
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected OutboundCrosspostController $outboundController
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this
            ->setName('crosspost:bulk-sync')
            ->setDescription('Orijinal (imzasız) kopyası bulunan gönderileri hedef ağ forumuna toplu aktarır.')
            ->addOption('node', null, InputOption::VALUE_OPTIONAL, 'Hedef ağ düğümü ID veya adı (boşsa ilk aktif düğüm)')
            ->addOption('user', null, InputOption::VALUE_OPTIONAL, 'Sadece belirli bir kullanıcı adına ait gönderileri aktar')
            ->addOption('limit', null, InputOption::VALUE_OPTIONAL, 'Tek çalıştırmada aktarılacak maksimum gönderi sayısı', 50)
            ->addOption('delay-hours', null, InputOption::VALUE_OPTIONAL, 'Sabit gecikme süresi (0-168 saat)', 0)
            ->addOption('spread-hours', null, InputOption::VALUE_OPTIONAL, 'Gönderileri belirtilen saat aralığına (maks. 168) kademeli zamanlanmış taslak olarak yay', 0)
            ->addOption('draft-if-unmatched', null, InputOption::VALUE_NONE, 'Eşleşen tartışma bulunamazsa hedef sitede Taslak olarak kaydet')
            ->addOption('dry-run', null, InputOption::VALUE_NONE, 'Hiçbir gönderi aktarmadan sadece aday listesini göster');
    }

    protected function fire(): int
    {
        $rawNodes = $this->settings->get('framio-network-crosspost.nodes', '[]');
        $allNodes = json_decode((string) $rawNodes, true);
        if (!is_array($allNodes) || empty($allNodes)) {
            $this->error('Yapılandırılmış ağ düğümü bulunamadı.');
            return AbstractCommand::FAILURE;
        }

        $nodeFilter = trim((string) $this->input->getOption('node'));
        $targetNode = null;
        foreach ($allNodes as $idx => $n) {
            if (!Arr::get($n, 'enabled', true)) {
                continue;
            }
            $nid = (string) Arr::get($n, 'id', (string) $idx);
            $nname = (string) Arr::get($n, 'name', '');
            if ($nodeFilter === '' || strcasecmp($nid, $nodeFilter) === 0 || stripos($nname, $nodeFilter) !== false) {
                $targetNode = ['id' => $nid, 'name' => $nname ?: $nid];
                break;
            }
        }

        if (!$targetNode) {
            $this->error('Hedef ağ düğümü bulunamadı: ' . ($nodeFilter ?: '(aktif düğüm yok)'));
            return AbstractCommand::FAILURE;
        }

        $limit = max(1, (int) $this->input->getOption('limit'));
        $delayHours = max(0, min(168, (int) $this->input->getOption('delay-hours')));
        $spreadHours = max(0, min(168, (int) $this->input->getOption('spread-hours')));
        $draftIfUnmatched = (bool) $this->input->getOption('draft-if-unmatched');
        $dryRun = (bool) $this->input->getOption('dry-run');
        $usernameFilter = trim((string) $this->input->getOption('user'));

        // 1. Orijinal (imzasız) kopyası bulunan görsel ID'lerini çek
        $imageTable = $this->db->getSchemaBuilder()->hasTable('framio_media_images')
            ? 'framio_media_images'
            : ($this->db->getSchemaBuilder()->hasTable('spotter_images') ? 'spotter_images' : null);

        if (!$imageTable) {
            $this->error('Görsel tablosu (framio_media_images / spotter_images) bulunamadı.');
            return AbstractCommand::FAILURE;
        }

        $origImageIds = $this->db->table($imageTable)
            ->whereNotNull('original_path')
            ->where('original_path', '!=', '')
            ->pluck('id')
            ->map(fn ($id) => (int) $id)
            ->all();

        if (empty($origImageIds)) {
            $this->info('Orijinal (imzasız) kopyası bulunan görsel yok.');
            return AbstractCommand::SUCCESS;
        }
        $origImageSet = array_flip($origImageIds);

        // 2. Gönderileri tara (başka siteden gelenler hariç)
        $query = CommentPost::query()
            ->with(['user', 'discussion'])
            ->whereNull('hidden_at')
            ->where(function ($q) {
                $q->whereNull('crosspost_source_platform')->orWhere('crosspost_source_platform', '');
            })
            ->orderBy('id', 'asc');

        if ($usernameFilter !== '') {
            $filterUser = User::where('username', $usernameFilter)->first();
            if (!$filterUser) {
                $this->error("Kullanıcı bulunamadı: {$usernameFilter}");
                return AbstractCommand::FAILURE;
            }
            $query->where('user_id', $filterUser->id);
        }

        $matchedPosts = [];
        foreach ($query->cursor() as $post) {
            if (count($matchedPosts) >= $limit) {
                break;
            }
            $content = (string) $post->content;
            if (!preg_match_all('/\[(?:framio-image|ulasimarsiv-image|spotter-image)[^\]]*\bid=[\'"]?(\d+)[\'"]?[^\]]*\]/i', $content, $m)) {
                continue;
            }
            $hasOriginal = false;
            foreach ($m[1] as $imgId) {
                if (isset($origImageSet[(int) $imgId])) {
                    $hasOriginal = true;
                    break;
                }
            }
            if ($hasOriginal && $post->user && $post->discussion) {
                $matchedPosts[] = $post;
            }
        }

        $total = count($matchedPosts);
        $this->info("Hedef: {$targetNode['name']} ({$targetNode['id']}) | Bulunan aday gönderi: {$total}");

        if ($dryRun) {
            foreach ($matchedPosts as $p) {
                $this->line(sprintf('  [DRY-RUN] Post #%d | @%s | %s', $p->id, $p->user->username, $p->discussion->title));
            }
            return AbstractCommand::SUCCESS;
        }

        $ok = 0;
        $dup = 0;
        $skipped = 0;
        $err = 0;

        foreach ($matchedPosts as $index => $post) {
            $effectiveDelay = $delayHours;
            if ($spreadHours > 0 && $total > 1) {
                $effectiveDelay = (int) round(($index / max(1, $total - 1)) * $spreadHours);
            }

            $payload = [
                'post_id' => $post->id,
                'target_nodes' => [$targetNode['id']],
                'watermark_mode' => 'target_site',
                'delay_hours' => $effectiveDelay,
                'draft_if_unmatched' => $draftIfUnmatched,
                'require_exact_user' => true,
                'auto_match_discussion' => true,
            ];

            try {
                $req = (new ServerRequest())
                    ->withAttribute('actor', $post->user)
                    ->withParsedBody($payload);

                $resp = $this->outboundController->handle($req);
                $data = json_decode((string) $resp->getBody(), true);
                $res = Arr::get($data, 'results.0', []);

                if (Arr::get($res, 'success')) {
                    if (Arr::get($res, 'duplicate')) {
                        $dup++;
                        $this->line(sprintf('  [MEVCUT] Post #%d (@%s) zaten aktarılmış.', $post->id, $post->user->username));
                    } else {
                        $ok++;
                        $tag = Arr::get($res, 'is_draft') ? 'TASLAK' : 'OK';
                        $this->info(sprintf('  [%s] Post #%d (@%s) -> %s', $tag, $post->id, $post->user->username, Arr::get($res, 'message', 'aktarıldı')));
                    }
                } elseif (Arr::get($res, 'skipped')) {
                    $skipped++;
                    $this->line(sprintf('  [ATLANDI] Post #%d (@%s): %s', $post->id, $post->user->username, Arr::get($res, 'error', '')));
                } else {
                    $err++;
                    $this->error(sprintf('  [HATA] Post #%d (@%s): %s', $post->id, $post->user->username, Arr::get($res, 'error', Arr::get($data, 'error', 'bilinmeyen hata'))));
                }
            } catch (\Throwable $e) {
                $err++;
                $this->error(sprintf('  [HATA] Post #%d: %s', $post->id, $e->getMessage()));
            }
        }

        $this->info("Tamamlandı -> Aktarılan: {$ok} | Zaten Mevcut: {$dup} | Atlanan (Üyelik Yok): {$skipped} | Hata: {$err}");

        return AbstractCommand::SUCCESS;
    }
}
