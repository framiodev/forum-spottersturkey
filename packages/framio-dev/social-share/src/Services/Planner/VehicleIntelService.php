<?php

namespace Framio\SocialShare\Services\Planner;

use Flarum\Settings\SettingsRepositoryInterface;
use GuzzleHttp\Client;
use Illuminate\Database\ConnectionInterface;

/**
 * Bir aracın künye bilgisini (plaka, firma, model):
 * 1) Referans Instagram hesaplarının paylaşımlarında (framio_social_reference_media),
 * 2) Forum plaka arşivinde,
 * 3) İnternette (Gemini Google Search Grounding + doğrudan arama linkleri) arar.
 */
class VehicleIntelService
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings,
        protected PlateHistoryService $plateHistory
    ) {
    }

    public function lookup(int $candidateId = 0, ?string $plate = null, ?string $company = null, ?string $model = null, ?string $title = null): array
    {
        if ($candidateId > 0) {
            $c = $this->db->table('framio_social_candidates')->where('id', $candidateId)->first();
            if ($c) {
                $plate = $plate ?: $c->plate;
                $company = $company ?: $c->company;
                $model = $model ?: $c->model;
                $title = $title ?: $c->title;
            }
        }

        $cleanPart = fn (?string $s) => $s ? trim(preg_replace('/\s+/', ' ', str_replace(['**', '__', '*', '_', '#', '>'], '', $s))) : '';
        $cPlate = $cleanPart($plate);
        $cCompany = $cleanPart($company);
        $cModel = $cleanPart($model);
        if (mb_strlen($cCompany) > 40) $cCompany = '';
        if (mb_strlen($cModel) > 40) $cModel = '';

        $query = trim(implode(' ', array_filter([$cPlate, $cCompany, $cModel])));
        if ($query === '') {
            $query = mb_substr($cleanPart($title), 0, 70);
        }

        $socialMatches = $this->findReferenceMatches($plate, $company, $model);
        $forumHistory = $plate ? $this->plateHistory->history($plate) : ['firms' => [], 'records' => 0, 'timeline' => []];
        $webIntel = $query !== '' ? $this->searchWebWithGemini($query, $plate, $company, $model) : ['summary' => null, 'sources' => []];

        $encoded = urlencode($query);
        return [
            'query' => $query,
            'plate' => $plate,
            'company' => $company,
            'model' => $model,
            'social_matches' => $socialMatches,
            'forum_history' => $forumHistory,
            'web_summary' => $webIntel['summary'],
            'web_sources' => $webIntel['sources'],
            'quick_links' => [
                'google' => "https://www.google.com/search?q={$encoded}",
                'instagram' => "https://www.google.com/search?q=" . urlencode("site:instagram.com {$query}"),
                'youtube' => "https://www.youtube.com/results?search_query={$encoded}",
            ],
        ];
    }

    protected function findReferenceMatches(?string $plate, ?string $company, ?string $model): array
    {
        $rows = $this->db->table('framio_social_reference_media')
            ->orderBy('posted_at', 'desc')
            ->limit(400)
            ->get(['username', 'permalink', 'likes', 'comments', 'posted_at', 'caption']);

        $normPlate = $plate ? preg_replace('/\s+/', '', mb_strtoupper($plate, 'UTF-8')) : '';
        $lowCompany = $company ? mb_strtolower($company, 'UTF-8') : '';
        $lowModel = $model ? mb_strtolower($model, 'UTF-8') : '';

        $matches = [];
        foreach ($rows as $r) {
            $cap = (string) $r->caption;
            $capLow = mb_strtolower($cap, 'UTF-8');
            $capNorm = preg_replace('/\s+/', '', mb_strtoupper($cap, 'UTF-8'));

            $matchType = null;
            if ($normPlate !== '' && str_contains($capNorm, $normPlate)) {
                $matchType = 'Plaka eşleşmesi';
            } elseif ($lowCompany !== '' && $lowModel !== '' && str_contains($capLow, $lowCompany) && str_contains($capLow, $lowModel)) {
                $matchType = 'Firma + Model eşleşmesi';
            }

            if ($matchType) {
                $matches[] = [
                    'username' => $r->username,
                    'permalink' => $r->permalink,
                    'likes' => (int) $r->likes,
                    'comments' => (int) $r->comments,
                    'posted_at' => $r->posted_at,
                    'match_type' => $matchType,
                    'snippet' => mb_substr(trim((string) strtok($cap, "\n")), 0, 120),
                ];
                if (count($matches) >= 8) break;
            }
        }

        return $matches;
    }

    protected function searchWebWithGemini(string $query, ?string $plate, ?string $company, ?string $model): array
    {
        $apiKey = trim((string) (
            $this->settings->get('framio-social-share.gemini_api_key', '')
            ?: $this->settings->get('framio-social-share.ai_api_key', '')
        ));

        if ($apiKey === '') {
            return ['summary' => null, 'sources' => []];
        }

        $prompt = "Türkiye karayolu ulaşım/otobüs/ağır vasıta spotterlığı için şu aracın internetteki ve sosyal medyadaki künye/geçmiş bilgisini araştır: \"{$query}\".\n"
            . "Varsa: 1) Hangi firmalarda çalıştı / el değiştirdi mi? 2) Özel bir özelliği, ilk/son/nadir olma durumu veya teslimat haberi var mı? 3) Sosyal medyada (Instagram, YouTube, forumlar) öne çıkan paylaşımı var mı?\n"
            . "Kısa, net, 3-5 maddelik Türkçe özet yaz. Bilgi uydurma; internette doğrulanmış bilgi yoksa açıkça 'Doğrulanmış ek bilgi bulunamadı' de.";

        try {
            $client = new Client(['timeout' => 20]);
            $res = $client->post("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={$apiKey}", [
                'json' => [
                    'contents' => [['parts' => [['text' => $prompt]]]],
                    'tools' => [['google_search' => (object) []]],
                ],
            ]);
            $data = json_decode((string) $res->getBody(), true);
            $cand = $data['candidates'][0] ?? [];
            $text = $cand['content']['parts'][0]['text'] ?? null;

            $sources = [];
            $chunks = $cand['groundingMetadata']['groundingChunks'] ?? [];
            foreach ($chunks as $ch) {
                if (!empty($ch['web']['uri'])) {
                    $sources[] = [
                        'title' => $ch['web']['title'] ?? $ch['web']['uri'],
                        'url' => $ch['web']['uri'],
                    ];
                }
            }
            return ['summary' => $text ? trim($text) : null, 'sources' => array_slice($sources, 0, 6)];
        } catch (\Throwable $e) {
            return ['summary' => null, 'sources' => []];
        }
    }
}
