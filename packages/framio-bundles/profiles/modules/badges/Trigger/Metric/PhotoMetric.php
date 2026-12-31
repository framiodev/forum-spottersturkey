<?php

namespace FoF\Badges\Trigger\Metric;

use Flarum\Post\Event\Posted;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\Event\LoggedIn;
use Flarum\User\User;
use FoF\Badges\Trigger\MetricInterface;
use Illuminate\Database\ConnectionInterface;

/**
 * Fotoğraf ölçüleri: paylaşılan fotoğraf, çekim yapılan şehir (künyeden), gece çekimi (EXIF saati 21.00–05.00)
 * ve Keşfet'te "Günün fotoğrafı" seçilme sayısı. İlgili eklenti kurulu değilse 0 döner.
 */
class PhotoMetric implements MetricInterface
{
    public const TYPES = ['photo_count', 'city_count', 'night_photos', 'photo_of_day'];

    public function __construct(
        protected string $type,
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings
    ) {
    }

    public function getType(): string
    {
        return $this->type;
    }

    public function getTranslationKey(): string
    {
        return 'fof-badges.admin.metrics.'.$this->type;
    }

    public function getEventTriggers(): array
    {
        return [
            Posted::class => fn ($event) => $event->post->user,
            LoggedIn::class => fn ($event) => $event->user,
        ];
    }

    public function getValue(User $user, array $config = []): int
    {
        return match ($this->type) {
            'photo_count' => $this->images($user)?->count() ?? 0,
            'night_photos' => $this->images($user)?->where('exif_data', 'regexp', '"date":"[0-9:]{10} (2[1-3]|0[0-4]):')->count() ?? 0,
            'city_count' => $this->cities($user),
            'photo_of_day' => $this->photosOfDay($user),
            default => 0,
        };
    }

    protected function images(User $user)
    {
        return $this->has('framio_media_images') ? $this->db->table('framio_media_images')->where('user_id', $user->id) : null;
    }

    protected function cities(User $user): int
    {
        if (! $this->has('framio_seo_entities')) {
            return 0;
        }

        return $this->db->table('framio_seo_entities as e')
            ->join('posts as p', 'p.id', '=', 'e.post_id')
            ->where('e.type', 'city')->where('p.user_id', $user->id)->whereNull('p.hidden_at')
            ->distinct()->count('e.slug');
    }

    protected function photosOfDay(User $user): int
    {
        $history = json_decode((string) $this->settings->get('framio-custom-homepage.explore_potd_history', '[]'), true) ?: [];
        $ids = array_values(array_unique(array_filter(array_map('intval', array_column($history, 'post_id')))));

        return $ids ? $this->db->table('posts')->whereIn('id', $ids)->where('user_id', $user->id)->count() : 0;
    }

    protected function has(string $table): bool
    {
        static $known = [];

        return $known[$table] ??= $this->db->getSchemaBuilder()->hasTable($table);
    }

    public function isBoolean(): bool
    {
        return false;
    }

    public function getConfigFields(): array
    {
        return [];
    }

    public function getExtensionDependencies(): array
    {
        return [];
    }
}
