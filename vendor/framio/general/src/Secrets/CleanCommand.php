<?php

namespace Framio\General\Secrets;

use Flarum\Foundation\Paths;
use Illuminate\Console\Command;
use Illuminate\Database\ConnectionInterface;

/** Eskiden açık yazılmış anahtarları günlük dosyalarından ve bitmiş paylaşım kayıtlarından siler; kayıtların kendisi kalır */
class CleanCommand extends Command
{
    protected $signature = 'framio:clean-secrets {--dry-run : Yalnızca say, değiştirme}';
    protected $description = 'Günlük dosyalarında ve tamamlanmış sosyal paylaşım kayıtlarında açık kalmış erişim anahtarlarını maskeler.';

    public function handle(Paths $paths, ConnectionInterface $db): int
    {
        $dry = (bool) $this->option('dry-run');

        foreach (glob($paths->storage.'/logs/*.log') ?: [] as $file) {
            $text = (string) file_get_contents($file);
            $lines = explode("\n", $text);
            $clean = array_map([Mask::class, 'text'], $lines);
            $n = count(array_diff_assoc($lines, $clean));
            if ($n && ! $dry) {
                file_put_contents($file, implode("\n", $clean), LOCK_EX);
            }
            if ($n) {
                $this->line(basename($file).": {$n} satır");
            }
        }

        if ($db->getSchemaBuilder()->hasTable('framio_social_queue')) {
            $n = 0;
            // Bekleyen kayıtlar jetonla paylaşılacağı için onlara dokunulmaz
            foreach ($db->table('framio_social_queue')->whereIn('status', ['success', 'failed'])->get(['id', 'payload', 'response_log', 'updated_at']) as $row) {
                $payload = json_decode((string) $row->payload, true);
                $has = is_array($payload) && array_key_exists('userToken', $payload);
                $log = $row->response_log === null ? null : Mask::text((string) $row->response_log);
                if (! $has && $log === $row->response_log) {
                    continue;
                }
                $n++;
                if (! $dry) {
                    unset($payload['userToken']);
                    $db->table('framio_social_queue')->where('id', $row->id)->update([
                        'payload' => $has ? json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : $row->payload,
                        'response_log' => $log,
                        'updated_at' => $row->updated_at,
                    ]);
                }
            }
            $this->line("Paylaşım kaydı: {$n}");
        }

        $this->info($dry ? 'Yalnızca sayıldı.' : 'Temizlendi.');

        return 0;
    }
}
