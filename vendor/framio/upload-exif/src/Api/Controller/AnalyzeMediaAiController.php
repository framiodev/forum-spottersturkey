<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Flarum\Settings\SettingsRepositoryInterface;
use GuzzleHttp\Client;
use Illuminate\Support\Arr;
use Framio\UploadExif\Ai\VisionAnalyzer;
use Framio\UploadExif\Ai\VisionHistory;

class AnalyzeMediaAiController implements RequestHandlerInterface
{
    public function __construct(protected SettingsRepositoryInterface $settings, protected VisionAnalyzer $vision, protected VisionHistory $history, protected \Framio\UploadExif\Ai\VisionSimilarity $similarity, protected \Framio\UploadExif\Ai\VisionLocation $location, protected \Framio\UploadExif\Ai\ModelRefs $refs)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $body = $request->getParsedBody() ?: [];
        $file = $request->getUploadedFiles()['image'] ?? null;
        $imageUrl = Arr::get($body, 'image_url');

        // Yapılandırılmamış ya da kapalıysa sessizce geç: yükleme akışı etkilenmez
        if (!$this->vision->enabled()) {
            return new JsonResponse(['success' => false, 'reason' => 'disabled']);
        }
        $candidates = $this->vision->candidates($actor);
        if (!$candidates) {
            return new JsonResponse(['success' => false, 'reason' => 'not_configured']);
        }

        $bytes = null;
        $mimeType = 'image/jpeg';
        if ($file && $file->getError() === UPLOAD_ERR_OK) {
            $bytes = (string) $file->getStream();
            $mimeType = $file->getClientMediaType() ?: $mimeType;
        } elseif ($imageUrl && preg_match('#^https?://#i', $imageUrl)) {
            try {
                $bytes = (string) (new Client(['timeout' => 5.0]))->get($imageUrl)->getBody();
            } catch (\Throwable $e) {
                return new JsonResponse(['success' => false, 'error' => 'Görsel adresinden alınamadı.']);
            }
        }
        if (!$bytes) {
            return new JsonResponse(['success' => false, 'error' => 'Analiz edilecek görsel bulunamadı.']);
        }

        // Kategori Şeması Tespiti (tag_slug veya discussion_id üzerinden)
        $tagSlug = Arr::get($body, 'tag_slug');
        $discussionId = Arr::get($body, 'discussion_id');
        $schema = null;

        if ($discussionId) {
            $schemas = \Framio\UploadExif\Database\MediaCategorySchema::all();
            foreach ($schemas as $s) {
                $tagSlugs = $s->tag_slugs;
                if (is_array($tagSlugs) && in_array('url:' . $discussionId, $tagSlugs)) {
                    $schema = $s;
                    break;
                }
            }
        }

        if (!$schema && $tagSlug) {
            $schemas = \Framio\UploadExif\Database\MediaCategorySchema::all();
            foreach ($schemas as $s) {
                $tagSlugs = $s->tag_slugs;
                if (is_array($tagSlugs) && in_array($tagSlug, $tagSlugs)) {
                    $schema = $s;
                    break;
                }
            }
            if (!$schema) {
                $tag = \Flarum\Tags\Tag::where('slug', $tagSlug)->first();
                if ($tag && $tag->parent_id) {
                    $parentTag = \Flarum\Tags\Tag::find($tag->parent_id);
                    if ($parentTag) {
                        foreach ($schemas as $s) {
                            $tagSlugs = $s->tag_slugs;
                            if (is_array($tagSlugs) && in_array($parentTag->slug, $tagSlugs)) {
                                $schema = $s;
                                break;
                            }
                        }
                    }
                }
            }
        }

        // Dinamik veya Varsayılan Prompt Hazırlama
        $fieldsConfig = $schema ? $schema->fields_config : null;
        if (is_string($fieldsConfig)) {
            $fieldsConfig = json_decode($fieldsConfig, true);
        }

