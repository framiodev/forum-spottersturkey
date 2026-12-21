<?php

namespace Framio\SeoPack\Api\Controller;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Framio\SeoPack\Database\SeoSearch;
use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\Discussion\Discussion;
use Flarum\Post\Post;
use Illuminate\Support\Arr;
use Carbon\Carbon;

class SearchAnalyticsController implements RequestHandlerInterface
{
    protected SettingsRepositoryInterface $settings;

    public function __construct(SettingsRepositoryInterface $settings)
    {
        $this->settings = $settings;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $method = $request->getMethod();

        // 1. Forum İçi Arama Kaydetme (Kullanıcı arama yaptığında frontend/API tetikler)
        if ($method === 'POST') {
            $body = $request->getParsedBody();
            $queryStr = trim(Arr::get($body, 'query', ''));
            $resultsCount = (int)Arr::get($body, 'results_count', 0);
            $actor = RequestUtil::getActor($request);

            if (mb_strlen($queryStr) >= 2) {
                $search = SeoSearch::where('query', $queryStr)->first();
                if ($search) {
                    $search->count += 1;
                    $search->results_count = $resultsCount;
                    $search->last_searched_at = Carbon::now();
                    $search->save();
                } else {
                    SeoSearch::create([
                        'query' => $queryStr,
                        'source' => 'forum',
                        'count' => 1,
                        'results_count' => $resultsCount,
                        'user_id' => $actor->guest ? null : $actor->id,
                        'last_searched_at' => Carbon::now()
                    ]);
                }
            }

            return new JsonResponse(['success' => true]);
        }

        // 2. GET: Admin Panel Analitik Verilerini Getir
        $actor = RequestUtil::getActor($request);
        $actor->assertAdmin();

        // A. Forum İçi En Çok Arananlar
        $topForumSearches = SeoSearch::where('source', 'forum')
            ->orderBy('count', 'desc')
            ->limit(15)
            ->get();

        // B. Forum Başlık ve İçeriklerinden Otomatik Çıkarılan Niş Terimler & Trendler
        // Son konuların başlıkları ve künye verilerinden en popüler kavramları çıkaralım
        $recentDiscussions = Discussion::where('is_private', false)
            ->whereNull('hidden_at')
            ->orderBy('id', 'desc')
            ->limit(50)
            ->get(['id', 'title', 'comment_count', 'participant_count']);

        // Kelime frekansı analizi
        $stopWords = ['ve', 'veya', 'ile', 'için', 'bir', 'bu', 'şu', 'o', 'de', 'da', 'mi', 'mı', 'mu', 'mü', 'ne', 'nasıl', 'neden', 'kim', 'forum', 'konusu', 'hakkında', 'merhaba', 'güncel', 'fotoğrafları', 'resimleri'];
        $wordCounts = [];

        foreach ($recentDiscussions as $d) {
            $cleanTitle = preg_replace('/[^\p{L}\p{N}\s]/u', '', mb_strtolower($d->title));
            $words = array_filter(explode(' ', $cleanTitle));
            foreach ($words as $w) {
                $w = trim($w);
                if (mb_strlen($w) > 2 && !in_array($w, $stopWords)) {
                    $wordCounts[$w] = ($wordCounts[$w] ?? 0) + 1;
                }
            }
        }
        arsort($wordCounts);

        $nicheKeywords = [];
        $i = 0;
        $maxFreq = !empty($wordCounts) ? max($wordCounts) : 1;
        foreach ($wordCounts as $w => $c) {
            if ($i++ >= 16) break;
            $nicheKeywords[] = [
                'tag' => mb_convert_case($w, MB_CASE_TITLE, 'UTF-8'),
                'term' => mb_convert_case($w, MB_CASE_TITLE, 'UTF-8'),
                'count' => $c,
                'frequency' => $c,
                'weight' => max(1, (int) round(($c / max(1, $maxFreq)) * 4)),
                'relevance' => 'Yüksek Potansiyel',
            ];
        }

        // C. İçerik boşlukları: forumda sık aranan ama başlıklarda karşılığı
        // az olan terimler. Tamamen bu sitenin kendi verisinden hesaplanır.
        $suggestedNicheIdeas = [];
        foreach (SeoSearch::where('source', 'forum')->orderBy('count', 'desc')->limit(50)->get() as $search) {
            $term = trim($search->query);
            if (mb_strlen($term) < 3) {
                continue;
            }

            $matches = Discussion::where('is_private', false)
                ->whereNull('hidden_at')
                ->where('title', 'like', '%' . addcslashes($term, '%_\\') . '%')
                ->count();

            if ($matches <= 2) {
                $suggestedNicheIdeas[] = [
                    'topic' => mb_convert_case($term, MB_CASE_TITLE, 'UTF-8'),
                    'intent' => 'Forum içi arama',
                    'volume' => $search->count . ' arama',
                    'competition' => $matches === 0 ? 'Konu yok' : $matches . ' konu',
                ];
            }

            if (count($suggestedNicheIdeas) >= 10) {
                break;
            }
        }

        // D. Künye Varlıklarından (Marka/Model/Firma/Plaka) SEO Anahtar Kelime Fırsatları
        $entityKeywords = [];
        try {
            $entityIndex = resolve(\Framio\SeoPack\Support\EntityIndex::class);
            foreach (['brand' => 'Marka', 'model' => 'Model', 'company' => 'Firma', 'city' => 'Şehir'] as $type => $label) {
                foreach (array_slice($entityIndex->listing($type, null, 10), 0, 10) as $row) {
                    $posts = (int) ($row->posts ?? 0);
                    $entityKeywords[] = [
                        'term' => (string) $row->name,
                        'type' => $label,
                        'posts' => $posts,
                        'url' => $entityIndex->url($row->type, $row->slug),
                        'status' => $posts >= 3 ? 'İndekslenebilir (Güçlü)' : 'Fırsat (+' . max(1, 3 - $posts) . ' fotoğraf ekleyin)',
                    ];
                }
            }
        } catch (\Throwable $e) {
        }

        $topKeywords = $topForumSearches->map(fn ($s) => [
            'keyword' => $s->query,
            'count' => (int) $s->count,
        ])->values()->all();

        $recentSearches = SeoSearch::where('source', 'forum')
            ->orderBy('last_searched_at', 'desc')
            ->limit(100)
            ->get()
            ->map(fn ($s) => [
                'query' => $s->query,
                'count' => (int) $s->count,
                'results_count' => (int) $s->results_count,
                'last_searched_at' => $s->last_searched_at ? (string) $s->last_searched_at : null,
            ])->values()->all();

        $stats = [
            'total_searches' => (int) SeoSearch::sum('count'),
            'unique_queries' => (int) SeoSearch::count(),
            'last_7_days' => (int) SeoSearch::where('last_searched_at', '>=', Carbon::now()->subDays(7))->sum('count'),
            'zero_results' => (int) SeoSearch::where('results_count', 0)->count(),
        ];

        return new JsonResponse([
            'searches' => $recentSearches,
            'top_keywords' => $topKeywords,
            'stats' => $stats,
            'forum_searches' => $topForumSearches,
            'niche_keywords' => $nicheKeywords,
            'suggested_ideas' => $suggestedNicheIdeas,
            'entity_keywords' => $entityKeywords,
            'total_searches_recorded' => $stats['total_searches'],
        ]);
    }
}
