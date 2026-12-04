<?php

namespace Framio\SocialShare\Services;

use GuzzleHttp\Client;
use Psr\Log\LoggerInterface;
use Flarum\Settings\SettingsRepositoryInterface;
use Illuminate\Database\ConnectionInterface;

class AiCaptionService
{
    protected Client $client;
    protected LoggerInterface $logger;
    protected SettingsRepositoryInterface $settings;
    protected ?ConnectionInterface $db;

    public function __construct(
        LoggerInterface $logger,
        SettingsRepositoryInterface $settings,
        ?ConnectionInterface $db = null
    ) {
        $this->client = new Client(['timeout' => 45]);
        $this->logger = $logger;
        $this->settings = $settings;
        $this->db = $db;
    }

    public function generate(array $params): array
    {
        $sirket = $params['sirket'] ?? '';
        $plaka = $params['plaka'] ?? '';
        $model = $params['model'] ?? '';
        $rawSehir = $params['sehir'] ?? '';
        $yazar = $params['yazar'] ?? '';
        $yil = $params['yil'] ?? date('y');
        $length = $params['length'] ?? 'medium'; // short, medium, long, web
        $trivia = $params['trivia'] ?? '';
        $customPrompt = $params['custom_prompt'] ?? '';

        // Şehir ve Yıl ayrıştırma: "Antalya / '26" -> Temiz Şehir: "Antalya", Temiz Yıl: "'26"
        $parsed = $this->parseCityAndYear($rawSehir, $yil);
        $cleanCity = $parsed['city'];
        $cleanYear = $parsed['year'];

        // 1. Forum İçi Arşiv Araması (Her modda hızlı ve %100 doğrulanmış yerel kayıt)
        $images = $params['images'] ?? [];
        $sources = [];
        $contextParts = [];

        $forumArchive = $this->searchForumArchive($plaka);
        if (!empty($forumArchive['text'])) {
            $contextParts[] = $forumArchive['text'];
            $sources = array_merge($sources, $forumArchive['sources']);
        }

        // 1.1. İlk görseli bir kez indir (Gemini'ye tek çağrıda inline göndermek için)
        $inlineImage = !empty($images) ? $this->loadImageAsBase64((string) reset($images)) : null;

        // 1.2. Kapsamlı Web & Sektörel Kaynak Araştırması
        // Amacımız hız değil, doğru ve kapsamlı veri: 'short' dışındaki tüm modlarda (veya plaka varsa) derin araştırma yapılır.
        $isDeepMode = ($length !== 'short');
        $enableGoogleSearch = ($length !== 'short') || !empty($plaka);
        if ($isDeepMode && (!empty($plaka) || !empty($sirket))) {
            $webInvestigation = $this->performDeepTransitInvestigation($sirket, $plaka, $model, $cleanCity, $inlineImage);
            if (!empty($webInvestigation['text'])) {
                $contextParts[] = $webInvestigation['text'];
            }
            if (!empty($webInvestigation['sources'])) {
                $sources = array_merge($sources, $webInvestigation['sources']);
            }
        }

        $webContext = implode("\n\n", $contextParts);

        // 2. Sistem ve Kullanıcı Promptlarını Hazırla
        $prompts = $this->buildPrompts($sirket, $plaka, $model, $cleanCity, $yazar, $cleanYear, $length, $trivia, $customPrompt, $webContext);
        $systemPrompt = $prompts['system'];
        $userPrompt = $prompts['user'];

        // 3. Çoklu API Sağlayıcıları Havuzu (Sırayla dener, kota hatası alırsa bir sonrakine geçer)
        $geminiKeysRaw = $this->settings->get('framio-social-share.gemini_api_key', '');
        $groqApiKey = trim($this->settings->get('framio-social-share.groq_api_key', ''));
        $openRouterKey = trim($this->settings->get('framio-social-share.openrouter_api_key', ''));

        // Gemini API anahtarlarını ayıkla (virgülle veya yeni satırla ayrılmış olabilir)
        $geminiKeys = array_filter(array_map('trim', preg_split('/[\r\n,]+/', $geminiKeysRaw)));

        $errors = [];

        // 3.1. Gemini Anahtarlarını Sırayla Dene (Görsel varsa tek çağrıda inline + Google Search Grounding)
        foreach ($geminiKeys as $key) {
            if (empty($key)) continue;
            try {
                $res = $this->callGemini($key, $systemPrompt, $userPrompt, $enableGoogleSearch, $inlineImage);
                if ($res['success']) {
                    $mergedSources = $this->deduplicateSources(array_merge($sources, $res['sources'] ?? []));
                    $res['sources'] = $mergedSources;
                    $res['threads_caption'] = $this->buildThreadsCaption($res['caption']);
                    return $res;
                }
                $errors[] = "Gemini (" . substr($key, 0, 8) . "...): " . ($res['error'] ?? 'Başarısız');
            } catch (\Exception $e) {
                $this->logger->warning('[Gemini Key Failed] ' . $e->getMessage());
                $errors[] = "Gemini: " . $e->getMessage();
            }
        }

        // 3.2. Groq API (Llama 3.3 70B / DeepSeek R1) Dene
        if (!empty($groqApiKey)) {
            try {
                $res = $this->callGroq($groqApiKey, $systemPrompt, $userPrompt);
                if ($res['success']) {
                    $res['sources'] = $this->deduplicateSources($sources);
                    $res['threads_caption'] = $this->buildThreadsCaption($res['caption']);
                    return $res;
                }
                $errors[] = "Groq: " . ($res['error'] ?? 'Başarısız');
            } catch (\Exception $e) {
                $this->logger->warning('[Groq API Failed] ' . $e->getMessage());
                $errors[] = "Groq: " . $e->getMessage();
            }
        }

        // 3.3. OpenRouter API Dene
        if (!empty($openRouterKey)) {
            try {
                $res = $this->callOpenRouter($openRouterKey, $systemPrompt, $userPrompt);
                if ($res['success']) {
                    $res['sources'] = $this->deduplicateSources($sources);
                    $res['threads_caption'] = $this->buildThreadsCaption($res['caption']);
                    return $res;
                }
                $errors[] = "OpenRouter: " . ($res['error'] ?? 'Başarısız');
            } catch (\Exception $e) {
                $this->logger->warning('[OpenRouter API Failed] ' . $e->getMessage());
                $errors[] = "OpenRouter: " . $e->getMessage();
            }
        }

        // Eğer hiçbir API key girilmemişse veya tümü başarısız olduysa kural bazlı kurumsal şablon
        if (empty($geminiKeys) && empty($groqApiKey) && empty($openRouterKey)) {
            $res = $this->generateRuleBasedCaption($sirket, $plaka, $model, $cleanCity, $yazar, $cleanYear, $length, $trivia);
            $res['sources'] = $this->deduplicateSources($sources);
            $res['threads_caption'] = $this->buildThreadsCaption($res['caption']);
            return $res;
        }

        // Hata durumunu net aktar
        return [
            'success' => false,
            'error' => 'Yapay zeka servislerine erişilemedi. Detaylar: ' . implode(' | ', array_slice($errors, 0, 3)),
            'caption' => ''
        ];
    }

