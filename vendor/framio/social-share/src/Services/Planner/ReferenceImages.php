<?php

namespace Framio\SocialShare\Services\Planner;

use Framio\SocialShare\Services\SafeClient as Client;
use GuzzleHttp\Pool;
use GuzzleHttp\Psr7\Request;
use Illuminate\Contracts\Filesystem\Factory;
use Illuminate\Contracts\Filesystem\Filesystem;
use Illuminate\Database\ConnectionInterface;
use Intervention\Image\ImageManager;
use Psr\Log\LoggerInterface;

/**
 * Referans paylaşımlarının küçük kopyaları. Instagram'ın verdiği adreslerin süresi dolduğu için
 * görsel küçültülüp kendi sunucumuzda saklanır; yalnız Sosyal Yönetim'de gösterilir.
 */
class ReferenceImages
{
    protected const DIR = 'social-references/';
    protected const WIDTH = 640;

    protected Client $http;

    public function __construct(
        protected ConnectionInterface $db,
        protected Factory $files,
        protected ImageManager $images,
        protected LoggerInterface $logger
    ) {
        $this->http = new Client(['timeout' => 15, 'connect_timeout' => 5, 'allow_redirects' => false]);
    }

    /** Kopyası olmayan paylaşımların görselini alır; en yeniler önce, aynı anda sekiz indirme @return int alınan */
    public function collect(int $limit = 250): int
    {
        $rows = $this->db->table('framio_social_reference_media')
            ->whereNull('image')->whereNotNull('thumbnail')
            ->orderBy('posted_at', 'desc')->limit($limit)
            ->get(['id', 'media_id', 'thumbnail'])
            ->filter(fn ($r) => $this->allowed((string) $r->thumbnail))->values();

        $saved = 0;
        $failed = 0;
        $pool = new Pool($this->http, $rows->map(fn ($r) => new Request('GET', $r->thumbnail))->all(), [
            'concurrency' => 8,
            'fulfilled' => function ($response, $i) use ($rows, &$saved, &$failed) {
                try {
                    if ($response->getStatusCode() !== 200) {
                        throw new \RuntimeException('HTTP ' . $response->getStatusCode());
                    }
                    $file = 'r' . preg_replace('/\D/', '', (string) $rows[$i]->media_id) . '-' . bin2hex(random_bytes(6)) . '.jpg';
                    $this->disk()->put(self::DIR . $file, (string) $this->images->read((string) $response->getBody())->scaleDown(self::WIDTH)->toJpeg(80));
                    $this->db->table('framio_social_reference_media')->where('id', $rows[$i]->id)->update(['image' => $file]);
                    $saved++;
                } catch (\Throwable) {
                    $failed++;
                }
            },
            'rejected' => function () use (&$failed) {
                $failed++;
            },
        ]);
        $pool->promise()->wait();

        if ($failed) {
            $this->logger->info("[Framio Planner] Referans görseli: {$saved} alındı, {$failed} alınamadı");
        }

        return $saved;
    }

    /** Gösterilecek adres: kendi kopyamız, yoksa Instagram'daki */
    public function url(object $row): ?string
    {
        return !empty($row->image) ? $this->disk()->url(self::DIR . $row->image) : ($row->thumbnail ?? null);
    }

    /** Yalnız Instagram'ın görsel sunucuları; videolar kopyalanmaz */
    protected function allowed(string $url): bool
    {
        $host = strtolower((string) parse_url($url, PHP_URL_HOST));

        return parse_url($url, PHP_URL_SCHEME) === 'https'
            && preg_match('/(^|\.)(cdninstagram\.com|fbcdn\.net)$/', $host) === 1
            && !str_ends_with(strtolower((string) parse_url($url, PHP_URL_PATH)), '.mp4');
    }

    protected function disk(): Filesystem
    {
        return $this->files->disk('flarum-assets');
    }
}
