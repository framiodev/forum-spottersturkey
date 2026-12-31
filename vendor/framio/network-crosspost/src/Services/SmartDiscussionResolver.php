<?php

namespace Framio\NetworkCrosspost\Services;

use Flarum\Discussion\Discussion;
use Flarum\Settings\SettingsRepositoryInterface;
use GuzzleHttp\Client;
use Illuminate\Support\Arr;

/**
 * Hedef sitede manuel tartışma eşleşmesi (discussion_map) yoksa,
 * gönderinin yılına (dinamik Güncel/Arşiv kuralı), marka/model bilgisine ve
 * künyedeki firma adına (AI ile Şehirlerarası / Turizm / Servis sınıflandırması)
 * göre hedef sitedeki en uygun tartışmayı otonom olarak bulur.
 */
class SmartDiscussionResolver
{
    private const KNOWN_BRANDS = [
        'mercedes-benz', 'mercedes', 'temsa', 'setra', 'neoplan', 'man',
        'otokar', 'bmc', 'iveco', 'ford', 'isuzu', 'karsan', 'scania',
        'volvo', 'van hool', 'vanhool', 'irizar', 'güleryüz', 'guleryuz',
        'akıa', 'akia', 'bozankaya', 'yutong', 'king long', 'higer', 'magirus',
    ];

    public function __construct(
        protected SettingsRepositoryInterface $settings
    ) {
    }

    /**
     * @param string $sourceTitle  Kaynak tartışma başlığı
     * @param string $bodyContent  Gönderi metni (künye dahil)
     * @param array  $attachments  Ekler (EXIF verisi içerebilir)
     */
    public function resolve(string $sourceTitle, string $bodyContent, array $attachments = []): ?Discussion
    {
        $photoYear = $this->extractYear($bodyContent, $attachments);
        $currentYear = (int) date('Y');
        // Dinamik kural: bu yıl ve bir önceki yıl = Güncel; en az 2 yıl öncesi = Arşiv
        $isArchive = $photoYear !== null && $photoYear <= ($currentYear - 2);

        $company = $this->extractCompany($bodyContent);
        [$brand, $model] = $this->extractBrandAndModel($sourceTitle, $bodyContent);
        $vehicleGroup = $this->detectVehicleGroup($sourceTitle, $bodyContent, $brand, $model);

        if ($brand === '' && $model === '') {
            return null;
        }

        // Firma adından araç türünü (sehirlerarasi | turizm | servis) AI veya anahtar kelimeyle belirle (sadece otobüslerde)
        $busCategory = ($vehicleGroup !== 'truck' && $company !== '') ? $this->classifyCompanyCategory($company) : null;

        // 0a. Önce hedef sitenin kendi "Marka-Model -> Tartışma" tablosuna (framio_media_taxonomies) bak (hem Güncel hem Arşiv için)
        $taxMatch = $this->resolveFromMediaTaxonomy($brand, $model, $busCategory, $isArchive);
        if ($taxMatch !== null) {
            return $taxMatch;
        }

        // Hedef sitedeki aday tartışmaları çek (hem marka hem model adıyla birlikte ara; çünkü bazı sitelerde marka etikette, model başlıkta olur)
        $candidates = Discussion::query()
            ->with('tags.parent')
            ->where(function ($q) use ($brand, $model) {
                if ($brand !== '') {
                    $q->orWhere('title', 'LIKE', '%' . $brand . '%');
                }
                if ($model !== '') {
                    $q->orWhere('title', 'LIKE', '%' . $model . '%');
                    $firstWord = explode(' ', $model)[0] ?? '';
                    if (strlen($firstWord) >= 3 && $firstWord !== $model) {
                        $q->orWhere('title', 'LIKE', '%' . $firstWord . '%');
                    }
                }
            })
            ->limit(80)
            ->get();

        if ($candidates->isEmpty()) {
            return null;
        }

        // 0. KESİN FİLTRE: Güncel gönderi ASLA "Arşiv İçerikleri"ne gitmez; Arşiv gönderisi sadece Arşiv'e gider
        $filtered = $candidates->filter(fn (Discussion $c) => $this->isArchiveDiscussion($c, $brand, $model) === $isArchive)->values();
        if ($filtered->isEmpty()) {
            return null;
        }

        // 0b. Otobüs vs Çekici/TIR/Kamyon ayrımı (özellikle Mercedes-Benz / MAN gibi ortak markalar için)
        if ($vehicleGroup !== null) {
            $groupFiltered = $filtered->filter(function (Discussion $c) use ($vehicleGroup) {
                $candGroup = $this->candidateVehicleGroup($c);
                return $candGroup === null || $candGroup === $vehicleGroup;
            })->values();
            if ($groupFiltered->isNotEmpty()) {
                $filtered = $groupFiltered;
            }
        }
        // 0c. Seri numarası KESİN FİLTRESİ (örn. "S 516" -> 500 serisi; 400/300 serisi adaylardan tamamen elenir)
        $modelNorm = $this->normalize($model);
        if ($modelNorm !== '' && preg_match('/\b([1-9])\d{2}\b/', $modelNorm, $sm)) {
            $expectedSeries = $sm[1] . '00';
            $seriesFiltered = $filtered->filter(function (Discussion $c) use ($expectedSeries) {
                $t = $this->normalize($c->title);
                if (preg_match('/\b([1-9]00)\b/', $t, $tm)) {
                    return $tm[1] === $expectedSeries;
                }
                return true;
            })->values();
            if ($seriesFiltered->isNotEmpty()) {
                $filtered = $seriesFiltered;
            }
        }
        $candidates = $filtered;

        // 1. Önce sitenin AI API'si (Gemini) ile aday tartışmalar arasından kesin eşleşme seçmeyi dene
        $aiMatch = $this->pickCandidateWithAi($candidates, $sourceTitle, $bodyContent, $photoYear, $isArchive, $company, $busCategory);
        if ($aiMatch !== null) {
            return $aiMatch;
        }

        // 2. AI erişilemezse veya emin değilse puanlama motoruyla karar ver
        $bestDiscussion = null;
        $bestScore = 0;

        foreach ($candidates as $cand) {
            $score = $this->scoreCandidate($cand, $brand, $model, $isArchive, $busCategory);
            if ($score > $bestScore) {
                $bestScore = $score;
                $bestDiscussion = $cand;
            }
        }

        // Yeterli güven eşiği yoksa yanlış konuya atmak yerine null dön (taslak olarak kaydedilsin)
        return $bestScore >= 50 ? $bestDiscussion : null;
    }