        if (!empty($fieldsConfig) && is_array($fieldsConfig)) {
            $schemaFieldsPrompt = [];
            foreach ($fieldsConfig as $f) {
                $key = $f['key'] ?? '';
                $label = $f['label'] ?? $key;
                if (empty($key)) continue;

                // Alan bazlı AI sorusu/talimatı varsa onu kullan
                $aiInstruction = !empty($f['ai_prompt']) ? trim($f['ai_prompt']) : null;
                if (!$aiInstruction) {
                    // Varsayılan alan açıklamaları
                    switch ($key) {
                        case 'company':
                            $aiInstruction = 'Araç üzerindeki firma, operatör veya kurum adı (Örn: Varan, Kamil Koç, ESHOT, İETT, THY, TCDD). Bulunamazsa boş bırak.';
                            break;
                        case 'plate':
                            $aiInstruction = 'Araç plakası (Örn: 34 ABC 123, 06 CDL 37. Uçaksa TC-xxx kuyruk tescili, trense lokomotif no). Net değilse boş bırak.';
                            break;
                        case 'brand':
                            $aiInstruction = 'Araç markası (Örn: Mercedes-Benz, MAN, Setra, Otokar, BMC, Temsa, Boeing, Airbus).';
                            break;
                        case 'model':
                            $aiInstruction = 'Araç modeli (Örn: Tourismo 16 RHD, Travego 15 SHD, Conecto, Lion\'s Coach, B737-800).';
                            break;
                        case 'location':
                        case 'location_guess':
                            $aiInstruction = 'Aracın bulunduğu şehir, otogar, havalimanı veya gar (Örn: Ankara AŞTİ, İstanbul Otogarı, İGA).';
                            break;
                        case 'year':
                        case 'year_guess':
                            $aiInstruction = 'Aracın tahmini model/üretim yılı (Örn: 2024, 2022).';
                            break;
                        case 'city':
                            $aiInstruction = 'Aracın bağlı olduğu veya bulunduğu şehir adı (Örn: Ankara, İstanbul, İzmir).';
                            break;
                        case 'route':
                            $aiInstruction = 'Hat numarası veya güzergah (Örn: 504, 104-1, Kadıköy-Tavşantepe).';
                            break;
                        case 'fleetCode':
                            $aiInstruction = 'Araç kapı/filo numarası (Örn: 06-1234, M-105).';
                            break;
                        default:
                            $aiInstruction = "Görselden '{$label}' bilgisini tespit et. Bulunamazsa boş bırak.";
                            break;
                    }
                }

                $schemaFieldsPrompt[] = "  \"{$key}\": \"{$aiInstruction}\"";
            }
            $existingKeys = array_column($fieldsConfig, 'key');
            if (!in_array('city', $existingKeys, true)) {
                $schemaFieldsPrompt[] = '  "city": "Çekim yapılan il (ör. İstanbul, Ankara; emin değilsen boş)"';
            }
            if (!in_array('place', $existingKeys, true)) {
                $schemaFieldsPrompt[] = '  "place": "Çekim yapılan spesifik yer/otogar/semt (ör. Esenler Otogarı, AŞTİ; emin değilsen boş)"';
            }
            if (!in_array('location_confidence', $existingKeys, true)) {
                $schemaFieldsPrompt[] = '  "location_confidence": "high|medium|low"';
            }

            $fieldsJsonExample = "{\n" . implode(",\n", $schemaFieldsPrompt) . "\n}";
            $categoryName = $schema->name ?? 'Ulaşım Aracı';
            $promptText = "Sen '{$categoryName}' kategorisindeki ulaşım araçları ve fotoğrafları konusunda uzman bir yapay zeka analiz motorusun.\n"
                . "Bu görseli incele ve doğrudan aşağıdaki JSON şemasına uygun yanıt üret:\n"
                . $fieldsJsonExample . "\n"
                . "SADECE geçerli bir JSON formatında yanıt ver. Markdown etiketleri (```json vb.) veya fazladan metin ekleme.";
        } else {
            $customPrompt = $this->settings->get('framio-upload-exif.ai_custom_prompt');
            $promptText = !empty($customPrompt) ? $customPrompt : (
                "Türkiye'deki ulaşım araçları (şehirlerarası/turizm otobüsü, şehir içi otobüs, kamyon, tren, uçak vb.) fotoğraflarını tanıyan bir uzmansın.\n"
                . "Görseldeki ANA aracı incele ve yalnızca şu JSON'u döndür:\n"
                . "{\n"
                . "  \"company\": \"Araç gövdesinde yazan firma / kurum adının TAMAMI\",\n"
                . "  \"plate\": \"Plaka, ör. 34 ABC 123\",\n"
                . "  \"brand\": \"Marka\",\n"
                . "  \"model\": \"Model (marka adı olmadan)\",\n"
                . "  \"city\": \"Çekim yapılan il (ör. İstanbul, Ankara; emin değilsen boş)\",\n"
                . "  \"place\": \"Çekim yapılan spesifik yer/otogar/semt (ör. Esenler Otogarı, AŞTİ; emin değilsen boş)\",\n"
                . "  \"location_confidence\": \"high|medium|low\"\n"
                . "}\n"
            );
        }
        // Kategori türü: şehir içi (hat, filo kodu, şehir içi konum) ve kamyon/çekici (ayrıntılı model)
        $slugs = $this->categorySlugs($discussionId ? (int) $discussionId : null, $tagSlug ?: null);
        // Şehir içi konusu ayrı kategoride olmayabilir ("Şehir İçi Otobüsler"): konunun kendi adresine de bakılır
        $topicSlug = $discussionId ? (string) resolve(\Illuminate\Database\ConnectionInterface::class)->table('discussions')->where('id', (int) $discussionId)->value('slug') : '';
        $isCity = $this->matchesKind(array_filter([...$slugs, $topicSlug]), 'city');
        $isTruck = !$isCity && $this->matchesKind($slugs, 'truck');
        // Kategoriye özel model ipuçları (admin): otobüs, şehir içi, kamyon/çekici için ayrı ayırt edici özellikler
        $cues = $this->modelCues($tagSlug ?: null, $isCity || $isTruck);
        // Şehir içi başlıklarında çekim yeri şehrin içindeki yerle birlikte (semt, durak, garaj, cadde); diğerlerinde admin ayarı
        $detailed = $isCity || $this->location->detailed($discussionId ? (int) $discussionId : null, $tagSlug ?: null);
        $knownPlaces = $this->location->knownPlaces();
        $locationRule = $this->locationRule($detailed, $knownPlaces);

        $promptText .= "\nKURALLAR:\n"
            . "- Firma: en büyük logo/kelimeyi değil, gövdede yazan resmî adın tamamını yaz (ör. logoda 'Anka' yazsa da yan yüzde 'Adıyaman Anka Turizm' yazıyorsa onu yaz). Şehir ön eki, 'Turizm', 'Seyahat', 'Taşımacılık' gibi kelimeleri atma.\n"
            . "- Model: ön/arka maske, far, cam ve yan pencere dizilimine bakarak tam modeli belirle (ör. Mercedes-Benz Travego 15 SHD, Tourismo 16 RHD, Setra S 516 HD, MAN Lion's Coach, Temsa Maraton). Aşağıdaki forum listesinde uygun bir ad varsa birebir o yazımı kullan.\n"
            . $cues
            . ($isTruck ? self::TRUCK_RULE : '')
            . ($isCity ? self::CITY_RULE : '')
            . (!$isCity && !$discussionId && !$tagSlug ? self::CITY_HINT : '')
            . $locationRule
            . "- JSON'a ayrıca \"subject\" ekle: fotoğrafın ANA konusu araçsa \"vehicle\"; ön planda insan/portre varsa \"person\"; araç içi \"interior\"; yakın detay (logo, far, jant) \"detail\"; diğer \"other\".\n"
            . "- Okuyamadığın ya da emin olmadığın her alanı boş string bırak; uydurma.\n"
            . "SADECE geçerli JSON döndür, açıklama ekleme.";

