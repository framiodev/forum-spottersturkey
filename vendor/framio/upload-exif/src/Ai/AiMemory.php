<?php

namespace Framio\UploadExif\Ai;

use Carbon\Carbon;
use Illuminate\Contracts\Cache\Repository as Cache;
use Illuminate\Database\ConnectionInterface;

/**
 * Yapay zekânın hafızası: hangi tahmini ne sıklıkta tuttu (framio_ai_feedback) ve gece çıkarılan
 * ayırt edici bilgiler (framio_ai_knowledge). Künye onaylandığı an yazılır, sonraki fotoğrafta kullanılır.
 */
class AiMemory
{
    public const FEEDBACK = 'framio_ai_feedback';
    public const KNOWLEDGE = 'framio_ai_knowledge';

    public function __construct(protected ConnectionInterface $db, protected Cache $cache)
    {
    }

    public function ready(): bool
    {
        static $ok;

        return $ok ??= $this->db->getSchemaBuilder()->hasTable(self::FEEDBACK) && $this->db->getSchemaBuilder()->hasTable(self::KNOWLEDGE);
    }

    public function feedback(string $kind, string $guess, string $actual, string $source, ?int $userId = null, ?int $postId = null): void
    {
        $guess = mb_substr(trim($guess), 0, 190);
        $actual = mb_substr(trim($actual), 0, 190);
        if ($guess === '' || $actual === '' || !$this->ready()) return;
        $this->db->table(self::FEEDBACK)->insert([
            'kind' => $kind, 'source' => $source, 'user_id' => $userId, 'guess' => $guess, 'actual' => $actual,
            'correct' => VehicleCatalog::key($guess) === VehicleCatalog::key($actual), 'post_id' => $postId, 'created_at' => Carbon::now(),
        ]);
        $this->cache->forget('framio_ai_record_' . $kind);
    }

    /**
     * Tahmin karnesi: tahmin => [toplam, doğru, [gerçekte ne çıktı => kaç kez]]. Aynı üyenin aynı tahmine verdiği
     * yanıt en çok üç kez sayılır; tek kişi karneyi bozamaz.
     */
    public function record(string $kind): array
    {
        if (!$this->ready()) return [];

        return $this->cache->remember('framio_ai_record_' . $kind, 3600, function () use ($kind) {
            $out = [];
            $rows = $this->db->table(self::FEEDBACK)->where('kind', $kind)->where('created_at', '>=', Carbon::now()->subYear())
                ->groupBy('guess', 'actual', 'correct', 'source', 'user_id')->selectRaw('guess, actual, correct, source, COUNT(*) as n')->get();
            foreach ($rows as $r) {
                $k = VehicleCatalog::key($r->guess);
                $n = $r->source === 'user' ? min(3, (int) $r->n) : (int) $r->n;
                $out[$k] ??= ['guess' => $r->guess, 'n' => 0, 'ok' => 0, 'to' => []];
                $out[$k]['n'] += $n;
                if ($r->correct) $out[$k]['ok'] += $n;
                else $out[$k]['to'][$r->actual] = ($out[$k]['to'][$r->actual] ?? 0) + $n;
            }
            foreach ($out as &$o) arsort($o['to']);

            return $out;
        });
    }

    public function learn(string $kind, string $name, string $text, string $source): void
    {
        if (trim($text) === '' || !$this->ready()) return;
        $this->db->table(self::KNOWLEDGE)->updateOrInsert(
            ['kind' => $kind, 'name' => mb_substr($name, 0, 190), 'source' => $source],
            ['text' => mb_substr(trim(preg_replace('/\s+/u', ' ', $text)), 0, 500), 'updated_at' => Carbon::now()]
        );
        $this->cache->forget('framio_ai_known_' . $kind);
    }

    /** Öğrenilenler: ad => metin; forumdan çıkarılan, internetten gelenin önüne geçer */
    public function known(string $kind): array
    {
        if (!$this->ready()) return [];

        return $this->cache->remember('framio_ai_known_' . $kind, 3600, function () use ($kind) {
            $out = [];
            foreach ($this->db->table(self::KNOWLEDGE)->where('kind', $kind)->orderBy('source')->orderByDesc('updated_at')->get() as $r) $out[$r->name] ??= $r->text;

            return $out;
        });
    }
}