    protected function pickCandidateWithAi(
        $candidates,
        string $sourceTitle,
        string $bodyContent,
        ?int $photoYear,
        bool $isArchive,
        string $company,
        ?string $busCategory
    ): ?Discussion {
        $apiKey = trim((string) $this->settings->get('framio-upload-exif.ai_api_key', ''));
        $provider = trim((string) $this->settings->get('framio-upload-exif.ai_provider', 'gemini'));
        if ($apiKey === '' || ($provider !== 'gemini' && $provider !== '' && $provider !== 'default')) {
            return null;
        }

        $lines = [];
        $byId = [];
        foreach ($candidates->take(25) as $cand) {
            $byId[(int) $cand->id] = $cand;
            $tagNames = [];
            if ($cand->relationLoaded('tags') && $cand->tags) {
                foreach ($cand->tags as $t) {
                    $tagNames[] = $t->name;
                }
            }
            $lines[] = sprintf('ID=%d | Başlık: %s | Etiketler: %s', $cand->id, $cand->title, implode(', ', $tagNames));
        }

        $eraText = $isArchive ? 'ARŞİV (en az 2 yıl öncesi)' : 'GÜNCEL (bu yıl veya geçen yıl)';
        $catText = $busCategory ?: 'bilinmiyor';
        $excerpt = mb_substr(preg_replace('/\[[^\]]+\]/', '', $bodyContent), 0, 300);

        $prompt = "Bir ulaşım/otobüs forumunda aşağıdaki gönderinin paylaşılacağı en doğru tartışma ID'sini seç.\n"
            . "Kaynak Başlık: {$sourceTitle}\n"
            . "Firma: " . ($company ?: 'bilinmiyor') . " (Tahmini Kategori: {$catText})\n"
            . "Fotoğraf Yılı: " . ($photoYear ?: 'bilinmiyor') . " -> Dönem Kuralı: {$eraText}\n"
            . "İçerik Özeti: {$excerpt}\n\n"
            . "Aday Tartışmalar:\n" . implode("\n", $lines) . "\n\n"
            . "Kurallar:\n"
            . "- Dönem ARŞİV ise mutlaka Arşiv etiketli/başlıklı konuyu seç.\n"
            . "- Dönem GÜNCEL ise Arşiv OLMAYAN güncel konuyu seç.\n"
            . "- Etiketlerde Şehirlerarası / Turizm / Servis ayrımı varsa firmanın türüne uygun olanı seç.\n"
            . "- Hiçbir aday uygun değilse sadece 0 yaz.\n"
            . "Sadece seçtiğin tartışmanın sayısal ID'sini yaz, başka hiçbir şey yazma.";

        try {
            $client = new Client(['timeout' => 10.0, 'connect_timeout' => 4.0, 'http_errors' => false, 'verify' => false]);
            $resp = $client->post(
                'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent',
                [
                    'headers' => ['x-goog-api-key' => $apiKey],
                    'json' => [
                        'contents' => [['parts' => [['text' => $prompt]]]],
                        'generationConfig' => ['temperature' => 0, 'maxOutputTokens' => 16],
                    ],
                ]
            );
            if ($resp->getStatusCode() === 200) {
                $data = json_decode((string) $resp->getBody(), true);
                $txt = trim((string) Arr::get($data, 'candidates.0.content.parts.0.text', ''));
                if (preg_match('/\b(\d+)\b/', $txt, $m)) {
                    $pickedId = (int) $m[1];
                    if ($pickedId > 0 && isset($byId[$pickedId])) {
                        return $byId[$pickedId];
                    }
                }
            }
        } catch (\Throwable $e) {
            return null;
        }

        return null;
    }