        $useHistory = $this->history->appliesTo($discussionId ? (int) $discussionId : null, $tagSlug ?: null);
        $known = $useHistory ? $this->history->knownModels() : [];
        foreach ((array) json_decode((string) $this->settings->get('framio-upload-exif.assistant_model_map'), true) as $row) {
            // Yöneticinin tanımladığı Marka + Model adları her zaman listede (yapay zeka bu yazımı kullanır)
            if (!empty($row['brand']) && !empty($row['model']) && !in_array($row['model'], $known[$row['brand']] ?? [], true)) {
                $known[$row['brand']] = array_merge([$row['model']], $known[$row['brand']] ?? []);
            }
        }
        if ($known) {
            $lines = [];
            foreach ($known as $brand => $models) {
                $lines[] = $brand . ': ' . implode(', ', $models);
            }
            $promptText .= "\n\nForumda kullanılan model adları:\n" . mb_substr(implode("\n", $lines), 0, 2500);
        }

        // EXIF (tarayıcı küçültmeden önce dosyanın başını ayrıca gönderir): GPS ve çekim zamanı
        $head = $request->getUploadedFiles()['exif_head'] ?? null;
        $exif = $this->location->readExif($head && $head->getError() === UPLOAD_ERR_OK ? (string) $head->getStream() : $bytes);

        // Yapay zeka isteğiyle eşzamanlı yan işler: görsel benzerlik, konuma özel soru, GPS ters adres
        // Görsel benzerlik YALNIZCA çekim yeri için kullanılır (firma/plaka/marka/model asla)
        $similarityOn = $this->similarity->available();
        $geoCandidate = $this->geoCandidate($candidates);
        // Kullanıcının son 2 saatteki künyeli fotoğrafları: dizine girmemiş olsalar da aynı yerde art arda çekimler yakalanır
        $recent = $similarityOn ? $this->location->recentUserImages((int) $actor->id) : [];
        // Model referans görselleri (varsa tespit edilen markaya hedefli) + forum gönderilerinden öğrenilen marka/model ayrımları
        $hintBrand = trim((string) Arr::get($body, 'hint_brand', ''));
        $refs = $this->refs->forCategory($slugs, 10, $hintBrand !== '' ? $hintBrand : null);
        $learnedCuesService = resolve(\Framio\UploadExif\Ai\LearnedVehicleCues::class);
        $learnedCuesText = $learnedCuesService->promptText();
        $modelList = !empty($lines) ? "Forumda kullanılan model adları (uygunsa birebir bu yazımı kullan):\n" . mb_substr(implode("\n", $lines), 0, 2500) . "\n" : '';
        $parallel = function ($client, $original, $b64, $mime) use ($similarityOn, $geoCandidate, $candidates, $exif, $locationRule, $recent, $modelList, $cues, $learnedCuesText, $isTruck, $refs) {
            $jobs = [];
            if ($similarityOn) {
                // Sahne (arka plan şeridi) parmak izi: araçtan bağımsız, çekim yeri hafızası
                // Araç benzerliği (tüm kare): forumdaki %95+ benzer gönderilerin marka/modeli
                $jobs['vehicle_sim'] = $this->similarity->embedAsync($client, $original, false)
                    ->then(fn ($vec) => $this->similarity->nearestMany($vec, 5, 'vec'));
                $jobs['similar'] = $this->similarity->embedAsync($client, $original, true)
                    ->then(fn ($vec) => ['vec' => $vec, 'nearest' => $this->similarity->nearestMany($vec, 5, 'scene_vec')]);
                foreach ($recent as $i => $r) {
                    $jobs['recent' . $i] = $client->getAsync($r['fetch_url'], ['timeout' => 2])
                        ->then(fn ($res) => $this->similarity->embedAsync($client, (string) $res->getBody(), true));
                }
            }
            if ($exif['lat'] !== null) {
                $jobs['gps'] = $this->location->reverseAsync($client, $exif['lat'], $exif['lon']);
            } elseif ($geoCandidate) {
                $jobs['geo'] = $this->vision->askAsync($client, $geoCandidate, $b64, $mime,
                    "Bu ulaşım fotoğrafının Türkiye'de NEREDE çekildiğini bul. Arka plandaki binalara, otogar/peron mimarisine, tabelalara, dağ/deniz/şehir siluetine, yol ve tesis yapısına bak.\n"
                    . "Yalnızca şu JSON'u döndür: {\"city\": \"il\", \"place\": \"yer\", \"location_confidence\": \"high|medium|low\"}\n" . $locationRule
                    . "SADECE JSON.");
            }

            // Çoklu AI marka/model konsensüsü: yalnızca doğrulama (deep) kipinde çalışır;
            // hızlı ilk okumada sağlayıcı kotalarını (özellikle Groq ITPM) boğmaz.
            if (!$this->vision->fast) {
                $vehiclePrompt = "Bu fotoğraftaki ana aracın markasını ve TAM modelini belirle.\n"
                    . "Kurallar:\n"
                    . "1. Önce MARKAYI kesinleştir: ön/arka amblem/logo, far geometrisi, ızgara, ön cam/A sütunu eğimi, tavan çizgisi ve yan pencere dizilimine dikkatle bak (ör. Neoplan'ın keskin açılı farları ve eğimli ön camı, Temsa Safir/Maraton ön maske ve far yapısı, Mercedes-Benz yıldızı ve Tourismo/Travego maskesi, Setra şerit/logo yapısı, MAN aslan/ızgara tasarımı birbirine karıştırılmamalı).\n"
                    . "2. Örnek fotoğraflar ve forum listesi YALNIZCA aynı marka içindeki alt kasa/varyantı (ör. Tourismo 15 vs 16, Travego 15 vs 16) ayırt etmek içindir; aracın markası veya kasası örneklerle uyuşmuyorsa ASLA örnekteki modele zorlama, araç gerçekten neyse onu yaz.\n"
                    . "3. Yalnızca marka ve modelden kesin eminsen confidence='high' ver; en ufak şüphede 'medium' veya 'low' ver.\n"
                    . $cues . $learnedCuesText . ($isTruck ? self::TRUCK_RULE : '') . $modelList
                    . "Yalnızca şu JSON'u döndür: {\"brand\": \"\", \"model\": \"marka adı olmadan\", \"confidence\": \"high|medium|low\", \"cues\": \"bu aracı diğerlerinden ayıran en belirgin 1 kısa görsel detay\"}. SADECE JSON.";

                $vehicleTimeout = 30.0;
                foreach ($candidates as $idx => $cand) {
                    $jobs['vehicle_' . $idx] = $this->vision->askAsync(
                        $client,
                        ['deep' => $this->vision->accurate()] + $cand,
                        $b64,
                        $mime,
                        $vehiclePrompt,
                        $vehicleTimeout,
                        $refs
                    );
                }
            }

            return $jobs;
        };

