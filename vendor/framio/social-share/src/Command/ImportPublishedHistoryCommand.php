<?php

namespace Framio\SocialShare\Command;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\Planner\DuplicateGuard;
use Framio\SocialShare\Services\Planner\ImageFingerprint;
use Framio\SocialShare\Services\Planner\PlateExtractor;
use Framio\SocialShare\Services\SafeClient as Client;
use Illuminate\Console\Command;
use Illuminate\Database\ConnectionInterface;

/**
 * Bağlı Instagram hesaplarındaki GEÇMİŞ gönderileri parmak izi tablosuna aktarır (bir kerelik),
 * böylece daha önce paylaşılan içerikler de tekrar paylaşım korumasına dahil olur.
 */
class ImportPublishedHistoryCommand extends Command
{
    protected $signature = 'framio:social:import-history {--max=500 : Hesap başına en fazla gönderi}';
    protected $description = 'Instagram geçmiş gönderilerini tekrar paylaşım korumasına içe aktarır.';

    public function handle(SettingsRepositoryInterface $settings, ConnectionInterface $db, ImageFingerprint $fp, DuplicateGuard $guard): int
    {
        $accounts = json_decode((string) $settings->get('framio-social-share.accounts_json', '[]'), true) ?: [];
        $client = new Client(['timeout' => 30]);
        $max = (int) $this->option('max');

        foreach ($accounts as $acc) {
            $igId = (string) ($acc['ig_id'] ?? '');
            $token = (string) ($acc['token'] ?? '');
            if (!$igId || !$token) continue;

            $this->info("Hesap {$igId} içe aktarılıyor...");
            $url = "https://graph.facebook.com/v21.0/{$igId}/media?" . http_build_query([
                'fields' => 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{media_url}',
                'limit' => 50,
                'access_token' => $token,
            ]);
            $count = 0;

            while ($url && $count < $max) {
                try {
                    $res = json_decode($client->get($url)->getBody()->getContents(), true);
                } catch (\Throwable $e) {
                    $this->error('API hatası: ' . $e->getMessage());
                    break;
                }

                foreach ($res['data'] ?? [] as $m) {
                    $count++;
                    if ($db->table('framio_social_published')->where('media_id', $m['id'])->exists()) continue;

                    $imageUrl = $m['children']['data'][0]['media_url'] ?? ($m['media_type'] === 'VIDEO' ? ($m['thumbnail_url'] ?? null) : ($m['media_url'] ?? null));
                    $plates = PlateExtractor::plates((string) ($m['caption'] ?? ''));

                    $guard->record([
                        'account_key' => $igId,
                        'media_id' => $m['id'],
                        'plate' => $plates[0] ?? null,
                        'image_hash' => $imageUrl ? $fp->hashUrl($imageUrl) : null,
                        'permalink' => $m['permalink'] ?? null,
                        'source' => 'import',
                        'published_at' => isset($m['timestamp']) ? Carbon::parse($m['timestamp']) : null,
                    ]);
                }
                $url = $res['paging']['next'] ?? null;
            }
            $this->info("  {$count} gönderi işlendi.");
        }
        return 0;
    }
}
