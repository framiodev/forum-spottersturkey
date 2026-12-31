<?php

namespace Framio\CustomHomepage\Support;

use Flarum\User\User;
use Illuminate\Database\ConnectionInterface;

/** Üyenin ekipmanı: profilde yazdığı liste ve kendi fotoğraflarının EXIF'inden öneriler */
class Gear
{
    public const GROUPS = ['bodies', 'lenses', 'drones', 'others'];
    private const MAX_ITEMS = 30;
    private const MAX_LENGTH = 80;

    /** DJI, EXIF'e model yerine kamera kodunu yazar; bilinmeyen kod önerilmez */
    private const DRONES = [
        'FC8482' => 'DJI Mini 4 Pro', 'FC3582' => 'DJI Mini 3 Pro', 'FC3682' => 'DJI Mini 3', 'FC7303' => 'DJI Mini 2',
        'FC3411' => 'DJI Air 2S', 'FC3170' => 'DJI Mavic Air 2',
    ];

    public function __construct(protected ConnectionInterface $db)
    {
    }

    public static function canEdit(User $actor, User $user): bool
    {
        return !$actor->isGuest() && ($actor->id === $user->id || $actor->can('edit', $user));
    }

    /** @return array<string, string[]>|null boş gruplar yazılmaz */
    public static function clean(mixed $value): ?array
    {
        $out = [];
        foreach (self::GROUPS as $group) {
            $list = is_array($value) && is_array($value[$group] ?? null) ? $value[$group] : [];
            $list = array_map(fn ($v) => is_string($v) ? mb_substr(trim(preg_replace('/\s+/u', ' ', strip_tags($v)) ?? ''), 0, self::MAX_LENGTH) : '', $list);
            $list = array_slice(array_values(array_unique(array_filter($list, fn ($v) => $v !== ''))), 0, self::MAX_ITEMS);
            if ($list) $out[$group] = $list;
        }

        return $out ?: null;
    }

    /** Fotoğraflarda en az üç kez geçenler, çok kullanılandan aza */
    public function suggest(User $user): array
    {
        $counts = array_fill_keys(self::GROUPS, []);
        if (!$this->db->getSchemaBuilder()->hasTable('framio_media_images')) return $counts;

        foreach ($this->db->table('framio_media_images')->where('user_id', $user->id)->whereNotNull('exif_data')->select('exif_data')->cursor() as $row) {
            $exif = json_decode((string) $row->exif_data, true);
            if (!is_array($exif)) continue;
            $make = trim((string) ($exif['make'] ?? ''));
            $model = trim((string) ($exif['model'] ?? ''));
            if (stripos($make, 'DJI') === 0) {
                if ($name = self::DRONES[$model] ?? null) $counts['drones'][$name] = ($counts['drones'][$name] ?? 0) + 1;
                continue;
            }
            foreach (['bodies' => $this->body($make, $model), 'lenses' => $this->lens(trim((string) ($exif['lens'] ?? '')))] as $group => $name) {
                if ($name) $counts[$group][$name] = ($counts[$group][$name] ?? 0) + 1;
            }
        }

        foreach ($counts as &$list) {
            $list = array_filter($list, fn ($n) => $n >= 3);
            arsort($list);
            $list = array_map('strval', array_keys(array_slice($list, 0, 12, true)));
        }

        return $counts;
    }

    /** "Canon" + "EOS R6m2" → "Canon EOS R6 Mark II" */
    protected function body(string $make, string $model): ?string
    {
        if ($model === '' || strcasecmp($model, 'Bilinmiyor') === 0 || !preg_match('/^[\w .\-]{2,40}$/u', $model)) return null;
        $brand = ucfirst(strtolower(strtok($make . ' ', ' ')));
        if ($brand === 'Eastman') $brand = 'Kodak';
        $model = trim(preg_replace('/^' . preg_quote($brand, '/') . '\b/i', '', $model));
        $model = preg_replace_callback('/(\d)m([2-5])$/', fn ($m) => $m[1] . ' Mark ' . ['', '', 'II', 'III', 'IV', 'V'][$m[2]], $model);

        return trim($brand . ' ' . $model);
    }

    /** "RF24-105mm F4 L IS USM" → "Canon RF 24-105mm f/4 L IS USM"; markası anlaşılmayan (sabit objektif) önerilmez */
    protected function lens(string $lens): ?string
    {
        $lens = preg_replace('/\bF(?=\d)/', 'f/', preg_replace('/mmF(?=\d)/', 'mm F', $lens));
        if (preg_match('/^(.+?)\s*\|\s*(Contemporary|Art|Sports?)\b/', $lens, $m)) return "Sigma {$m[1]} {$m[2]}";
        if (!preg_match('/^(RF-S|RF|EF-S|EF-M|EF|XF|XC|GF|FE|E)\s?(\d.*)$/', $lens, $m)) return null;
        $brand = match ($m[1]) {
            'XF', 'XC', 'GF' => 'Fujifilm',
            'FE', 'E' => 'Sony',
            default => 'Canon',
        };

        return "$brand {$m[1]} {$m[2]}";
    }
}