    /**
     * Forum veritabanında aynı plaka için daha önce açılmış arşiv konularını tarar.
     */
    protected function searchForumArchive(string $plaka): array
    {
        $cleanPlaka = preg_replace('/\s+/', ' ', trim($plaka));
        if (empty($cleanPlaka) || !$this->db) {
            return ['text' => '', 'sources' => []];
        }

        $compactPlaka = preg_replace('/\s+/', '', $cleanPlaka);
        if (strlen($compactPlaka) < 5) {
            return ['text' => '', 'sources' => []];
        }

        try {
            $rows = $this->db->table('discussions')
                ->select(['id', 'title', 'slug', 'created_at'])
                ->whereNull('hidden_at')
                ->where(function ($q) use ($cleanPlaka, $compactPlaka) {
                    $q->where('title', 'LIKE', '%' . $cleanPlaka . '%')
                      ->orWhere('title', 'LIKE', '%' . $compactPlaka . '%');
                })
                ->orderBy('created_at', 'desc')
                ->limit(5)
                ->get();

            $baseUrl = rtrim(Brand::get()['url'], '/');
            $lines = [];
            $sources = [];
            $seenIds = [];

            foreach ($rows as $row) {
                $seenIds[(int) $row->id] = true;
                $year = !empty($row->created_at) ? substr((string) $row->created_at, 0, 4) : '';
                $title = trim((string) $row->title);
                $lines[] = ($year ? "({$year}) " : '') . $title;
                $sources[] = [
                    'title' => $title,
                    'url' => "{$baseUrl}/d/{$row->id}" . (!empty($row->slug) ? "-{$row->slug}" : ''),
                    'type' => 'forum'
                ];
            }

            // Konu başlıklarında yoksa veya azsa, gönderi içeriklerinde (posts.content) de plaka geçmişi tara
            if (count($lines) < 4) {
                $postRows = $this->db->table('posts as p')
                    ->join('discussions as d', 'd.id', '=', 'p.discussion_id')
                    ->select(['d.id', 'd.title', 'd.slug', 'p.content', 'p.created_at'])
                    ->whereNull('d.hidden_at')
                    ->whereNull('p.hidden_at')
                    ->where('p.type', 'comment')
                    ->where(function ($q) use ($cleanPlaka, $compactPlaka) {
                        $q->where('p.content', 'LIKE', '%' . $cleanPlaka . '%')
                          ->orWhere('p.content', 'LIKE', '%' . $compactPlaka . '%');
                    })
                    ->orderBy('p.created_at', 'desc')
                    ->limit(5)
                    ->get();

                foreach ($postRows as $pr) {
                    $did = (int) $pr->id;
                    $year = !empty($pr->created_at) ? substr((string) $pr->created_at, 0, 4) : '';
                    $plain = trim(preg_replace('/\s+/', ' ', strip_tags((string) $pr->content)));
                    $excerpt = mb_substr($plain, 0, 220);
                    $title = trim((string) $pr->title);
                    $lines[] = ($year ? "({$year}) " : '') . "{$title} — {$excerpt}";
                    if (!isset($seenIds[$did])) {
                        $seenIds[$did] = true;
                        $sources[] = [
                            'title' => $title,
                            'url' => "{$baseUrl}/d/{$did}" . (!empty($pr->slug) ? "-{$pr->slug}" : ''),
                            'type' => 'forum'
                        ];
                    }
                    if (count($lines) >= 6) break;
                }
            }

            if (empty($lines)) {
                return ['text' => '', 'sources' => []];
            }

            return [
                'text' => "[Forum İçi Arşiv Kayıtları - %100 Doğrulanmış]:\n- " . implode("\n- ", array_slice($lines, 0, 6)),
                'sources' => array_slice($sources, 0, 4)
            ];
        } catch (\Exception $e) {
            $this->logger->warning('[Forum Archive Search Failed] ' . $e->getMessage());
            return ['text' => '', 'sources' => []];
        }
    }

