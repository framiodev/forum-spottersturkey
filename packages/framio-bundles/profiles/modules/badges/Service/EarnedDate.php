<?php

namespace FoF\Badges\Service;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\User;
use FoF\Badges\Badge;
use Illuminate\Database\ConnectionInterface;

/**
 * Rozetin koşulunun gerçekten sağlandığı an: 100. fotoğrafın paylaşıldığı gün, üyeliğin 365. günü gibi.
 * Rozet sonradan tanımlanıp toplu verildiğinde bütün üyelerde veriliş günü görünmesin diye kullanılır.
 * Geçmişi tutulmayan ölçülerde (avatar, takma ad gibi) null döner; o zaman veriliş anı kalır.
 */
class EarnedDate
{
    /** @var array<string, Carbon[]> */
    protected array $moments = [];

    public function __construct(protected ConnectionInterface $db, protected SettingsRepositoryInterface $settings)
    {
    }

    public function for(User $user, Badge $badge): ?Carbon
    {
        $config = $badge->trigger_config ?: [];
        $any = strtoupper($config['logic'] ?? 'AND') === 'OR';
        $dates = [];

        // Tarih aralıklı rozette sayım aralığa göre yapılır, geçmişten çıkarılamaz
        if (isset($config['date_range'])) {
            return null;
        }

        foreach ($config['conditions'] ?? [] as $condition) {
            $operator = $condition['operator'] ?? '>=';
            $need = (int) ($condition['value'] ?? 0) + ($operator === '>' ? 1 : 0);
            $date = in_array($operator, ['>=', '>', '=='], true) && $need > 0 ? $this->reached($user, (string) ($condition['metric'] ?? ''), $need) : null;

            if ($date) {
                $dates[] = $date;
            } elseif (! $any) {
                return null;
            }
        }

        if (! $dates) {
            return null;
        }

        $date = $any ? min($dates) : max($dates);

        return $date->isFuture() ? null : $date;
    }

    /** Ölçünün $need sayısına ulaştığı an */
    protected function reached(User $user, string $metric, int $need): ?Carbon
    {
        if ($metric === 'member_days') {
            return $user->joined_at ? Carbon::parse($user->joined_at)->addDays($need) : null;
        }

        return $this->moments[$user->id.':'.$metric][$need - 1] ?? ($this->moments[$user->id.':'.$metric] = $this->moments($user, $metric))[$need - 1] ?? null;
    }

    /** @return Carbon[] ölçüyü birer artıran olayların anları, eskiden yeniye */
    protected function moments(User $user, string $metric): array
    {
        $dates = match ($metric) {
            'post_count' => $this->posts($user)->pluck('created_at')->all(),
            'discussion_count' => $this->db->table('discussions')->where('user_id', $user->id)->whereNull('hidden_at')->where('is_private', false)->pluck('created_at')->all(),
            'likes_received' => $this->has('post_likes') ? $this->db->table('post_likes')->join('posts', 'posts.id', '=', 'post_likes.post_id')->where('posts.user_id', $user->id)->pluck('post_likes.created_at')->all() : [],
            'likes_given' => $this->has('post_likes') ? $this->db->table('post_likes')->where('user_id', $user->id)->pluck('created_at')->all() : [],
            'photo_count' => $this->photos($user, false),
            'night_photos' => $this->photos($user, true),
            'city_count' => $this->cities($user),
            'photo_of_day' => $this->photosOfDay($user),
            default => [],
        };

        $dates = array_filter($dates);
        sort($dates);

        return array_map(fn ($date) => Carbon::parse($date), $dates);
    }

    protected function posts(User $user)
    {
        return $this->db->table('posts')->where('user_id', $user->id)->where('type', 'comment')->whereNull('hidden_at')->where('is_private', false);
    }

    /** Paylaşılan her fotoğrafın ilk kez yer aldığı mesajın tarihi; başka sitede duran eski fotoğraflar da sayılır */
    protected function shared(User $user): array
    {
        $seen = [];
        foreach ($this->posts($user)->orderBy('created_at')->select('content', 'created_at')->cursor() as $post) {
            preg_match_all('~(?:https?:/)?/[^"<>\[\]()]+?\.(?:webp|jpe?g|png|avif)\b~i', $this->plain((string) $post->content), $m);
            foreach ($m[0] as $url) {
                if (! preg_match('~emoji|smil|avatar|/logo~i', $url)) {
                    $seen[$this->photoKey($url)] ??= $post->created_at;
                }
            }
        }

        return $seen;
    }

    /** Aynı fotoğrafın küçük ve büyük dosyası tek sayılır */
    protected function photoKey(string $url): string
    {
        return preg_replace('/^(mini|thumb)[_-]|\.[a-z]+$/i', '', $this->plain(basename($url)));
    }

    protected function photos(User $user, bool $night): array
    {
        $shared = $this->shared($user);
        if (! $night) {
            return array_values($shared);
        }
        if (! $this->has('framio_media_images')) {
            return [];
        }

        // Çekim saati yalnız foruma yüklenen fotoğraflarda bilinir. Mesajı bulunamayanın tarihi dosya adındaki yükleme anıdır
        return $this->db->table('framio_media_images')->where('user_id', $user->id)
            ->where('exif_data', 'regexp', '"date":"[0-9:]{10} (2[1-3]|0[0-4]):')
            ->get(['path', 'created_at'])
            ->map(function ($image) use ($shared) {
                $key = $this->photoKey((string) $image->path);

                return $shared[$key] ?? (preg_match('/^(\d{10})_/', $key, $m) ? Carbon::createFromTimestampUTC((int) $m[1])->toDateTimeString() : $image->created_at);
            })->all();
    }

    protected function plain(string $text): string
    {
        return rawurldecode(html_entity_decode($text, ENT_QUOTES | ENT_HTML5));
    }

    /** Her şehrin ilk kez paylaşıldığı an */
    protected function cities(User $user): array
    {
        if (! $this->has('framio_seo_entities')) {
            return [];
        }

        return $this->db->table('framio_seo_entities as e')
            ->join('posts as p', 'p.id', '=', 'e.post_id')
            ->where('e.type', 'city')->where('p.user_id', $user->id)->whereNull('p.hidden_at')
            ->groupBy('e.slug')->selectRaw('min('.$this->db->getTablePrefix().'p.created_at) as first_at')
            ->pluck('first_at')->all();
    }

    protected function photosOfDay(User $user): array
    {
        $days = [];
        foreach (json_decode((string) $this->settings->get('framio-custom-homepage.explore_potd_history', '[]'), true) ?: [] as $row) {
            $id = (int) ($row['post_id'] ?? 0);
            if ($id && ! empty($row['date'])) {
                $days[$id] = min($days[$id] ?? $row['date'], $row['date']);
            }
        }

        // Öğle saati: hangi saat diliminde bakılırsa bakılsın aynı gün görünür
        return $days ? $this->db->table('posts')->whereIn('id', array_keys($days))->where('user_id', $user->id)->pluck('id')->map(fn ($id) => $days[$id].' 12:00:00')->all() : [];
    }

    protected function has(string $table): bool
    {
        return $this->db->getSchemaBuilder()->hasTable($table);
    }
}