        try {
            // quick=1: asistanın toplu taraması — yalnızca hızlı yanıt (plaka, firma, marka, model, konu); yan işler yapılmaz
            $quick = (bool) Arr::get($body, 'quick');
            $this->vision->pick = ((string) Arr::get($body, 'ai_pick', '')) ?: null;
            // Künye penceresi (elle yükleme): en hızlı yanıt + en çok 6 sn. Asistanın seçilen fotoğrafı (deep=1): doğruluk kipi.
            $deep = (bool) Arr::get($body, 'deep');
            $this->vision->fast = $quick || !$deep;
            $this->vision->cap = ($quick || $deep) ? null : 6.0;
            $result = $this->vision->analyze($candidates, $bytes, $mimeType, $promptText, $quick ? null : $parallel);
        } catch (\Throwable $e) {
            return new JsonResponse(['success' => false, 'error' => 'Yapay zeka yanıt veremedi: ' . $e->getMessage()]);
        }
        $side = is_array($result['side'] ?? null) ? $result['side'] : [];

        $data = $this->dropGuessedLocation($result['data']);
        $notes = [];
        $similar = null;
        $sceneVec = $side['similar']['vec'] ?? null;
        $nearest = $side['similar']['nearest'] ?? [];
        // Son yüklemeler, dizindekilerle aynı biçimde aday listesine katılır
        foreach ($recent as $i => $r) {
            if ($sceneVec && !empty($side['recent' . $i])) {
                $nearest[] = $r + ['score' => array_sum(array_map(fn ($a, $b) => $a * $b, $sceneVec, $side['recent' . $i]))];
            }
        }
        usort($nearest, fn ($a, $b) => $b['score'] <=> $a['score']);
        // Çoklu AI marka/model oylaması (bağlı tüm yapay zekalardan gelen yanıtların konsensüsü)
        $aiVotes = [];
        $observedCues = '';
        $origBrand = mb_strtolower(trim((string) ($data['brand'] ?? '')), 'UTF-8');
        $origModel = trim((string) ($data['model'] ?? ''));
        if ($origBrand !== '' && $origModel !== '') {
            $k0 = $origBrand . '|' . mb_strtolower($origModel, 'UTF-8');
            $aiVotes[$k0] = ['brand' => trim((string) $data['brand']), 'model' => $origModel, 'score' => 2, 'high' => 0, 'n' => 1, 'cues' => ''];
        }
        foreach ($side as $sKey => $ver) {
            if (!str_starts_with((string) $sKey, 'vehicle_') || !is_array($ver)) continue;
            $vb = trim((string) ($ver['brand'] ?? ''));
            $vm = trim((string) ($ver['model'] ?? ''));
            if ($vm === '') continue;
            if ($vb !== '' && stripos($vm, $vb . ' ') === 0) {
                $vm = trim(mb_substr($vm, mb_strlen($vb)));
            }
            $vc = strtolower((string) ($ver['confidence'] ?? 'medium'));
            $pts = $vc === 'high' ? 3 : ($vc === 'medium' ? 2 : 1);
            $vk = mb_strtolower($vb . '|' . $vm, 'UTF-8');
            if (!isset($aiVotes[$vk])) {
                $aiVotes[$vk] = ['brand' => $vb, 'model' => $vm, 'score' => 0, 'high' => 0, 'n' => 0, 'cues' => ''];
            }
            $aiVotes[$vk]['score'] += $pts;
            $aiVotes[$vk]['n']++;
            if ($vc === 'high') $aiVotes[$vk]['high']++;
            if (!empty($ver['cues']) && $aiVotes[$vk]['cues'] === '') {
                $aiVotes[$vk]['cues'] = trim((string) $ver['cues']);
            }
        }

