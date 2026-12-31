<?php

namespace Framio\CustomHomepage\Support;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\Planner\GraphClient;
use GuzzleHttp\Client;
use Illuminate\Contracts\Cache\Repository as Cache;
use Illuminate\Contracts\Filesystem\Factory;
use Illuminate\Contracts\Filesystem\Filesystem;
use Intervention\Image\ImageManager;
use Psr\Log\LoggerInterface;

/**
 * Ana sayfadaki Instagram paneli. Hesaplar ve anahtarlar Sosyal Paylaşım eklentisinden okunur (yalnızca sunucuda),
 * son gönderiler saatte bir çekilir, küçük görseller kendi sunucumuzda saklanır: ziyaretçi Instagram'a bağlanmaz.
 */
class InstagramFeed
{
    public const ACCOUNTS = 'framio-custom-homepage.instagram_accounts';
    public const FEED = 'framio-custom-homepage.instagram_feed';

    protected const POSTS = 12;
    protected const DIR = 'instagram/';

    public function __construct(
        protected SettingsRepositoryInterface $settings,
        protected Cache $cache,
        protected Factory $files,
        protected ImageManager $images,
        protected LoggerInterface $logger
    ) {
    }

    /** Sosyal Paylaşım eklentisine bağlı bütün hesaplar @return array<int, array{ig_id:string, token:string, name:string}> */
    protected function connected(): array
    {
        return class_exists(GraphClient::class) ? resolve(GraphClient::class)->accounts() : [];
    }

    /** Gösterilecek hesaplar: ayardaki seçim, hiç seçilmemişse ilk ikisi */
    protected function selected(): array
    {
        $all = $this->connected();
        $chosen = json_decode((string) $this->settings->get(self::ACCOUNTS), true);

        return is_array($chosen)
            ? array_values(array_filter($all, fn ($a) => in_array($a['ig_id'], $chosen, true)))
            : array_slice($all, 0, 2);
    }

    public function available(): bool
    {
        return $this->selected() !== [];
    }

    /** Yönetim paneli için: anahtarsız hesap listesi */
    public function choices(): array
    {
        $on = array_column($this->selected(), 'ig_id');
        $feed = $this->stored();

        return array_map(fn ($a) => [
            'id' => $a['ig_id'],
            'name' => $feed[$a['ig_id']]['username'] ?? $a['name'],
            'on' => in_array($a['ig_id'], $on, true),
            'updated' => $feed[$a['ig_id']]['updated'] ?? null,
        ], $this->connected());
    }

    /** Ziyaretçiye giden veri. Zamanlanmış görev çalışmıyorsa en geç 3 saatte bir burada yenilenir. */
    public function public(): array
    {
        $feed = $this->stored();
        $ids = array_column($this->selected(), 'ig_id');
        $fresh = Carbon::now()->subHours(3)->toIso8601String();
        foreach ($ids as $id) {
            if (($feed[$id]['updated'] ?? '') < $fresh) {
                $feed = $this->sync();
                break;
            }
        }

        $disk = $this->disk();
        $out = [];
        foreach ($ids as $id) {
            if (empty($feed[$id]['posts'])) {
                continue;
            }
            $out[] = [
                'username' => $feed[$id]['username'],
                'profile' => ['avatar' => ($feed[$id]['profile']['avatar'] ?? null) ? $disk->url(self::DIR . $feed[$id]['profile']['avatar']) : null] + ($feed[$id]['profile'] ?? []),
                'posts' => array_map(fn ($p) => ['image' => $disk->url(self::DIR . $p['file'])] + array_diff_key($p, ['file' => 1]), $feed[$id]['posts']),
            ];
        }

        return $out;
    }