    protected function detectVehicleGroup(string $sourceTitle, string $body, string $brand, string $model): ?string
    {
        $norm = $this->normalize($sourceTitle . ' ' . $body . ' ' . $brand . ' ' . $model);

        $truckKeywords = [
            'actros', 'axor', 'arocs', 'atego', 'tgx', 'tgs', 'tga', 'f-max', 'fmax',
            'cargo', 'stralis', 's-way', 'sway', 'hi-way', 'xf', 'xg', 'cf', 'fh16', 'fh ',
            'fm ', 'scania r', 'scania s', 'scania g', 'scania p', 'cekici', 'kamyon', 'tir ',
        ];
        foreach ($truckKeywords as $kw) {
            if (str_contains($norm, $kw)) {
                return 'truck';
            }
        }

        $busKeywords = [
            'travego', 'tourismo', 'intouro', 'conecto', 'citaro', 'safir', 'maraton',
            'prestij', 'avenue', 'setra', 'neoplan', 'cityliner', 'starliner', 'skyliner',
            'tourliner', 'lions coach', 'lion\'s coach', 'fortuna', 'sultan', 'doruk',
            'kent', 'procity', 'novociti', 'atak', 'jest', 'otobus',
        ];
        foreach ($busKeywords as $kw) {
            if (str_contains($norm, $kw)) {
                return 'bus';
            }
        }

        return null;
    }

    protected function candidateVehicleGroup(Discussion $cand): ?string
    {
        $tagText = $this->normalize($cand->title);
        if ($cand->relationLoaded('tags') && $cand->tags) {
            foreach ($cand->tags as $tag) {
                $tagText .= ' ' . $this->normalize((string) $tag->name) . ' ' . $this->normalize((string) $tag->slug);
                if ($tag->parent) {
                    $tagText .= ' ' . $this->normalize((string) $tag->parent->name) . ' ' . $this->normalize((string) $tag->parent->slug);
                }
            }
        }
        $hasTruck = str_contains($tagText, 'cekici') || str_contains($tagText, 'kamyon') || str_contains($tagText, 'tir');
        $hasBus = str_contains($tagText, 'otobus');
        if ($hasTruck && !$hasBus) return 'truck';
        if ($hasBus && !$hasTruck) return 'bus';
        return null;
    }