        // Forumdaki geçmiş fotoğraflarla görsel eşleştirme (%85+ destekleyici oy, %95+ kesin eşleşme)
        $votes = [];
        foreach ((array) ($side['vehicle_sim'] ?? []) as $n) {
            $sc = (float) ($n['score'] ?? 0);
            if ($sc < 0.85) continue;
            $k = $this->history->kunyeOf($n);
            if (empty($k['model'])) continue;
            $brand = trim((string) ($k['brand'] ?? ''));
            $model = $brand !== '' && stripos($k['model'], $brand . ' ') === 0 ? trim(mb_substr($k['model'], mb_strlen($brand))) : trim((string) $k['model']);
            $key = mb_strtolower($brand . '|' . $model, 'UTF-8');

            // %85-%94 benzerlik, aynı marka/modeli söyleyen AI oylarını güçlendirir
            if (isset($aiVotes[$key])) {
                $aiVotes[$key]['score'] += ($sc >= 0.95 ? 6 : 3);
            }

            if ($sc >= 0.95) {
                $votes[$key] ??= ['brand' => $brand, 'model' => $model, 'n' => 0, 'best' => 0];
                $votes[$key]['n']++;
                $votes[$key]['best'] = max($votes[$key]['best'], $sc);
            }
        }

        if ($aiVotes) {
            usort($aiVotes, fn ($a, $b) => [$b['score'], $b['high'], $b['n']] <=> [$a['score'], $a['high'], $a['n']]);
            $bestAi = $aiVotes[0];
            if ($bestAi['brand'] !== '') $data['brand'] = $bestAi['brand'];
            $data['model'] = $bestAi['model'];
            $data['model_source'] = 'verified';
            $observedCues = (string) ($bestAi['cues'] ?? '');
        }

        if ($votes) {
            usort($votes, fn ($a, $b) => [$b['n'], $b['best']] <=> [$a['n'], $a['best']]);
            $v = $votes[0];
            if ($v['brand'] !== '') $data['brand'] = $v['brand'];
            $data['model'] = $v['model'];
            $data['model_source'] = 'similar';
            $data['model_similarity'] = round($v['best'] * 100);
            // %95+ geçmiş fotoğraf eşleşmesinde AI'nın gördüğü görsel detayı otomatik öğren
            if ($v['brand'] !== '' && $v['model'] !== '' && $observedCues !== '') {
                $learnedCuesService->record($v['brand'], $v['model'], '', '', $observedCues);
            }
        }
        // Konu seçilmeden yüklenen şehir içi aracı: yer ve yazım şehir içi kurallarıyla
        $data['city_bus'] = !$isTruck && ($isCity || !empty($data['city_bus']));
        if ($data['city_bus']) $isCity = $detailed = true;
        else unset($data['city_bus']);

        // Şehir içi / kamyon: kullanıcı düzeltmelerinden öğrenilen yazım (AI'nın yazımı → forumdaki yazım)
        if ($isCity || $isTruck) resolve(\Framio\UploadExif\Ai\ModelAliases::class)->apply($isCity ? 'city' : 'truck', $data);
        if ($useHistory) {
            // Plaka forumda birebir kayıtlıysa (ve firma çelişmiyorsa) forum geçmişi KESİN önceliklidir
            ['data' => $data, 'notes' => $notes] = $this->history->enrich($data);
        }

        // Firma adı paneldeki listenin yazımıyla (plaka geçmişinden geldiyse zaten forumdaki yazımdır)
        if (!empty($data['company']) && !in_array('plate', $notes, true)) {
            $data['company'] = resolve(\Framio\UploadExif\Helpers\NameList::class)->company((string) $data['company']);
        }

        // ── Çekim yeri: 1) fotoğrafın GPS bilgisi  2) arka plan benzerliği (%95+ pin, %90-94 çoğunlukla şehir)
        //               3) benzer arka plan yoksa AI'nın yüksek güvenli (%90-95+) kendi tespiti
        $loc = null;
        $locSource = null;
        if (!empty($side['gps'])) {
            $loc = $side['gps'];
            $locSource = 'gps';
        }
        if (!$loc && $nearest) {
            // %95+ benzerlik: tam yer + harita pini.
            // %90-%94 benzerlik: yalnızca en az 2 fotoğraf aynı şehirde eşleşirse (veya %93+ tek eşleşme) pin eklemeden şehir adı.
            $placeThreshold = max(0.95, (float) ($this->settings->get('framio-upload-exif.ai_location_threshold') ?: 0.95));
            $cityVotes = [];
            foreach ($nearest as $n) {
                $sc = (float) ($n['score'] ?? 0);
                if ($sc < 0.90) break;
                if ($s = $this->location->entitiesLocation([$n['post_id']], $n['image_url'])) {
                    if ($sc >= $placeThreshold) {
                        $loc = $s;
                        $locSource = 'similar';
                        $similar = $this->history->describe($n);
                        break;
                    }
                    $ck = mb_strtolower(trim((string) ($s['city'] ?? '')), 'UTF-8');
                    if ($ck !== '') {
                        $cityVotes[$ck] ??= ['city' => $s['city'], 'n' => 0, 'best' => 0.0];
                        $cityVotes[$ck]['n']++;
                        $cityVotes[$ck]['best'] = max($cityVotes[$ck]['best'], $sc);
                    }
                }
            }
            if (!$loc && $cityVotes) {
                usort($cityVotes, fn ($a, $b) => [$b['n'], $b['best']] <=> [$a['n'], $a['best']]);
                $top = $cityVotes[0];
                if ($top['n'] >= 2 || $top['best'] >= 0.93) {
                    $loc = ['city' => $top['city'], 'place' => ''];
                    $locSource = 'similar_city';
                }
            }
        }
        if (!$loc) {
            foreach ([$side['geo'] ?? [], $data] as $guess) {
                $conf = strtolower((string) ($guess['location_confidence'] ?? ''));
                $cityVal = trim((string) ($guess['city'] ?? ''));
                $placeVal = trim((string) ($guess['place'] ?? ''));
                if ($cityVal === '' && $conf === 'high') {
                    $cityVal = trim((string) ($guess['location'] ?? ($guess['location_guess'] ?? '')));
                }
                if ($cityVal !== '' && $conf === 'high') {
                    $loc = ['city' => $cityVal, 'place' => $placeVal];
                    $locSource = 'ai';
                    break;
                }
            }
        }
        unset($data['city'], $data['place'], $data['location_confidence'], $data['location'], $data['location_guess']);