    /**
     * Görseli (URL veya yerel yol) base64 + mime_type olarak yükler.
     */
    protected function loadImageAsBase64(string $imageUrl): ?array
    {
        if (empty($imageUrl)) return null;

        try {
            $raw = '';
            $mimeType = 'image/jpeg';

            if (str_starts_with($imageUrl, 'http://') || str_starts_with($imageUrl, 'https://')) {
                $res = $this->client->get($imageUrl, ['timeout' => 8]);
                $raw = $res->getBody()->getContents();
                $contentType = $res->getHeaderLine('Content-Type');
                if (str_contains($contentType, 'png')) {
                    $mimeType = 'image/png';
                } elseif (str_contains($contentType, 'webp')) {
                    $mimeType = 'image/webp';
                }
            } else {
                $localPath = function_exists('public_path') ? public_path($imageUrl) : $imageUrl;
                if (file_exists($localPath)) {
                    $raw = file_get_contents($localPath);
                    $ext = strtolower(pathinfo($localPath, PATHINFO_EXTENSION));
                    if ($ext === 'png') $mimeType = 'image/png';
                    elseif ($ext === 'webp') $mimeType = 'image/webp';
                }
            }

            if (empty($raw)) return null;

            return [
                'mime_type' => $mimeType,
                'data' => base64_encode($raw)
            ];
        } catch (\Exception $e) {
            return null;
        }
    }

    /**
     * Görsel Analizi (Vision) ve Çok Aşamalı Çapraz Sektörel Araştırma Yapar (Sadece Web Modu)
     */
    protected function performDeepTransitInvestigation(string $sirket, string $plaka, string $model, string $city, ?array $inlineImage = null): array
    {
        $visionInsights = '';
        $cleanPlaka = preg_replace('/\s+/', ' ', trim($plaka));

        // 1. Web sorgularını zenginleştirmek için görselden kısa renk/kaplama ipucu çıkar
        if (!empty($inlineImage)) {
            $visionInsights = $this->analyzeImageWithVision($inlineImage);
        }

        // 2. Hedefli Türk Otobüs Spotter & Sektörel Haber Kaynakları Matrisi
        $compactPlaka = preg_replace('/\s+/', '', $cleanPlaka);
        $queries = [];
        if (!empty($cleanPlaka)) {
            // Doğrudan spotter ve sektör kaynaklarında plaka araması
            $queries[] = "\"{$cleanPlaka}\" (busspotter_tr OR guncelulasim OR haberulasim OR busarchivetr OR spottersturkey OR ulasimarsiv)";
            $queries[] = "\"{$cleanPlaka}\" (site:haberulasim.com OR site:magazinulasim.com OR site:ulasimplatformu.com OR site:ulasimturkiye.com OR site:tasimacilar.com)";
            $queries[] = "\"{$cleanPlaka}\" otobüs (eski OR yeni OR teslimat OR devir OR satıldı OR filo OR sıfır)";
            if (!empty($compactPlaka) && $compactPlaka !== $cleanPlaka) {
                $queries[] = "\"{$compactPlaka}\" (busspotter_tr OR guncelulasim OR haberulasim OR otobüs)";
            }
            if (!empty($sirket)) {
                $queries[] = "\"{$cleanPlaka}\" \"{$sirket}\" {$model}";
            }
        }

        if (!empty($sirket) && !empty($model)) {
            $queries[] = "\"{$sirket}\" \"{$model}\" (haberulasim OR guncelulasim OR magazinulasim OR teslimat OR filo OR yatırım)";
            $queries[] = "\"{$sirket}\" \"{$model}\" site:haberulasim.com OR site:magazinulasim.com OR site:ulasimplatformu.com OR site:" . Brand::get()['site'];
        }

        // Vision'dan özel renk veya detay çıktıysa (örn: şampanya, siyah, özel kaplama) sorgulara ekle
        if (!empty($visionInsights) && !empty($sirket) && !empty($model)) {
            $queries[] = "\"{$sirket}\" {$visionInsights} {$model} filo teslimat";
        }

        // 3. Tavily AI Search (Varsa) ve DuckDuckGo ile Kapsamlı Arama Yap (Hız değil, veri derinliği öncelikli)
        $allSnippets = [];
        $webSources = [];
        $tavilyKey = trim($this->settings->get('framio-social-share.tavily_api_key', ''));

        if (!empty($tavilyKey)) {
            foreach (array_slice($queries, 0, 6) as $tq) {
                $res = $this->searchTavily($tavilyKey, $tq);
                if (!empty($res['text'])) {
                    $allSnippets[] = $res['text'];
                }
                if (!empty($res['sources'])) {
                    $webSources = array_merge($webSources, $res['sources']);
                }
            }
        }

        // Tavily yetersizse veya boşsa DuckDuckGo Scraper ile tamamla
        if (count($allSnippets) < 4) {
            foreach (array_slice($queries, 0, 6) as $q) {
                $scraped = $this->scrapeDuckDuckGo($q);
                if (!empty($scraped)) {
                    $allSnippets = array_merge($allSnippets, $scraped);
                }
                if (count($allSnippets) >= 10) break;
            }
        }

        $contextParts = [];
        if (!empty($visionInsights)) {
            $contextParts[] = "[Görsel Analiz Bulgusu]: " . $visionInsights;
        }
        if (!empty($allSnippets)) {
            $unique = array_unique($allSnippets);
            $contextParts[] = "[İnternet Arşiv & Sektörel Haber Kayıtları]:\n- " . implode("\n- ", array_slice($unique, 0, 12));
        }

        return [
            'text' => implode("\n\n", $contextParts),
            'sources' => $webSources
        ];
    }

