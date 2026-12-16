<?php

namespace Framio\SocialShare\Services\Planner;

use Illuminate\Database\ConnectionInterface;

/**
 * Bir plakanın forumdaki tüm kayıtlarını tarar ve "hayat hikâyesi" derinliğini çıkarır:
 * kaç farklı firmada görüldü, kaç kayıt var, ilk/son kayıt yılı.
 */
class PlateHistoryService
{
    public function __construct(protected ConnectionInterface $db)
    {
    }

    public function history(string $plate): array
    {
        $spaced = preg_replace('/\s+/', ' ', trim($plate));
        $compact = PlateExtractor::normalize($plate);
        if (strlen($compact) < 5) {
            return ['firms' => [], 'records' => 0, 'first_year' => null, 'last_year' => null, 'timeline' => []];
        }

        $rows = $this->db->table('discussions')
            ->whereNull('hidden_at')
            ->where(function ($q) use ($spaced, $compact) {
                $q->where('title', 'LIKE', "%{$spaced}%")->orWhere('title', 'LIKE', "%{$compact}%");
            })
            ->orderBy('created_at')
            ->limit(50)
            ->get(['id', 'title', 'created_at']);

        $firms = [];
        $timeline = [];
        foreach ($rows as $r) {
            $cm = PlateExtractor::companyAndModel((string) $r->title);
            $firm = $cm['company'] ? mb_strtolower(trim($cm['company']), 'UTF-8') : null;
            if ($firm && !isset($firms[$firm])) {
                $firms[$firm] = $cm['company'];
            }
            $timeline[] = [
                'discussion_id' => (int) $r->id,
                'title' => (string) $r->title,
                'year' => $r->created_at ? (int) substr((string) $r->created_at, 0, 4) : null,
                'company' => $cm['company'],
            ];
        }

        $years = array_filter(array_column($timeline, 'year'));

        return [
            'firms' => array_values($firms),
            'records' => count($timeline),
            'first_year' => $years ? min($years) : null,
            'last_year' => $years ? max($years) : null,
            'timeline' => $timeline,
        ];
    }
}