    /** Seçili hesapların son gönderilerini çeker. Ulaşılamayan hesapta eldeki gönderiler kalır. */
    public function sync(bool $force = false): array
    {
        $feed = $this->stored();
        // Aynı anda gelen ziyaretçiler ve hata sonrası arka arkaya denemeler Instagram'ı yormasın
        if (!$force && !$this->cache->add('framio_instagram_sync', 1, 600)) {
            return $feed;
        }

        $graph = resolve(GraphClient::class);
        $next = [];
        foreach ($this->selected() as $account) {
            $id = $account['ig_id'];
            $data = $graph->get($id, [
                'fields' => 'username,name,biography,profile_picture_url,followers_count,follows_count,media_count,media.limit(' . self::POSTS . '){id,caption,media_type,media_url,thumbnail_url,permalink,timestamp}',
            ], $account['token']);

            if (!isset($data['username'])) {
                if (isset($feed[$id])) {
                    $next[$id] = $feed[$id];
                }
                continue;
            }

            $posts = array_values(array_filter(array_map([$this, 'post'], $data['media']['data'] ?? [])));
            $next[$id] = [
                'username' => $data['username'],
                'updated' => Carbon::now()->toIso8601String(),
                'profile' => [
                    'avatar' => $this->avatar($data['profile_picture_url'] ?? '') ?? ($feed[$id]['profile']['avatar'] ?? null),
                    'name' => $data['name'] ?? $data['username'],
                    'bio' => $data['biography'] ?? '',
                    'posts' => (int) ($data['media_count'] ?? 0),
                    'followers' => (int) ($data['followers_count'] ?? 0),
                    'following' => (int) ($data['follows_count'] ?? 0),
                ],
                'posts' => $posts,
            ];
        }

        $this->settings->set(self::FEED, json_encode($next, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        $this->prune($next);

        return $next;
    }

    protected function post(array $media): ?array
    {
        $video = ($media['media_type'] ?? '') === 'VIDEO';
        $source = $media['thumbnail_url'] ?? ($video ? null : ($media['media_url'] ?? null));
        $file = preg_replace('/\D/', '', (string) ($media['id'] ?? '')) . '.jpg';
        if (!$source || empty($media['permalink'])) {
            return null;
        }

        if (!$this->keep($source, $file, 480)) {
            return null;
        }

        return [
            'file' => $file,
            'url' => $media['permalink'],
            'caption' => mb_substr(trim((string) strtok((string) ($media['caption'] ?? ''), "\n")), 0, 120),
            'type' => $video ? 'video' : (($media['media_type'] ?? '') === 'CAROUSEL_ALBUM' ? 'album' : 'image'),
        ];
    }

    /** Profil fotoğrafı; fotoğraf değişince adresi de değiştiği için dosya adı adresten türer */
    protected function avatar(string $source): ?string
    {
        $file = 'profil-' . substr(md5((string) parse_url($source, PHP_URL_PATH)), 0, 12) . '.jpg';

        return $source !== '' && $this->keep($source, $file, 200) ? $file : null;
    }

    /** Görseli küçültüp kendi sunucumuza alır; zaten varsa yeniden indirmez */
    protected function keep(string $source, string $file, int $width): bool
    {
        try {
            if (!$this->disk()->exists(self::DIR . $file)) {
                $body = (string) (new Client(['timeout' => 15]))->get($source)->getBody();
                $this->disk()->put(self::DIR . $file, (string) $this->images->read($body)->scaleDown($width)->toJpeg(82));
            }

            return true;
        } catch (\Throwable $e) {
            $this->logger->warning('[Framio Instagram] Görsel alınamadı: ' . $e->getMessage());

            return false;
        }
    }

    /** Artık gösterilmeyen gönderilerin görsellerini siler */
    protected function prune(array $feed): void
    {
        $keep = [];
        foreach ($feed as $account) {
            $keep[] = self::DIR . ($account['profile']['avatar'] ?? '');
            foreach ($account['posts'] as $p) {
                $keep[] = self::DIR . $p['file'];
            }
        }
        foreach ($this->disk()->files(rtrim(self::DIR, '/')) as $path) {
            if (preg_match('~^instagram/(\d+|profil-[0-9a-f]+)\.jpg$~', $path) && !in_array($path, $keep, true)) {
                $this->disk()->delete($path);
            }
        }
    }

    protected function stored(): array
    {
        return json_decode((string) $this->settings->get(self::FEED), true) ?: [];
    }

    protected function disk(): Filesystem
    {
        return $this->files->disk('flarum-assets');
    }
}