    /**
     * Gemini Vision kullanarak otobüs görselindeki renk, kaplama ve filo özelliklerini çözer
     */
    protected function analyzeImageWithVision(array $inlineImage): string
    {
        $geminiKeysRaw = $this->settings->get('framio-social-share.gemini_api_key', '');
        $geminiKeys = array_filter(array_map('trim', preg_split('/[\r\n,]+/', $geminiKeysRaw)));
        if (empty($geminiKeys)) return '';

        $base64Image = $inlineImage['data'] ?? '';
        $mimeType = $inlineImage['mime_type'] ?? 'image/jpeg';
        if (empty($base64Image)) return '';

        $visionPrompt = "Sen bir otobüs ve ticari araç spotter uzmanısın. Bu fotoğraftaki otobüsü dikkatle incele. Şu 3 bilgiyi 10-15 kelimede Türkçe olarak ver:\n1. Aracın tam gövde rengi (örn: Metalik Şampanya, Metalik Siyah, Mat Füme, Beyaz)\n2. Aracın modeli ve kasa tipi\n3. Varsa dikkat çeken özel kaplama, şerit, logo veya jant detayı.\nSadece bu bilgileri yaz.";

        foreach ($geminiKeys as $key) {
            try {
                $url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=" . urlencode($key);
                $payload = [
                    'contents' => [
                        [
                            'role' => 'user',
                            'parts' => [
                                ['text' => $visionPrompt],
                                [
                                    'inline_data' => [
                                        'mime_type' => $mimeType,
                                        'data' => $base64Image
                                    ]
                                ]
                            ]
                        ]
                    ],
                    'generationConfig' => ['temperature' => 0.2, 'maxOutputTokens' => 150]
                ];

                $response = $this->client->post($url, [
                    'json' => $payload,
                    'headers' => ['Content-Type' => 'application/json'],
                    'timeout' => 10
                ]);

                $data = json_decode($response->getBody()->getContents(), true);
                $resultText = $data['candidates'][0]['content']['parts'][0]['text'] ?? '';
                if (!empty($resultText)) {
                    return trim($resultText);
                }
            } catch (\Exception $e) {
                // Sıradaki anahtarı dene
            }
        }

        return '';
    }

    /**
     * DuckDuckGo üzerinden arama snippet'larını toplar
     */
    protected function scrapeDuckDuckGo(string $query): array
    {
        $snippets = [];
        try {
            $response = $this->client->get('https://html.duckduckgo.com/html/', [
                'query' => ['q' => $query],
                'headers' => [
                    'User-Agent' => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
                ],
                'timeout' => 8
            ]);
            $html = $response->getBody()->getContents();
            if (preg_match_all('/<a class="result__snippet[^>]*>(.*?)<\/a>/is', $html, $matches)) {
                foreach ($matches[1] as $rawSnippet) {
                    $clean = strip_tags(html_entity_decode($rawSnippet, ENT_QUOTES | ENT_HTML5, 'UTF-8'));
                    $clean = trim(preg_replace('/\s+/', ' ', $clean));
                    if (strlen($clean) > 25) {
                        $snippets[] = $clean;
                    }
                }
            }
        } catch (\Exception $e) {}

        return $snippets;
    }

    /**
     * Tavily AI Search API üzerinden derin transit araması
     */
    protected function searchTavily(string $apiKey, string $query): array
    {
        try {
            $res = $this->client->post('https://api.tavily.com/search', [
                'json' => [
                    'api_key' => $apiKey,
                    'query' => $query,
                    'search_depth' => 'advanced',
                    'include_answer' => true,
                    'max_results' => 5
                ],
                'headers' => ['Content-Type' => 'application/json'],
                'timeout' => 12
            ]);
            $data = json_decode($res->getBody()->getContents(), true);
            $snippets = [];
            $sources = [];
            if (!empty($data['answer'])) {
                $snippets[] = $data['answer'];
            }
            if (!empty($data['results'])) {
                foreach ($data['results'] as $r) {
                    if (!empty($r['content'])) {
                        $snippets[] = $r['content'];
                    }
                    if (!empty($r['url'])) {
                        $sources[] = [
                            'title' => trim((string) ($r['title'] ?? parse_url($r['url'], PHP_URL_HOST) ?? 'Web Kaynağı')),
                            'url' => (string) $r['url'],
                            'type' => 'web'
                        ];
                    }
                }
            }
            return [
                'text' => implode("\n- ", array_slice($snippets, 0, 4)),
                'sources' => array_slice($sources, 0, 3)
            ];
        } catch (\Exception $e) {
            $this->logger->warning('[Tavily Search Failed] ' . $e->getMessage());
            return ['text' => '', 'sources' => []];
        }
    }