    protected function isArchiveDiscussion(Discussion $cand, string $brand, string $model): bool
    {
        $titleNorm = $this->normalize($cand->title);
        $tagText = '';
        if ($cand->relationLoaded('tags') && $cand->tags) {
            foreach ($cand->tags as $tag) {
                $tagText .= ' ' . $this->normalize((string) $tag->name) . ' ' . $this->normalize((string) $tag->slug);
                if ($tag->parent) {
                    $tagText .= ' ' . $this->normalize((string) $tag->parent->name) . ' ' . $this->normalize((string) $tag->parent->slug);
                }
            }
        }
        $brandNorm = $this->normalize($brand);
        $isBrandOnlyTitle = $brandNorm !== '' && $model !== '' && ($titleNorm === $brandNorm || trim(str_replace($brandNorm, '', $titleNorm)) === '');
        return str_contains($tagText, 'arsiv') || str_contains($titleNorm, 'arsiv') || $isBrandOnlyTitle;
    }

    protected function scoreCandidate(
        Discussion $cand,
        string $brand,
        string $model,
        bool $isArchive,
        ?string $busCategory
    ): int {
        $titleNorm = $this->normalize($cand->title);
        $tagText = '';
        if ($cand->relationLoaded('tags') && $cand->tags) {
            foreach ($cand->tags as $tag) {
                $tagText .= ' ' . $this->normalize((string) $tag->name) . ' ' . $this->normalize((string) $tag->slug);
                if ($tag->parent) {
                    $tagText .= ' ' . $this->normalize((string) $tag->parent->name) . ' ' . $this->normalize((string) $tag->parent->slug);
                }
            }
        }

        // Ulaşım Arşiv'de yalnızca marka adından oluşan başlıklar (örn. "TEMSA", "Setra") Arşiv başlığıdır
        $brandNorm = $this->normalize($brand);
        $modelNorm = $this->normalize($model);
        $isBrandOnlyTitle = $brandNorm !== '' && ($titleNorm === $brandNorm || trim(str_replace($brandNorm, '', $titleNorm)) === '');

        $candIsArchive = str_contains($tagText, 'arsiv') || str_contains($titleNorm, 'arsiv') || $isBrandOnlyTitle;
        $score = 0;

        // 1. Güncel / Arşiv uyumu (çok kritik)
        if ($candIsArchive === $isArchive) {
            $score += 40;
        } else {
            $score -= 60;
        }

        // 2. Marka & Model uyumu
        if ($brandNorm !== '' && str_contains($titleNorm, $brandNorm)) {
            $score += 25;
        }
        if ($modelNorm !== '' && str_contains($titleNorm, $modelNorm)) {
            $score += 45;
        } elseif (!$isArchive && $modelNorm !== '') {
            // Güncel gönderide model adı eşleşmiyorsa (örn. "TEMSA Maraton" yerine sadece "TEMSA") ağır ceza ver
            $score -= 50;
        } elseif ($isArchive && $brandNorm !== '' && str_contains($titleNorm, $brandNorm)) {
            // Arşiv gönderisinde marka bazlı başlık idealdir
            $score += 20;
        }

        // 2b. Seri numarası uyumu (örn. "S 516" -> 500 serisi, "S 415" -> 400 serisi; 500 serisi ASLA 400'e gitmez)
        if ($modelNorm !== '' && preg_match('/\b([1-9])\d{2}\b/', $modelNorm, $sm)) {
            $expectedSeries = $sm[1] . '00';
            if (preg_match('/\b([1-9]00)\b/', $titleNorm, $tm)) {
                if ($tm[1] === $expectedSeries) {
                    $score += 55;
                } else {
                    $score -= 90;
                }
            }
        }

        // 3. Şehirlerarası / Turizm / Servis kategori uyumu (Ulaşım Arşiv yapısı)
        if ($busCategory !== null && $tagText !== '') {
            $hasCategoryTags = str_contains($tagText, 'sehirlerarasi')
                || str_contains($tagText, 'turizm')
                || str_contains($tagText, 'servis');

            if ($hasCategoryTags) {
                if (str_contains($tagText, $busCategory)) {
                    $score += 25;
                } else {
                    $score -= 20;
                }
            }
        }

        return $score;
    }