        // Künyedeki yıl ÇEKİM yılıdır ('26): fotoğrafın EXIF tarihinden alınır. Yapay zekanın tahmin
        // ettiği model yılı (ör. 2012) bu alana yazılmaz; EXIF yoksa yıl boş kalır (tarayıcı dosya tarihini kullanır).
        unset($data['year'], $data['year_guess']);
        if ($exif['date']) {
            $data['year'] = $exif['date']->format('Y');
            $data['year_source'] = 'exif';
        }

        // Plaka dosya adında yazılıysa o esas alınır (yapay zeka benzer harfleri karıştırabiliyor: ADH ↔ AOH)
        $fileName = (string) Arr::get($body, 'file_name', '');
        if ($fileName === '' && $file) $fileName = (string) $file->getClientFilename();
        if (($fromName = $this->plateFromName($fileName)) !== null) {
            $data['plate'] = $fromName;
            $data['plate_source'] = 'filename';
        }
        if ($loc) {
            // Sadece kesin konumda (EXIF GPS, %95+ arka plan eşleşmesi veya yüksek güvenli AI tespiti) spesifik yer yazılır;
            // aksi halde yalnızca şehir adı yazılır ve harita pini eklenmez.
            $isConfidentLoc = in_array($locSource, ['gps', 'similar', 'ai'], true);
            $data['location'] = $isConfidentLoc
                ? $this->location->format($loc['city'], $loc['place'] ?? '', $detailed, $loc['address'] ?? [])
                : $loc['city'];
            $data['city'] = $loc['city'];
        }

        // Harita koordinatı (GPS pini):
        // 1) EXIF GPS  2) %95+ benzer geçmiş forum fotoğrafının doğrulanmış pini
        // 3) Görsel detaylardan yüksek güvenle (location_confidence=high) tespit edilen spesifik yer
        // Bu eşiklerin altındaysa pin eklenmez, sadece şehir adı yazılır.
        $resolvedGps = null;
        if (!empty($exif['lat']) && !empty($exif['lon'])) {
            $resolvedGps = [
                'lat' => round((float) $exif['lat'], 6),
                'lon' => round((float) $exif['lon'], 6),
                'source' => 'exif',
            ];
        } elseif (!empty($similar['image_url'])) {
            try {
                $simImg = resolve(\Illuminate\Database\ConnectionInterface::class)->table('framio_media_images')
                    ->where(function ($q) use ($similar) {
                        $q->where('path', $similar['image_url'])->orWhere('thumb_path', $similar['image_url']);
                    })
                    ->whereNotNull('latitude')
                    ->whereNotNull('longitude')
                    ->whereIn('location_source', ['manual', 'exif', 'ai'])
                    ->first(['latitude', 'longitude']);
                if ($simImg && !\Framio\UploadExif\Helpers\LocationGeocoder::isGenericCityCenter((float) $simImg->latitude, (float) $simImg->longitude)) {
                    $resolvedGps = [
                        'lat' => round((float) $simImg->latitude, 6),
                        'lon' => round((float) $simImg->longitude, 6),
                        'source' => 'scene',
                    ];
                }
            } catch (\Throwable $e) {
                // Harita tablosu sorgusu künye akışını kesmesin
            }
        }
        if (!$resolvedGps && $locSource === 'ai' && $loc && !empty($loc['place'])) {
            $geo = \Framio\UploadExif\Helpers\LocationGeocoder::geocode($loc['place'] . ' - ' . ($loc['city'] ?? ''), true);
            if ($geo && !\Framio\UploadExif\Helpers\LocationGeocoder::isGenericCityCenter((float) $geo['lat'], (float) $geo['lon'])) {
                $resolvedGps = [
                    'lat' => round((float) $geo['lat'], 6),
                    'lon' => round((float) $geo['lon'], 6),
                    'source' => 'ai',
                ];
            }
        }
        if ($resolvedGps) {
            $data['gps'] = $resolvedGps;
        }

        $meaningful = array_diff_key($data, array_flip(['year', 'year_source', 'gps']));
        if (!$meaningful && !empty($result['error'])) {
            return new JsonResponse(['success' => false, 'error' => 'Yapay zeka yanıt veremedi: ' . $result['error']]);
        }

        // Yazım standardı (admin): "Varan Turizm" → "Varan", "İzmir" → "İzmir Turizm" gibi
        $data = resolve(\Framio\UploadExif\Ai\CanonRules::class)->applyData($data);