    /**
     * Prompt şablonlarını oluşturur.
     */
    protected function buildPrompts(
        string $sirket,
        string $plaka,
        string $model,
        string $cleanCity,
        string $yazar,
        string $cleanYear,
        string $length,
        string $trivia,
        string $customPrompt,
        string $webContext = ''
    ): array {
        $lengthInstruction = match ($length) {
            'short' => "UZUNLUK MODU (KISA): Yalnızca TEK, çok kısa ve vurucu bir spotter cümlesi yaz (en fazla 15-22 kelime). Gereksiz yan cümle kurma.",
            'long' => "UZUNLUK MODU (UZUN): 2 kısa paragraf halinde (toplam 3-4 cümle, yaklaşık 60-85 kelime) detaylı, zengin bir arşiv metni yaz. İlk paragrafta araç, gövde/renk detayı ve firma bağlamını; ikinci paragrafta sahadaki çekim anını ve (varsa doğrulanmış) filo geçmişini aktar.",
            'web', 'research' => "UZUNLUK MODU (DERİN ARŞİV & FİLO ARAŞTIRMASI): 2-3 bilgi dolu cümle (yaklaşık 50-75 kelime) yaz. Forum içi veya internet araştırmasından çıkan doğrulanmış plaka/devir/teslimat/renk geçmişi varsa bunu mutlaka öne çıkar.",
            default => "UZUNLUK MODU (ORTA): 1 veya 2 akıcı, dengeli ve bilgi dolu spotter cümlesi yaz (yaklaşık 28-45 kelime).",
        };

        $systemPrompt = "Sen Türkiye'nin en seçkin otobüs spotter ve ulaşım haber topluluklarının (@" . Brand::get()['handle'] . ", @busspotter_tr, @guncelulasim, @haberulasim, @ulasiminfo, @spottersturkey, @busarchivetr, @magazinulasim) editoryal kalitesiyle gönderi metni yazan kıdemli bir ulaşım arşiv editörüsün.\n\n"
            . "ARAŞTIRMA VE BİLGİ DOĞRULUĞU KURALLARI (ÇOK KRİTİK):\n"
            . "1. GOOGLE SEARCH / ARAŞTIRMA ÖNCELİĞİ: Eğer Google Arama aracın aktifse, yazmadan önce mutlaka '{$plaka}', '{$sirket}', '{$model}' bilgilerini özellikle haberulasim.com, guncelulasim, busspotter_tr, magazinulasim.com, ulasimplatformu.com, ulasimarsiv.com ve Instagram/YouTube spotter arşivlerinde ara. Aracın model yılı, önceki firması, sıfır teslimat/devir geçmişi, özel renk/paket (Black Edition, yeni kasa, makyajlı vb.) veya aktif çalıştığı hat bilgilerini doğrula.\n"
            . "2. KESİNLİKLE BİLGİ UYDURMA (HALLUCINATION YASAKTIR): Yalnızca verilen bilgilerde, fotoğrafta gördüğün somut detaylarda veya arama/arşiv sonuçlarında geçen GERÇEK doğrulanmış bilgileri kullan.\n"
            . "3. Eğer araca özel plaka/devir geçmişi kayıtlarda ÇIKMAMIŞSA, uydurma! Bunun yerine firmanın bu modeldeki filo varlığına, aracın fotoğrafta görünen belirgin tasarım/renk/kaplama/jant detayına, kasa/model özelliğine ve çekildiği şehirdeki sefer/hat atmosferine odaklanan doyurucu bir editör metni yaz.\n\n"
            . $lengthInstruction . "\n\n"
            . "ÜSLUP VE KALİTE STANDARTLARI (@busspotter_tr / @guncelulasim / @haberulasim TARZI):\n"
            . "- BASMAKALIP VE ROBOTİK CÜMLELERDEN KAÇIN: Her metinde '...filosuna ait ... plakalı ..., ...'da objektiflerimize yansıyor.' kalıbını ezbere tekrarlama! Haberci, akıcı, merak uyandıran ve sektöre hakim bir dil kur.\n"
            . "- DOĞRU ÖRNEK 1 (Geçmiş/Teslimat bilgisi varsa): '2024 yılı filo yatırımları kapsamında sıfır kilometre olarak teslim alınan 06 LVT 91 plakalı Mercedes-Benz Travego 16 SHD, Kâmil Koç - FlixBus iş birliğinin karakteristik turkuaz-siyah kaplamasıyla Ankara çıkışlı seferlerinde görev yapıyor. Şehirlerarası ana arterlerdeki yoğun temposuyla dikkat çeken araç, başkentte kaydedilen bu kareyle arşivdeki yerini aldı.'\n"
            . "- DOĞRU ÖRNEK 2 (Geçmiş yoksa, görsel + filo bağlamı): 'Marmara ve Ege koridorundaki seferleriyle bilinen firmanın filosunda görev yapan metalik gri gövdeli Mercedes-Benz Tourismo 16 RHD, sade kurumsal giydirmesi ve güncel kasa hatlarıyla öne çıkıyor. 34 XXX 00 plakalı araç, İstanbul peron çıkışı sırasında saha çekimiyle belgelendi.'\n\n"
            . "KESİNLİKLE UYULACAK DİĞER KURALLAR:\n"
            . "1. Reklam/broşür övgüleri ('2+1 konforlu seyahat', 'üstün hizmet', 'güvenli yolculuk' vb.) KESİNLİKLE YASAKTIR.\n"
            . "2. 'Fotoğrafı ... çekti' gibi ibareler metin içine YAZILMAZ (zaten alttaki 📸 künyesinde vardır).\n"
            . "3. 'Firmamız / filomuz' gibi 1. şahıs dili değil, 3. şahıs bağımsız editör/spotter dili kullanılır.\n"
            . "4. Kaynak URL'lerini veya '[1]' gibi dipnot numaralarını metnin içine YAZMA.\n\n"
            . "ÇIKTI FORMATI TAM OLARAK ŞU ŞABLONDA OLMALIDIR (Boşluklara ve emojilere harfiyen uy):\n\n"
            . "{Şirket} & {Model}\n\n"
            . "{Yukarıdaki kalite standardına ve uzunluk moduna göre oluşturduğun özgün, bilgi dolu spotter haber metni}\n\n"
            . "{Eğer Trivia bilgisi verilmişse aynen buraya koy, yoksa bu satırı atla}\n\n"
            . Brand::get()['more_info'] . "\n\n"
            . "> {Şirket} | {Plaka}\n"
            . "> {Model}\n"
            . "📌 " . ($cleanCity ?: 'Bilinmiyor') . " / {$cleanYear}\n\n"
            . "📸: {$yazar}\n\n"
            . "{Hashtagler}";

        $userPrompt = "Araç ve Fotoğraf Bilgileri:\n"
            . "- Şirket/Firma: " . ($sirket ?: 'Bilinmiyor') . "\n"
            . "- Plaka: " . ($plaka ?: 'Belirtilmemiş') . "\n"
            . "- Araç Modeli: " . ($model ?: 'Belirtilmemiş') . "\n"
            . "- Çekildiği Şehir/Konum: " . ($cleanCity ?: 'Belirtilmemiş') . "\n"
            . "- Yıl: " . $cleanYear . "\n";

        if (!empty($webContext)) {
            $userPrompt .= "- İnternet ve Filo/Sektör/Hat Bilgileri:\n" . $webContext . "\n";
        }
        if (!empty($trivia)) {
            $userPrompt .= "- T R I V I A:\n" . $trivia . "\n";
        }
        if (!empty($customPrompt)) {
            $userPrompt .= "- Kullanıcı Özel Notu: " . $customPrompt . "\n";
        }

        return ['system' => $systemPrompt, 'user' => $userPrompt];
    }