    /**
     * Hedef sitedeki framio_media_taxonomies (tartışmaya özel marka-model eşleştirmesi)
     * tablosundan discussion_id eşleşmesini doğrudan bulur.
     */
    protected function resolveFromMediaTaxonomy(string $brand, string $model, ?string $busCategory, bool $isArchive): ?Discussion
    {
        if (!class_exists(\Framio\UploadExif\Database\MediaTaxonomy::class)) {
            return null;
        }
        try {
            $rows = \Framio\UploadExif\Database\MediaTaxonomy::query()
                ->whereNotNull('discussion_id')
                ->where('discussion_id', '>', 0)
                ->get();

            $brandNorm = $this->normalize($brand);
            $modelNorm = $this->normalize($model);
            $bestDisc = null;
            $bestScore = 0;

            foreach ($rows as $row) {
                $rb = $this->normalize((string) $row->brand);
                $rm = $this->normalize((string) $row->model);
                $rc = $this->normalize((string) ($row->category . ' ' . $row->tag_slug));

                $score = 0;
                if ($brandNorm !== '' && $rb !== '' && (str_contains($rb, $brandNorm) || str_contains($brandNorm, $rb))) {
                    $score += 30;
                }
                if ($modelNorm !== '' && $rm !== '' && (str_contains($rm, $modelNorm) || str_contains($modelNorm, $rm))) {
                    $score += 50;
                }
                if ($busCategory !== null && $rc !== '' && str_contains($rc, $busCategory)) {
                    $score += 20;
                }

                if ($score >= 50 && $score > $bestScore) {
                    $disc = Discussion::with('tags.parent')->find((int) $row->discussion_id);
                    if ($disc && $this->isArchiveDiscussion($disc, $brand, $model) === $isArchive) {
                        $bestScore = $score;
                        $bestDisc = $disc;
                    }
                }
            }

            if ($bestDisc !== null) {
                return $bestDisc;
            }
        } catch (\Throwable $e) {
        }

        return null;
    }

    /** EXIF verisi (öncelikli) veya künye metninden 4 haneli çekim yılını çıkarır */
    public function extractYear(string $body, array $attachments = []): ?int
    {
        $currentYear = (int) date('Y');

        // 1. ÖNCELİK: EXIF DateTimeOriginal
        foreach ($attachments as $att) {
            $exif = Arr::get($att, 'exif_data');
            if (is_string($exif)) {
                $exif = json_decode($exif, true);
            }
            if (is_array($exif)) {
                $dt = (string) (Arr::get($exif, 'DateTimeOriginal') ?: Arr::get($exif, 'date') ?: '');
                if (preg_match('/\b((?:19|20)\d{2})\b/', $dt, $m)) {
                    return (int) $m[1];
                }
            }
        }

        // 2. YEDEK: Künyede "'23", "/ '23", "/ 2023" formatları
        if (preg_match('/\/\s*[\'’]?(\d{2})\b/u', $body, $m)) {
            $yy = (int) $m[1];
            $year = $yy <= ($currentYear % 100) + 1 ? (2000 + $yy) : (1900 + $yy);
            if ($year >= 1950 && $year <= $currentYear + 1) {
                return $year;
            }
        }
        if (preg_match('/(?:\/|Yıl|Tarih)\s*[:\-]?\s*((?:19|20)\d{2})\b/iu', $body, $m)) {
            $year = (int) $m[1];
            if ($year >= 1950 && $year <= $currentYear + 1) {
                return $year;
            }
        }

        return null;
    }

    /** Künyedeki ilk satırdan firma adını çıkarır (örn. "• Diyarbakır Barış | 21 AAK 309" -> "Diyarbakır Barış") */
    public function extractCompany(string $body): string
    {
        if (preg_match('/(?:^|\n)\s*[•\-\*]\s*([^|\r\n]{2,60})\s*\|/u', $body, $m)) {
            return trim(preg_replace('/[*_`]/', '', $m[1]));
        }
        return '';
    }