        return new JsonResponse([
            'success' => true,
            'history' => $notes,
            'similar' => $similar,
            'location_source' => $locSource,
            'provider' => $result['provider'],
            'model' => $result['model'],
            'source' => $result['source'],
            'cached' => $result['cached'],
            'ms' => $result['ms'],
            'ai_error' => $result['error'] ?? null,
            'data' => $data,
        ]);
    }

    protected function locationRule(bool $detailed, array $knownPlaces): string
    {
        $rule = "- Çekim yeri: JSON'a \"city\" (il adı, ör. Ankara), \"place\" (" . ($detailed ? 'şehir içindeki semt, durak, garaj, meydan ya da cadde' : 'ilçe adı, ör. Polatlı; tanıdığın otogar ya da dinlenme tesisi varsa onun adı; otoyoldaysa ve numarası görünüyorsa ör. O-31; emin değilsen boş') . ") ve \"location_confidence\" (high | medium | low) ekle.\n"
            . "  Tabelalara, otogar/peron mimarisine, bilinen binalara, siluete ve çevreye bakarak tahmin et. Plakanın il kodundan ya da firma adındaki şehirden ÇIKARIM YAPMA.\n"
            . "  high: tabela/isim okunuyor ya da yer çok tanınmış; medium: mimari ve çevre güçlü biçimde işaret ediyor; low: tahmin.\n";
        if ($knownPlaces) {
            $rule .= "  Forumda daha önce geçen çekim yerleri (uyuyorsa bu yazımı kullan): " . implode(', ', $knownPlaces) . "\n";
        }

        return $rule;
    }

    /** Konu seçilmeden yüklenen fotoğraf: şehir içi aracıysa künye penceresi şehir içi düzenine geçer */
    public const CITY_HINT = "- Araç belediye ya da halk otobüsü, metrobüs gibi ŞEHİR İÇİ toplu taşıma aracıysa JSON'a \"city_bus\": true, \"route\" (tabelada okunan hat numarası ve varsa güzergâh) ve \"fleetCode\" (kapı/filo numarası) ekle; okunmayanı boş bırak. Şehirlerarası, turizm ve servis araçlarında bu alanları HİÇ ekleme.\n";

    /** Şehir içi: hat ve filo (kapı/garaj) kodu da okunur */
    public const CITY_RULE = "- Şehir içi araç: JSON'a ayrıca \"route\" (hat numarası/kodu ve varsa güzergâh; ön/yan LED tabelada ya da camdaki levhada yazan, ör. \"504\", \"104-1\", \"M12 Kadıköy - Tavşantepe\") ve \"fleetCode\" (kapı/filo/garaj numarası; genelde ön, yan ya da arkada küçük harf-rakam, ör. \"A-1234\", \"06-1234\", \"M-105\", \"C-1453\"; plakayla karıştırma) ekle. Okunmuyorsa boş bırak.\n";

    /**
     * Kamyon/çekici: aynı kasada farklı beygir/tonaj ve kabin seçenekleri olduğu için model ayrıntılı istenir.
     */
    public const TRUCK_RULE = "- Kamyon/çekici modeli AYRINTILI yazılır: seri + tonaj/beygir kodu + kabin (varsa), ör. Mercedes-Benz \"Actros 1845 LS\", \"Actros L 1851 LS\", Scania \"R 450\", \"S 500\", Volvo \"FH 500\", \"FH16 750\", DAF \"XF 480\", MAN \"TGX 18.510\", Ford Trucks \"F-MAX 500\", Iveco \"S-Way 490\", Renault Trucks \"T 480\", BMC \"Tuğra 1845\".\n"
        . "  Beygir/tonaj kodunu kabinin yanındaki, kapıdaki ya da ızgaradaki rozetten OKU; okunmuyorsa yalnızca seriyi ve kabin nesli/tipini yaz (ör. \"Actros MP4\", \"Actros L (aynasız kamera)\", \"FH (5. nesil)\"); sayı UYDURMA.\n"
        . "  Kabin nesli ipuçları: far biçimi, ızgara çıtaları, ayna yerine kamera, güneşlik, kabin yüksekliği (StreamSpace/GigaSpace/BigSpace, Highline/Topline, XL/XXL). JSON'a ayrıca \"axle\" (aks düzeni, ör. 4x2, 6x2) ekle; emin değilsen boş.\n";

    protected function categorySlugs(?int $discussionId, ?string $tagSlug): array
    {
        $slugs = $tagSlug ? [$tagSlug] : [];
        $db = resolve(\Illuminate\Database\ConnectionInterface::class);
        if ($discussionId) {
            $slugs = array_merge($slugs, $db->table('discussion_tag')->join('tags', 'tags.id', '=', 'discussion_tag.tag_id')
                ->where('discussion_tag.discussion_id', $discussionId)->pluck('tags.slug')->all());
        }
        if ($slugs) {
            $slugs = array_merge($slugs, $db->table('tags as t')->join('tags as p', 'p.id', '=', 't.parent_id')->whereIn('t.slug', $slugs)->pluck('p.slug')->all());
        }

        return array_values(array_unique($slugs));
    }

    /** Admin ayarındaki etiketler (virgülle) ya da adresinde türü belli eden kelimeler */
    protected function matchesKind(array $slugs, string $kind): bool
    {
        $setting = $kind === 'city' ? 'framio-upload-exif.city_tag_slug' : 'framio-upload-exif.truck_tag_slugs';
        $list = array_filter(array_map('trim', explode(',', (string) $this->settings->get($setting, ''))));
        if (array_intersect($list, $slugs)) return true;
        $words = $kind === 'city' ? '/sehirici|sehir-ici/' : '/kamyon|cekici|(^|-)tir(-|$)/';
        foreach ($slugs as $s) if (preg_match($words, $s)) return true;

        return false;
    }

    /** Konum sorusu için yer tanımada güçlü bir Gemini sağlayıcısı (varsa) */
    /** Sık karıştırılan modelleri ayırt etme ipuçları (ana istem ve model doğrulama sorusunda) */
    /** Varsayılan ek model ipucu yok: yapay zeka fotoğrafı doğrudan kendi görsel bilgisiyle analiz eder */
    public const MODEL_CUES = "- Emin değilsen modeli boş bırak.\n";

    /**
     * Admin ayarı "framio-upload-exif.ai_model_cues": bölümler halinde ipuçları.
     *   [*]                         → tüm kategoriler (ayrı bölümü olmayanlar)
     *   [sehirici-otobusler, ...]   → bu etiketler ve alt etiketleri
     * Ayar boşsa yerleşik (otobüs) ipuçları kullanılır.
     */
    protected function modelCues(?string $tagSlug, bool $special = false): string
    {
        $raw = trim((string) $this->settings->get('framio-upload-exif.ai_model_cues'));
        // Yerleşik ipuçları şehirlerarası otobüs içindir; şehir içi ve kamyon başlıklarına gönderilmez
        if ($raw === '') return $special ? '' : self::MODEL_CUES;

        $slugs = [];
        if ($tagSlug) {
            $slugs[] = $tagSlug;
            $tag = \Flarum\Tags\Tag::where('slug', $tagSlug)->first();
            if ($tag && $tag->parent_id && ($p = \Flarum\Tags\Tag::find($tag->parent_id))) $slugs[] = $p->slug;
        }
        $sections = [];
        $current = null;
        foreach (preg_split('/\r?\n/', $raw) as $line) {
            if (preg_match('/^\s*\[(.+)\]\s*$/', $line, $m)) {
                $current = array_map('trim', explode(',', $m[1]));
                $sections[] = ['keys' => $current, 'text' => ''];
                continue;
            }
            if (!$sections) $sections[] = ['keys' => ['*'], 'text' => ''];
            $sections[count($sections) - 1]['text'] .= $line . "\n";
        }
        $default = '';
        foreach ($sections as $s) {
            if (array_intersect($s['keys'], $slugs)) return '- ' . trim($s['text']) . "\nEmin değilsen modeli boş bırak.\n";
            if (in_array('*', $s['keys'], true)) $default = trim($s['text']);
        }

        return $default !== '' ? '- ' . $default . "\nEmin değilsen modeli boş bırak.\n" : "- Emin değilsen modeli boş bırak.\n";
    }

    protected function geoCandidate(array $candidates): ?array
    {
        foreach ($candidates as $c) {
            if ($c['provider'] === 'gemini') {
                $model = trim((string) $this->settings->get('framio-upload-exif.ai_location_model'));

                return ['model' => $model !== '' ? $model : 'gemini-3.8-flash'] + $c;
            }
        }

        return null;
    }

    /** "02 ADH 788.webp", "02ADH788-1.jpg" → "02 ADH 788" */
    protected function plateFromName(string $name): ?string
    {
        $base = mb_strtoupper(preg_replace('/\.[a-z0-9]+$/i', '', $name), 'UTF-8');
        if (preg_match('/(?<!\d)(0[1-9]|[1-7]\d|8[01])[\s_.-]*([A-ZÇĞİÖŞÜ]{1,3})[\s_.-]*(\d{2,5})(?!\d)/u', $base, $m)) {
            return $m[1] . ' ' . $m[2] . ' ' . $m[3];
        }

        return null;
    }

    protected const PLATE_CITIES = [1 => 'Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Amasya', 'Ankara', 'Antalya', 'Artvin', 'Aydın', 'Balıkesir', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa', 'Çanakkale', 'Çankırı', 'Çorum', 'Denizli', 'Diyarbakır', 'Edirne', 'Elazığ', 'Erzincan', 'Erzurum', 'Eskişehir', 'Gaziantep', 'Giresun', 'Gümüşhane', 'Hakkari', 'Hatay', 'Isparta', 'Mersin', 'İstanbul', 'İzmir', 'Kars', 'Kastamonu', 'Kayseri', 'Kırklareli', 'Kırşehir', 'Kocaeli', 'Konya', 'Kütahya', 'Malatya', 'Manisa', 'Kahramanmaraş', 'Mardin', 'Muğla', 'Muş', 'Nevşehir', 'Niğde', 'Ordu', 'Rize', 'Sakarya', 'Samsun', 'Siirt', 'Sinop', 'Sivas', 'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli', 'Şanlıurfa', 'Uşak', 'Van', 'Yozgat', 'Zonguldak', 'Aksaray', 'Bayburt', 'Karaman', 'Kırıkkale', 'Batman', 'Şırnak', 'Bartın', 'Ardahan', 'Iğdır', 'Yalova', 'Karabük', 'Kilis', 'Osmaniye', 'Düzce'];

    /** Çekim yeri yalnızca düşük güvenle plakanın ili ya da firma adındaki şehirse tahmindir: at */
    protected function dropGuessedLocation(array $data): array
    {
        $low = fn ($s) => mb_strtolower(str_replace(['I', 'İ'], ['ı', 'i'], trim((string) $s)), 'UTF-8');
        if (in_array(strtolower((string) ($data['location_confidence'] ?? '')), ['high', 'medium'], true)) return $data;
        foreach (['location', 'location_guess', 'city'] as $k) {
            if (empty($data[$k])) continue;
            $loc = $low($data[$k]);
            $plateCity = preg_match('/^(\d{2})/', trim((string) ($data['plate'] ?? '')), $m) ? (self::PLATE_CITIES[(int) $m[1]] ?? '') : '';
            if (($plateCity && $loc === $low($plateCity)) || (!empty($data['company']) && str_contains($low($data['company']), $loc))) {
                unset($data[$k]);
            }
        }

        return $data;
    }
}