    /**
     * Google Gemini API Çağrısı (system_instruction + Inline Vision + Google Search Grounding Destekli)
     */
    protected function callGemini(string $apiKey, string $systemPrompt, string $userPrompt, bool $enableSearch, ?array $inlineImage = null): array
    {
        $url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=" . urlencode($apiKey);

        $parts = [['text' => $userPrompt]];
        if (!empty($inlineImage['data'])) {
            $parts[] = [
                'inline_data' => [
                    'mime_type' => $inlineImage['mime_type'] ?? 'image/jpeg',
                    'data' => $inlineImage['data']
                ]
            ];
        }

        $payload = [
            'system_instruction' => [
                'parts' => [
                    ['text' => $systemPrompt]
                ]
            ],
            'contents' => [
                [
                    'role' => 'user',
                    'parts' => $parts
                ]
            ],
            'generationConfig' => [
                'temperature' => 0.55,
                'maxOutputTokens' => 1500,
            ]
        ];

        if ($enableSearch) {
            $payload['tools'] = [['google_search' => new \stdClass()]];
        }

        $response = $this->client->post($url, [
            'json' => $payload,
            'headers' => ['Content-Type' => 'application/json']
        ]);

        $data = json_decode($response->getBody()->getContents(), true);
        $caption = $data['candidates'][0]['content']['parts'][0]['text'] ?? '';

        if (empty($caption)) {
            return ['success' => false, 'error' => 'Gemini boş yanıt döndürdü'];
        }

        // Google Search Grounding kaynaklarını ayıkla
        $groundingSources = [];
        $chunks = $data['candidates'][0]['groundingMetadata']['groundingChunks'] ?? [];
        foreach ($chunks as $chunk) {
            $web = $chunk['web'] ?? null;
            if (!empty($web['uri'])) {
                $groundingSources[] = [
                    'title' => trim((string) ($web['title'] ?? parse_url($web['uri'], PHP_URL_HOST) ?? 'Web Kaynağı')),
                    'url' => (string) $web['uri'],
                    'type' => 'web'
                ];
            }
        }

        return [
            'success' => true,
            'caption' => trim($caption),
            'source' => 'gemini',
            'sources' => $groundingSources
        ];
    }

