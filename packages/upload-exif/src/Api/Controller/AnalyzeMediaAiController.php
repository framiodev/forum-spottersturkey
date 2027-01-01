<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\UploadExif\Ai\PlaceReader;
use Framio\UploadExif\Ai\VehicleCatalog;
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
    public function __construct(protected SettingsRepositoryInterface $settings, protected VisionAnalyzer $vision, protected VisionHistory $history, protected \Framio\UploadExif\Ai\VisionSimilarity $similarity, protected \Framio\UploadExif\Ai\VisionLocation $location, protected \Framio\UploadExif\Ai\ModelRefs $refs, protected \Framio\UploadExif\Ai\VehicleReader $vehicles, protected \Framio\UploadExif\Ai\VehicleCatalog $catalog, protected \Framio\UploadExif\Ai\PlaceReader $places, protected \Framio\UploadExif\Ai\TwoLook $looks, protected \Illuminate\Contracts\Cache\Repository $cache)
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

        // quick=1: asistanın toplu taraması; deep=1: doğruluk kipi; ikisi de değilse künye penceresi
        $quick = (bool) Arr::get($body, 'quick');
        $deep = (bool) Arr::get($body, 'deep');
        // Yedek projeler künye içindir; toplu tarama ve otomatik koleksiyon onları kullanmaz
        $own = $candidates;
        if (!$quick) $candidates = $this->vision->withBackup($candidates);
        // Plaka dosya adında yazılıysa o esastır (yapay zeka benzer harfleri karıştırabiliyor: ADH ↔ AOH)
        $fileName = (string) Arr::get($body, 'file_name', '');
        if ($fileName === '' && $file) $fileName = (string) $file->getClientFilename();
        $namePlate = $this->plateFromName($fileName);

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
        $topic = $discussionId ? (int) $discussionId : null;

        $promptText .= "\nKURALLAR:\n"
            . "- Firma: en büyük logo/kelimeyi değil, gövdede yazan resmî adın tamamını yaz (ör. logoda 'Anka' yazsa da yan yüzde 'Adıyaman Anka Turizm' yazıyorsa onu yaz). Şehir ön eki, 'Turizm', 'Seyahat', 'Taşımacılık' gibi kelimeleri atma.\n"
            . "- Plaka: harfleri tek tek oku; benzer harflerde (O/D/Q, B/8, V/Y) emin değilsen boş bırak.\n"
            . "- JSON'a ayrıca \"subject\" ekle: fotoğrafın ANA konusu araçsa \"vehicle\"; ön planda insan/portre varsa \"person\"; araç içi \"interior\"; yakın detay (logo, far, jant) \"detail\"; diğer \"other\".\n"
            . ($isCity ? self::CITY_RULE : '')
            . (!$isCity && !$discussionId && !$tagSlug ? self::CITY_HINT : '');
        $useHistory = $this->history->appliesTo($discussionId ? (int) $discussionId : null, $tagSlug ?: null);
        $known = $useHistory ? $this->history->knownModels() : [];
        foreach ((array) json_decode((string) $this->settings->get('framio-upload-exif.assistant_model_map'), true) as $row) {
            // Yöneticinin tanımladığı Marka + Model adları her zaman listede (yapay zeka bu yazımı kullanır)
            if (!empty($row['brand']) && !empty($row['model']) && !in_array($row['model'], $known[$row['brand']] ?? [], true)) {
                $known[$row['brand']] = array_merge([$row['model']], $known[$row['brand']] ?? []);
            }
        }
        if ($quick) {
            $lines = [];
            foreach ($known as $brand => $models) $lines[] = $brand . ': ' . implode(', ', $models);
            $promptText .= $cues . ($isTruck ? self::TRUCK_RULE : '') . $this->locationRule($detailed, $this->location->knownPlaces())
                . ($lines ? "\nForumda kullanılan model adları (uygunsa birebir bu yazımı kullan):\n" . mb_substr(implode("\n", $lines), 0, 2500) . "\n" : '');
        }

        // EXIF (tarayıcı küçültmeden önce dosyanın başını ayrıca gönderir): GPS ve çekim zamanı
        $head = $request->getUploadedFiles()['exif_head'] ?? null;
        $exif = $this->location->readExif($head && $head->getError() === UPLOAD_ERR_OK ? (string) $head->getStream() : $bytes);

        // İlk bakış: yazılar, plaka, firma, marka ve aracın karedeki yeri. Tanıma kartları gönderilmez.
        if (!$quick) $promptText .= $this->looks->first($exif['lat'] === null, $detailed);
        $promptText .= "\n- Okuyamadığın her alanı boş string bırak; uydurma.\nSADECE geçerli JSON döndür, açıklama ekleme.";

        // Yapay zeka isteğiyle eşzamanlı yan işler: görsel benzerlik (parmak izi) ve GPS ters adres
        $similarityOn = $this->similarity->available();
        // Kullanıcının son 2 saatteki künyeli fotoğrafları: dizine girmemiş olsalar da aynı yerde art arda çekimler yakalanır
        $recent = $similarityOn ? $this->location->recentUserImages((int) $actor->id) : [];
        $parallel = function ($client, $original, $b64, $mime) use ($similarityOn, $exif, $recent) {
            $jobs = [];
            if ($similarityOn) {
                // Sahne (arka plan şeridi) parmak izi: araçtan bağımsız, çekim yeri hafızası
                // Araç benzerliği (tüm kare): forumdaki %95+ benzer gönderilerin marka/modeli
                $jobs['vehicle_sim'] = $this->similarity->embedAsync($client, $original, false, 4)
                    ->then(fn ($vec) => $this->similarity->nearestMany($vec, 8, 'vec'));
                $jobs['similar'] = $this->similarity->embedAsync($client, $original, true, 4)
                    ->then(fn ($vec) => ['vec' => $vec, 'nearest' => $this->similarity->nearestMany($vec, 10, 'scene_vec')]);
                foreach ($recent as $i => $r) {
                    // Aynı fotoğrafın parmak izi her yüklemede yeniden istenmez (günlük hak 1.000)
                    if ($vec = $this->cache->get('framio_scene_' . sha1($r['fetch_url']))) {
                        $jobs['recent' . $i] = new \GuzzleHttp\Promise\FulfilledPromise($vec);
                        continue;
                    }
                    $jobs['recent' . $i] = $client->getAsync($r['fetch_url'], ['timeout' => 2])
                        ->then(fn ($res) => $this->similarity->embedAsync($client, (string) $res->getBody(), true))
                        ->then(function ($vec) use ($r) {
                            $this->cache->put('framio_scene_' . sha1($r['fetch_url']), $vec, 7200);

                            return $vec;
                        });
                }
            }
            if ($exif['lat'] !== null) {
                $jobs['gps'] = $this->location->reverseAsync($client, $exif['lat'], $exif['lon']);
            }

            return $jobs;
        };

        try {
            $this->vision->pick = ((string) Arr::get($body, 'ai_pick', '')) ?: null;
            // Künye penceresi (elle yükleme): en hızlı yanıt, en çok 10 sn. Asistanın seçilen fotoğrafı (deep=1): doğruluk kipi.
            // Asistan da iki bakışı kullanır; aynı soru birkaç modele birden yalnız üye kendisi model seçtiyse gider
            $this->vision->fast = $quick || !$this->vision->pick;
            if (!$quick) $this->vision->side = \Framio\UploadExif\Ai\TwoLook::FIRST;
            $this->vision->cap = ($quick || $deep) ? null : 6.0;
            $started = microtime(true);
            // Okumayı hafif model yapar, tanımayı (ikinci bakış) güçlü model
            $this->vision->light = true;
            $result = $this->vision->analyze($candidates, $bytes, $mimeType, $promptText, $quick ? null : $parallel);
        } catch (\Throwable $e) {
            return new JsonResponse(['success' => false, 'error' => 'Yapay zeka yanıt veremedi: ' . $e->getMessage()]);
        }
        $this->vision->light = false;
        $side = is_array($result['side'] ?? null) ? $result['side'] : [];

        $data = $this->dropGuessedLocation($result['data']);
        if ($namePlate !== null) {
            $data['plate'] = $namePlate;
            $data['plate_source'] = 'filename';
        }
        $notes = [];
        $similar = null;
        $vehicle = null;
        $sceneVec = $side['similar']['vec'] ?? null;
        $nearest = $side['similar']['nearest'] ?? [];
        // Son yüklemeler, dizindekilerle aynı biçimde aday listesine katılır
        foreach ($recent as $i => $r) {
            if ($sceneVec && !empty($side['recent' . $i])) {
                $nearest[] = $r + ['score' => array_sum(array_map(fn ($a, $b) => $a * $b, $sceneVec, $side['recent' . $i]))];
            }
        }
        usort($nearest, fn ($a, $b) => $b['score'] <=> $a['score']);
        // Şehir içi / kamyon: kullanıcı düzeltmelerinden öğrenilen yazım (AI'nın yazımı → forumdaki yazım)
        if ($isCity || $isTruck) resolve(\Framio\UploadExif\Ai\ModelAliases::class)->apply($isCity ? 'city' : 'truck', $data);
        if ($useHistory) {
            // Plaka forumda birebir kayıtlıysa (ve firma çelişmiyorsa) forum geçmişi KESİN önceliklidir
            ['data' => $data, 'notes' => $notes] = $this->history->enrich($data);
        }
        $scenes = [];
        $first = $data;
        $second = [];
        if (!$quick) {
            foreach ($nearest as $n) {
                if ($n['score'] < 0.86) break;
                if ($s = $this->location->entitiesLocation([$n['post_id']], $n['image_url'])) {
                    $scenes[] = $s + ['score' => (float) $n['score'], 'post_id' => $n['post_id']];
                    if (!$similar && $n['score'] >= 0.9) $similar = $this->history->describe($n);
                }
            }
            $session = $exif['lat'] === null ? $this->location->sessionPlaces((int) $actor->id, $exif['date']) : [];
            $fromPlate = in_array('plate', $notes, true);
            // Aynı aracın birkaç fotoğrafı art arda yükleniyorsa model bir kez sorulur
            $same = !empty($data['plate']) && !$fromPlate ? 'framio_look_' . $actor->id . '_' . VehicleCatalog::key($data['plate']) : null;
            $known = $same ? $this->cache->get($same) : null;
            if ($known) {
                // Plaka aynı okunsa da araçtaki yazı başka bir modeli gösteriyorsa hafıza kullanılmaz
                $read = $this->catalog->badge((string) ($first['badge'] ?? ''), (string) ($first['company'] ?? ''));
                if (($read['brand'] !== '' && $read['brand'] !== $known['brand']) || array_diff($read['words'], VehicleCatalog::tokens($known['model']))) $known = null;
            }

            $before = $this->places->decide([PlaceReader::fields($first, true)], $scenes, $session, $detailed);
            $need = [
                'vehicle' => !$fromPlate && !$known && $this->looks->needsVehicle($first, (string) ($first['company'] ?? '')),
                'place' => $exif['lat'] === null && $before['place'] === '' && !in_array(strtolower((string) ($first['subject'] ?? '')), ['person', 'interior', 'detail'], true),
                'city' => $before['city'],
                'detailed' => $detailed,
                'topic' => $topic,
                'cues' => $cues === self::MODEL_CUES ? '' : $cues,
            ];
            // Tek başına yer için ikinci bakışa ancak karşılaştırılacak kart varsa değer
            if (!$need['vehicle'] && $need['place'] && !str_contains($this->places->cards($need['city'], $detailed), 'Yer kartları')) $need['place'] = false;
            if ($result['data'] && ($need['vehicle'] || $need['place'])) {
                $left = $deep ? 12.0 : max(3.0, 10.0 - (microtime(true) - $started));
                $second = $this->looks->second(new Client(['timeout' => $left, 'connect_timeout' => 3]), $own, $bytes, $first, $need, $left);
            }
            [$data, $vehicle] = $this->decideVehicle($data, $side, $fromPlate, $deep, $need['vehicle'], $second);
            if ($known) {
                [$data['brand'], $data['model']] = [$known['brand'], $known['model']];
                unset($data['model_guess']);
                $vehicle = $known['vehicle'];
            } elseif ($same && $vehicle['sure']) {
                $this->cache->put($same, ['brand' => $data['brand'], 'model' => $data['model'], 'vehicle' => $vehicle], 900);
            }
        } elseif (!empty($data['model'])) {
            // Toplu tarama: listede tek karşılığı varsa o yazım, yoksa okunan ad kalır
            $r = $this->catalog->resolve($data['brand'] ?? '', $data['model']);
            if ($r['model'] !== '') [$data['brand'], $data['model']] = [$r['brand'], $r['model']];
        }

        $data = $this->addSecondVehicle(array_intersect_key($second, array_flip(['brand2', 'model2', 'confidence2'])) + array_diff_key($data, array_flip(['brand2', 'model2', 'confidence2'])), $vehicle);

        // Firma adı paneldeki listenin yazımıyla (plaka geçmişinden geldiyse zaten forumdaki yazımdır)
        if (!empty($data['company']) && !in_array('plate', $notes, true)) {
            $data['company'] = resolve(\Framio\UploadExif\Helpers\NameList::class)->company((string) $data['company']);
        }

        // ── Çekim yeri: 1) fotoğrafın GPS bilgisi  2) tabela, tanınan yapı, benzer arka plan ve aynı günkü çekimler tartılır
        $loc = null;
        $locSource = null;
        $placeOptions = [];
        $placeGuess = '';
        $pin = false;
        if (!empty($side['gps'])) {
            $loc = $side['gps'];
            $locSource = 'gps';
            // Otogar ya da tesisin içindeyse harita adresi yerine onun adı
            if ($exif['lat'] !== null && !$detailed && ($venue = $this->places->near($exif['lat'], $exif['lon']))) {
                $loc['place'] = preg_replace('/\s+-\s+' . preg_quote($loc['city'], '/') . '$/u', '', $venue);
            }
        } elseif (!$quick) {
            $answers = [];
            if (!empty($second['city']) || !empty($second['signs'])) $answers[] = PlaceReader::fields($second);
            $answers[] = PlaceReader::fields($first, true) + ($answers ? ['weight' => 0.5] : []);
            $d = $this->places->decide($answers, $scenes, $session, $detailed);
            $placeOptions = $d['options'];
            $placeGuess = $d['guess'];
            $pin = $d['pin'];
            if ($d['city'] !== '') {
                $loc = ['city' => $d['city'], 'place' => $d['place']];
                $locSource = $d['place'] === '' && $d['source'] === 'similar' ? 'similar_city' : $d['source'];
            }
            if ($locSource !== 'similar') $similar = null;
        }
        unset($data['city'], $data['place'], $data['location_confidence'], $data['location'], $data['location_guess'],
            $data['signs'], $data['evidence'], $data['badge'], $data['brand_seen'], $data['axles'], $data['split'], $data['confidence'], $data['others'], $data['kind'], $data['box'], $data['face'], $data['seen']);

        // Künyedeki yıl ÇEKİM yılıdır ('26): fotoğrafın EXIF tarihinden alınır. Yapay zekanın tahmin
        // ettiği model yılı (ör. 2012) bu alana yazılmaz; EXIF yoksa yıl boş kalır (tarayıcı dosya tarihini kullanır).
        unset($data['year'], $data['year_guess']);
        if ($exif['date']) {
            $data['year'] = $exif['date']->format('Y');
            $data['year_source'] = 'exif';
        }

        if ($loc) {
            // Yer kesinleşmediyse yalnız il yazılır
            $data['location'] = $this->location->format($loc['city'], $loc['place'] ?? '', $detailed, $loc['address'] ?? []);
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
        } elseif ($pin && !empty($similar['image_url'])) {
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
        if (!$resolvedGps && $pin && $loc && !empty($loc['place'])) {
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
            'place_options' => $placeOptions,
            'place_guess' => $placeGuess,
            'vehicle' => $vehicle,
            'provider' => $result['provider'],
            'model' => $result['model'],
            'source' => $result['source'],
            'cached' => $result['cached'],
            'ms' => isset($started) ? (int) ((microtime(true) - $started) * 1000) : $result['ms'],
            'looks' => $second ? 2 : 1,
            'ai_error' => $result['error'] ?? null,
            'data' => $data,
        ]);
    }

    /**
     * Karede iki araç varsa künyeye ikisi de yazılır: "T Evo & T", markalar farklıysa
     * "Travego 16 SHD & MAN Lion's Coach C". Öndeki kesin değilse ya da ikincisi listeyle eşleşmiyorsa eklenmez.
     */
    protected function addSecondVehicle(array $data, ?array $vehicle): array
    {
        $brand = trim((string) ($data['brand2'] ?? ''));
        $model = trim((string) ($data['model2'] ?? ''));
        $sure = strtolower((string) ($data['confidence2'] ?? '')) === 'high';
        unset($data['brand2'], $data['model2'], $data['confidence2']);
        if (!$vehicle || !$vehicle['sure'] || !$sure || $model === '' || empty($data['model'])) return $data;

        $r = $this->catalog->resolve($brand !== '' ? $brand : ($data['brand'] ?? ''), $model);
        $name = $r['known'] ? ($this->catalog->seriesName($r['brand'], $model) ?: $r['model']) : '';
        if ($name === '' || ($r['brand'] === ($data['brand'] ?? '') && VehicleCatalog::key($name) === VehicleCatalog::key($data['model']))) return $data;
        $data['model'] .= ' & ' . ($r['brand'] === ($data['brand'] ?? '') ? '' : $r['brand'] . ' ') . $name;

        return $data;
    }

    /**
     * Marka ve model kararı. Plaka forumda kayıtlıysa o künye esastır. Kesin değilse model boş kalır, olası modeller
     * künyedeki listede öne çıkar; doğruluk kipinde (asistan) en güçlü aday yine de yazılır.
     *
     * @return array{0:array, 1:array{sure:bool, guess:string, options:array}}
     */
    protected function decideVehicle(array $data, array $side, bool $fromPlate, bool $deep, bool $needed = false, array $second = []): array
    {
        $fields = array_flip(['badge', 'brand', 'brand_seen', 'axles', 'split', 'model', 'confidence', 'others', '_model']);
        $answers = $this->vehicles->answers(array_intersect_key($data, $fields), array_intersect_key($second, $fields), $needed);
        $near = [];
        foreach ((array) ($side['vehicle_sim'] ?? []) as $n) {
            if ((float) ($n['score'] ?? 0) < 0.87) break;
            $k = $this->history->kunyeOf($n);
            if (!empty($k['model'])) $near[] = ['brand' => $k['brand'] ?? '', 'model' => $k['model'], 'score' => (float) $n['score'], 'post_id' => $n['post_id']];
        }
        $d = $this->vehicles->decide($answers, $near, (string) ($data['company'] ?? ''));
        $info = ['sure' => $d['sure'], 'guess' => $d['guess'], 'options' => $d['options'], 'variants' => $d['variants']];

        if ($fromPlate) {
            $r = $this->catalog->resolve($data['brand'] ?? '', $data['model'] ?? '');
            if ($r['model'] !== '') [$data['brand'], $data['model']] = [$r['brand'], $r['model']];
            $info['sure'] = !empty($data['model']);

            return [$data, $info];
        }
        $raw = trim((string) ($data['model'] ?? ''));
        $data['brand'] = $d['brand'];
        $data['model'] = $d['model'];
        if (!$d['sure'] && $deep && $d['held'] && $d['options']) [$data['brand'], $data['model']] = [$d['options'][0]['brand'], $d['options'][0]['model']];
        // Konu bulma, model kesinleşmese de markası belli en güçlü adayı kullanır
        if ($data['model'] === '' && $d['held']) $data['model_guess'] = $d['options'][0]['model'] ?? $raw;

        return [array_filter($data, fn ($v) => $v !== ''), $info];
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