    /** Kaynak başlık veya künyeden [marka, model] çıkarır */
    public function extractBrandAndModel(string $sourceTitle, string $body): array
    {
        $text = $sourceTitle;
        // Künyenin 2. maddesi genelde "Marka Model" olur (örn. "• Setra S 516 HD/2"); yalnızca şehir/yıl satırını ("Ankara / '21") atla
        if (preg_match_all('/(?:^|\n)\s*[•\-\*]\s*([^\r\n]+)/u', $body, $matches) && count($matches[1]) >= 2) {
            $line2 = trim(preg_replace('/[*_`]/', '', $matches[1][1]));
            if ($line2 !== '' && !preg_match('/\/\s*[\'’]?\d{2,4}\b/', $line2)) {
                $text = $line2 . ' ' . $sourceTitle;
            }
        }

        $norm = $this->normalize($text);
        $foundBrand = '';
        foreach (self::KNOWN_BRANDS as $b) {
            $bNorm = $this->normalize($b);
            if (str_contains($norm, $bNorm)) {
                $foundBrand = $b;
                break;
            }
        }

        $model = '';
        if ($foundBrand !== '') {
            $after = preg_replace('/^.*?' . preg_quote($foundBrand, '/') . '\s*/iu', '', $text, 1);
            $after = preg_split('/[\/|\-–,(\r\n]/u', trim((string) $after))[0] ?? '';
            $words = preg_split('/\s+/', trim($after));
            $model = trim(implode(' ', array_slice($words, 0, 2)));
        }

        return [$foundBrand, $model];
    }

    /**
     * Firma adını site ayarlarındaki AI API (Gemini) ile sınıflandırır:
     * 'sehirlerarasi' | 'turizm' | 'servis'
     */
    public function classifyCompanyCategory(string $company): ?string
    {
        $norm = $this->normalize($company);

        // 1. Önce sitenin tanımlı AI API'sini dene (Gemini)
        $apiKey = trim((string) $this->settings->get('framio-upload-exif.ai_api_key', ''));
        $provider = trim((string) $this->settings->get('framio-upload-exif.ai_provider', 'gemini'));

        if ($apiKey !== '' && ($provider === 'gemini' || $provider === '' || $provider === 'default')) {
            try {
                $client = new Client(['timeout' => 8.0, 'connect_timeout' => 4.0, 'http_errors' => false, 'verify' => false]);
                $prompt = "Türkiye'deki şu otobüs/ulaşım firmasının ana faaliyet alanı nedir? Firma: \"{$company}\". "
                    . "Sadece şu 3 kelimeden tek birini yaz, başka hiçbir şey yazma: sehirlerarasi, turizm, servis";

                $resp = $client->post(
                    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent',
                    [
                        'headers' => ['x-goog-api-key' => $apiKey],
                        'json' => [
                            'contents' => [['parts' => [['text' => $prompt]]]],
                            'generationConfig' => ['temperature' => 0, 'maxOutputTokens' => 16],
                        ],
                    ]
                );

                if ($resp->getStatusCode() === 200) {
                    $data = json_decode((string) $resp->getBody(), true);
                    $ans = $this->normalize((string) Arr::get($data, 'candidates.0.content.parts.0.text', ''));
                    if (str_contains($ans, 'sehirlerarasi')) return 'sehirlerarasi';
                    if (str_contains($ans, 'servis')) return 'servis';
                    if (str_contains($ans, 'turizm')) return 'turizm';
                }
            } catch (\Throwable $e) {
                // AI erişilemezse yerel anahtar kelime yedeğine düş
            }
        }

        // 2. Yerel anahtar kelime yedeği
        if (str_contains($norm, 'servis') || str_contains($norm, 'personel') || str_contains($norm, 'okul') || str_contains($norm, 'tasimacilik')) {
            return 'servis';
        }
        if (str_contains($norm, 'seyahat') || str_contains($norm, 'ekspres') || str_contains($norm, 'metro') || str_contains($norm, 'kamil koc') || str_contains($norm, 'pamukkale') || str_contains($norm, 'ulusoy') || str_contains($norm, 'varan') || str_contains($norm, 'nilufer') || str_contains($norm, 'baris') || str_contains($norm, 'diyarbakir') || str_contains($norm, 'van golu') || str_contains($norm, 'best van')) {
            return 'sehirlerarasi';
        }
        if (str_contains($norm, 'turizm') || str_contains($norm, 'tur') || str_contains($norm, 'travel')) {
            return 'turizm';
        }

        return null;
    }

    protected function normalize(string $text): string
    {
        $map = [
            'Ç' => 'c', 'ç' => 'c', 'Ğ' => 'g', 'ğ' => 'g',
            'İ' => 'i', 'I' => 'i', 'ı' => 'i', 'Ö' => 'o', 'ö' => 'o',
            'Ş' => 's', 'ş' => 's', 'Ü' => 'u', 'ü' => 'u',
        ];
        return strtolower(strtr(trim($text), $map));
    }
}