    /**
     * Threads 500 karakter sınırına uygun güvenli metin üretir.
     */
    protected function buildThreadsCaption(string $caption, int $maxLength = 495): string
    {
        $caption = trim($caption);
        if (mb_strlen($caption) <= $maxLength) {
            return $caption;
        }

        $lines = preg_split('/\r?\n/', $caption);
        $lastIdx = count($lines) - 1;

        // 1. Adım: Son satırdaki fazla hashtagleri en fazla 3 taneye indir
        if ($lastIdx >= 0 && str_contains($lines[$lastIdx], '#')) {
            $tags = preg_split('/\s+/', trim($lines[$lastIdx]));
            if (count($tags) > 3) {
                $lines[$lastIdx] = implode(' ', array_slice($tags, 0, 3));
                $candidate = trim(implode("\n", $lines));
                if (mb_strlen($candidate) <= $maxLength) {
                    return $candidate;
                }
            }
        }

        // 2. Adım: Hâlâ uzunsa gövde paragrafını temiz şekilde kısalt, künyeyi koru
        $blocks = preg_split('/\r?\n\r?\n/', trim(implode("\n", $lines)));
        if (count($blocks) >= 3) {
            $bodyBlock = $blocks[1];
            $otherLength = mb_strlen(implode("\n\n", $blocks)) - mb_strlen($bodyBlock);
            $allowedBody = $maxLength - $otherLength - 3;
            if ($allowedBody >= 40) {
                $blocks[1] = rtrim(mb_substr($bodyBlock, 0, $allowedBody), " ,.;:") . '...';
                $candidate = implode("\n\n", $blocks);
                if (mb_strlen($candidate) <= $maxLength) {
                    return $candidate;
                }
            }
        }

        return rtrim(mb_substr($caption, 0, $maxLength - 3), " ,.;:") . '...';
    }

    /**
     * Kaynak listesini URL bazında tekilleştirir (en fazla 5 kaynak).
     */
    protected function deduplicateSources(array $sources): array
    {
        $seen = [];
        $unique = [];
        foreach ($sources as $s) {
            $url = trim((string) ($s['url'] ?? ''));
            if (empty($url) || isset($seen[$url])) continue;
            $seen[$url] = true;
            $unique[] = [
                'title' => trim((string) ($s['title'] ?? $url)),
                'url' => $url,
                'type' => $s['type'] ?? 'web'
            ];
            if (count($unique) >= 5) break;
        }
        return $unique;
    }

    /**
     * Groq API Çağrısı (GPT-OSS-120B / Qwen 3.8 - Ücretsiz & Çok Yüksek Limit)
     */
    protected function callGroq(string $apiKey, string $systemPrompt, string $userPrompt): array
    {
        $url = "https://api.groq.com/openai/v1/chat/completions";
        $models = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'groq/compound', 'openai/gpt-oss-20b'];

        foreach ($models as $model) {
            try {
                $payload = [
                    'model' => $model,
                    'messages' => [
                        ['role' => 'system', 'content' => $systemPrompt],
                        ['role' => 'user', 'content' => $userPrompt]
                    ],
                    'temperature' => 0.4,
                    'max_tokens' => 1000
                ];

                $response = $this->client->post($url, [
                    'json' => $payload,
                    'headers' => [
                        'Authorization' => 'Bearer ' . $apiKey,
                        'Content-Type' => 'application/json'
                    ]
                ]);

                $data = json_decode($response->getBody()->getContents(), true);
                $caption = $data['choices'][0]['message']['content'] ?? '';

                // Eğer <think> tagleri içeriyorsa temizle
                $caption = preg_replace('/<think>.*?<\/think>/is', '', $caption);
                $caption = trim($caption);

                if (!empty($caption)) {
                    return ['success' => true, 'caption' => $caption, 'source' => 'groq'];
                }
            } catch (\Exception $e) {
                // Sıradaki modeli dene
            }
        }

