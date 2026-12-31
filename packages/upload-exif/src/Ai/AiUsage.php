<?php

namespace Framio\UploadExif\Ai;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use Illuminate\Database\ConnectionInterface;

/** Günlük yapay zekâ kullanımı: soru sayısı ve sağlayıcının bildirdiği birim (token). Anahtar kaydedilmez. */
class AiUsage
{
    public const TABLE = 'framio_ai_usage';

    protected ?bool $ready = null;

    public function __construct(protected ConnectionInterface $db, protected SettingsRepositoryInterface $settings)
    {
    }

    public function ready(): bool
    {
        return $this->ready ??= $this->db->getSchemaBuilder()->hasTable(self::TABLE);
    }

    /** Google'ın günlük sınırı Pasifik saatiyle gece yarısı sıfırlanır; sayaç aynı günü kullanır */
    public static function day(int $back = 0): string
    {
        return Carbon::now('America/Los_Angeles')->subDays($back)->toDateString();
    }

    /**
     * Sağlayıcı yanıtından kullanılan birim.
     *
     * @return array{in:int, cached:int, out:int}
     */
    public static function read(string $body): array
    {
        $j = json_decode($body, true);
        $g = is_array($j) ? ($j['usageMetadata'] ?? null) : null;
        if (is_array($g)) {
            return ['in' => (int) ($g['promptTokenCount'] ?? 0), 'cached' => (int) ($g['cachedContentTokenCount'] ?? 0), 'out' => (int) ($g['candidatesTokenCount'] ?? 0) + (int) ($g['thoughtsTokenCount'] ?? 0)];
        }
        $u = is_array($j) && is_array($j['usage'] ?? null) ? $j['usage'] : [];

        return [
            'in' => (int) ($u['prompt_tokens'] ?? $u['input_tokens'] ?? 0),
            'cached' => (int) ($u['prompt_tokens_details']['cached_tokens'] ?? $u['cache_read_input_tokens'] ?? 0),
            'out' => (int) ($u['completion_tokens'] ?? $u['output_tokens'] ?? 0),
        ];
    }

    /** @param array{in:int, cached:int, out:int}|null $used null: sınıra takıldı (429) */
    public function add(string $provider, string $model, string $source, ?array $used): void
    {
        try {
            if (!$this->ready()) return;
            $key = ['day' => self::day(), 'provider' => $provider, 'model' => mb_substr($model, 0, 80), 'source' => $source === 'user' ? 'user' : 'site'];
            $this->db->table(self::TABLE)->insertOrIgnore($key);
            $row = $this->db->table(self::TABLE)->where($key);
            $used === null
                ? $row->increment('limited')
                : $row->incrementEach(['requests' => 1, 'tokens_in' => $used['in'], 'tokens_cached' => $used['cached'], 'tokens_out' => $used['out']]);
        } catch (\Throwable $e) {
            // Sayaç yardımcıdır; hatası künye akışını kesmez
        }
    }

    /** Panelde yazılan günlük soru sınırı; 0: sınır girilmemiş */
    public function limit(): int
    {
        return max(0, (int) $this->settings->get('framio-upload-exif.ai_day_limit', 0));
    }

    public function today(): int
    {
        return $this->ready() ? (int) $this->db->table(self::TABLE)->where('day', self::day())->where('source', 'site')->sum('requests') : 0;
    }

    /** Arka plan işleri (gece öğrenmesi, sınama) günün %70'inden sonra durur: kalan hak üyelerindir */
    public function spare(): bool
    {
        return !$this->limit() || $this->today() < $this->limit() * 0.7;
    }

    /** Son günler, yeniden eskiye */
    public function days(int $n = 7): array
    {
        if (!$this->ready()) return [];

        return $this->db->table(self::TABLE)->where('source', 'site')->where('day', '>=', self::day($n - 1))->groupBy('day')->orderByDesc('day')
            ->selectRaw('day, SUM(requests) as requests, SUM(limited) as limited, SUM(tokens_in) as tokens_in, SUM(tokens_cached) as tokens_cached, SUM(tokens_out) as tokens_out')
            ->get()->map(fn ($r) => array_map(fn ($v) => is_numeric($v) ? (int) $v : (string) $v, (array) $r))->all();
    }
}
