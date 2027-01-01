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

    /**
     * 429 yanıtından sınırın türü. Günlük sınır gece yarısına (Pasifik) kadar, dakikalık sınır bildirilen süre kadar dinlendirir.
     *
     * @return array{kind:string, value:int, rest:int} kind: day | minute; value bilinmiyorsa 0; rest saniye
     */
    public static function quota(string $body): array
    {
        $kind = 'minute';
        $value = 0;
        $rest = 60;
        foreach ((array) (json_decode($body, true)['error']['details'] ?? []) as $d) {
            foreach ((array) (is_array($d) ? ($d['violations'] ?? []) : []) as $v) {
                $day = (bool) preg_match('/PerDay|Daily/i', (string) ($v['quotaId'] ?? ''));
                if ($day || $kind !== 'day') $value = (int) ($v['quotaValue'] ?? 0);
                if ($day) $kind = 'day';
            }
            if (is_array($d) && preg_match('/^(\d+)/', (string) ($d['retryDelay'] ?? ''), $m)) $rest = max(5, min(300, (int) $m[1] + 1));
        }
        if ($kind === 'day') $rest = max(60, (int) abs(Carbon::now()->diffInSeconds(Carbon::now('America/Los_Angeles')->endOfDay())) + 60);

        return ['kind' => $kind, 'value' => $value, 'rest' => $rest];
    }

    /**
     * @param array{in:int, cached:int, out:int}|null $used  null: sınıra takıldı (429)
     * @param array{kind:string, value:int}|null      $quota sağlayıcının bildirdiği sınır
     */
    public function add(string $provider, string $model, string $source, ?array $used, ?array $quota = null): void
    {
        try {
            if (!$this->ready()) return;
            $key = ['day' => self::day(), 'provider' => $provider, 'model' => mb_substr($model, 0, 80), 'source' => $source === 'user' || preg_match('/^y[0-9a-f]{8}$/', $source) ? $source : 'site'];
            $this->db->table(self::TABLE)->insertOrIgnore($key);
            $row = $this->db->table(self::TABLE)->where($key);
            $extra = $quota && $quota['value'] && $this->db->getSchemaBuilder()->hasColumn(self::TABLE, 'quota_kind') ? ['quota_kind' => $quota['kind'], 'quota_value' => $quota['value']] : [];
            $used === null
                ? $row->increment('limited', 1, $extra)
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

    /** Bugünkü sorular, kaynağa göre: site (birinci proje), user (üyenin anahtarı), y… (yedek proje) */
    public function todayBySource(): array
    {
        if (!$this->ready()) return [];

        return array_map('intval', $this->db->table(self::TABLE)->where('day', self::day())->groupBy('source')->selectRaw('source, SUM(requests) as n')->pluck('n', 'source')->all());
    }

    /** Arka plan işleri (gece öğrenmesi, sınama) günün %70'inden sonra durur: kalan hak üyelerindir */
    public function spare(): bool
    {
        return !$this->limit() || $this->today() < $this->limit() * 0.7;
    }

    /** Bugün proje proje, model model: kaç soru, kaç kez sınıra takıldı, sağlayıcının bildirdiği sınır */
    public function models(): array
    {
        if (!$this->ready()) return [];

        return $this->db->table(self::TABLE)->where('source', '!=', 'user')->where('day', self::day())->orderByRaw("source = 'site' DESC")->orderBy('source')->orderByDesc('requests')->get()
            ->map(fn ($r) => ['provider' => $r->provider, 'model' => $r->model, 'source' => $r->source, 'requests' => (int) $r->requests, 'limited' => (int) $r->limited, 'kind' => $r->quota_kind ?? null, 'value' => (int) ($r->quota_value ?? 0)])->all();
    }

    /** Son günler, yeniden eskiye */
    public function days(int $n = 7): array
    {
        if (!$this->ready()) return [];

        return $this->db->table(self::TABLE)->where('source', '!=', 'user')->where('day', '>=', self::day($n - 1))->groupBy('day')->orderByDesc('day')
            ->selectRaw('day, SUM(requests) as requests, SUM(limited) as limited, SUM(tokens_in) as tokens_in, SUM(tokens_cached) as tokens_cached, SUM(tokens_out) as tokens_out')
            ->get()->map(fn ($r) => array_map(fn ($v) => is_numeric($v) ? (int) $v : (string) $v, (array) $r))->all();
    }
}