        return ['success' => false, 'error' => 'Groq modellerinden yanıt alınamadı'];
    }

    /**
     * OpenRouter API Çağrısı
     */
    protected function callOpenRouter(string $apiKey, string $systemPrompt, string $userPrompt): array
    {
        $url = "https://openrouter.ai/api/v1/chat/completions";

        $payload = [
            'model' => 'meta-llama/llama-3.3-70b-instruct:free',
            'messages' => [
                ['role' => 'system', 'content' => $systemPrompt],
                ['role' => 'user', 'content' => $userPrompt]
            ],
            'temperature' => 0.4,
            'max_tokens' => 1000
        ];

        $response = $this->client->post($url, [
            'json' => $payload,
            'headers' => [
                'Authorization' => 'Bearer ' . $apiKey,
                'HTTP-Referer' => Brand::get()['url'],
                'X-Title' => Brand::get()['hashtag'] . ' Social Share',
                'Content-Type' => 'application/json'
            ]
        ]);

        $data = json_decode($response->getBody()->getContents(), true);
        $caption = $data['choices'][0]['message']['content'] ?? '';

        if (empty($caption)) {
            return ['success' => false, 'error' => 'OpenRouter boş yanıt döndürdü'];
        }

        return ['success' => true, 'caption' => trim($caption), 'source' => 'openrouter'];
    }

    /**
     * Şehir ve Yıl bilgisini ayrıştırıp temizler.
     */
    protected function parseCityAndYear(string $rawSehir, string $defaultYear): array
    {
        $cleanCity = trim($rawSehir);
        $cleanYear = trim($defaultYear);

        if (str_contains($cleanCity, '/')) {
            $parts = explode('/', $cleanCity);
            $cleanCity = trim($parts[0]);
            $yearPart = trim(end($parts));
            if (!empty($yearPart)) {
                $cleanYear = $yearPart;
            }
        }

        // Yılın başına tek tırnak ekleme ('26 gibi)
        if (preg_match('/^(\d{2})$/', $cleanYear, $m)) {
            $cleanYear = "'" . $m[1];
        } elseif (preg_match('/^\d{4}$/', $cleanYear)) {
            $cleanYear = "'" . substr($cleanYear, -2);
        }

        return [
            'city' => $cleanCity,
            'year' => $cleanYear
        ];
    }

    protected function generateRuleBasedCaption(
        string $sirket,
        string $plaka,
        string $model,
        string $cleanCity,
        string $yazar,
        string $cleanYear,
        string $length,
        string $trivia
    ): array {
        $tagSirket = preg_replace('/[^a-zA-Z0-9çğıöşüÇĞİÖŞÜ]/u', '', $sirket);
        $tagPlaka = preg_replace('/[^a-zA-Z0-9]/', '', $plaka);
        
        $tagModel = '';
        if (!empty($model)) {
            $tagModel = preg_replace('/[^a-zA-Z0-9çğıöşüÇĞİÖŞÜ]/u', '', $model);
        }

        // Hashtag listesi
        $tags = [];
        if ($tagSirket) $tags[] = "#{$tagSirket}";
        if ($tagPlaka) $tags[] = "#{$tagPlaka}";
        if (!empty($model)) {
            if (preg_match('/(Mercedes-Benz|MAN|Scania|Volvo|Ford|Neoplan|Setra|TEMSA|DAF|Otokar|Isuzu|Iveco)/i', $model, $bm)) {
                $brandClean = preg_replace('/[^a-zA-Z0-9]/', '', $bm[0]);
                $tags[] = "#{$brandClean}";
            }
        }
        if ($tagModel && !in_array("#{$tagModel}", $tags, true)) {
            $tags[] = "#{$tagModel}";
        }
        $tags[] = '#' . Brand::get()['hashtag'];
        $tagString = implode(' ', array_unique($tags));

        // Şehir ekini düzgün Türkçe ses uyumuna göre oluştur
        $konumEki = 'yollarda';
        if (!empty($cleanCity)) {
            $lastLetter = mb_strtolower(mb_substr($cleanCity, -1));
            // Son sesli harfe bak
            preg_match_all('/[aıoueiöü]/iu', $cleanCity, $matches);
            $lastVowel = !empty($matches[0]) ? mb_strtolower(end($matches[0])) : 'a';
            $suffix = in_array($lastVowel, ['a', 'ı', 'o', 'u']) ? "'da" : "'de";
            if (in_array($lastLetter, ['f', 's', 't', 'k', 'ç', 'ş', 'h', 'p'])) {
                $suffix = in_array($lastVowel, ['a', 'ı', 'o', 'u']) ? "'ta" : "'te";
            }
            $konumEki = "{$cleanCity}{$suffix}";
        }

        if ($length === 'short') {
            $aiText = "{$sirket} filosuna ait {$model}, {$konumEki} objektiflerimize yansıyor.";
        } elseif ($length === 'long' || $length === 'web') {
            $aiText = "{$sirket} filosunda hizmet veren {$model}, {$konumEki} gerçekleştirilen çekimle arşivimizdeki yerini alıyor.\n\nSektörün dinamiklerini ve karayolu yolcu taşımacılığının seçkin araçlarını belgelemeye devam ediyoruz.";
        } else {
            $aiText = "{$sirket} filosuna ait {$model}, {$konumEki} objektiflerimize yansıyor.";
        }

        $header = "{$sirket}" . ($model ? " & {$model}" : "");
        $moreInfo = Brand::get()['more_info'];
        
        $kunye = "> " . $sirket . ($plaka ? " | {$plaka}" : "") . "\n"
               . ($model ? "> {$model}\n" : "")
               . "📌 " . ($cleanCity ?: 'Bilinmiyor') . " / {$cleanYear}\n\n"
               . "📸: " . ($yazar ?: Brand::get()['name']) . "\n\n"
               . $tagString;

        $parts = [$header, $aiText];
        if (!empty($trivia)) {
            $parts[] = trim($trivia);
        }
        $parts[] = $moreInfo;
        $parts[] = $kunye;

        $finalCaption = implode("\n\n", $parts);

        return [
            'success' => true,
            'caption' => trim($finalCaption),
            'source' => 'rule_based'
        ];
    }
}
