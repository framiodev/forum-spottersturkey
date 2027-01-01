<?php

namespace Framio\UploadExif\Console;

use Carbon\Carbon;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\UploadExif\Ai\AiMemory;
use Framio\UploadExif\Ai\AiUsage;
use Framio\UploadExif\Ai\AutoPin;
use Framio\UploadExif\Ai\ModelRefs;
use Framio\UploadExif\Ai\PlaceReader;
use Framio\UploadExif\Ai\TwoLook;
use Framio\UploadExif\Ai\VehicleCatalog;
use Framio\UploadExif\Ai\VehicleReader;
use Framio\UploadExif\Ai\VisionAnalyzer;
use Framio\UploadExif\Ai\VisionHistory;
use Framio\UploadExif\Ai\VisionLocation;
use Framio\UploadExif\Ai\VisionSimilarity;
use Framio\UploadExif\Helpers\NameList;
use GuzzleHttp\Client;
use Illuminate\Console\Command;
use Illuminate\Database\ConnectionInterface;

/**
 * Gece öğrenmesi:
 *   1. yeni fotoğraflar benzerlik dizinine girer, yeri belli olanlar ve arka planı eşleşenler haritaya işlenir
 *   2. karıştırılan modellerin farkı forum fotoğraflarından (yoksa internetten) çıkarılır
 *   3. sık çekilen yerlerin değişmeyen görünümü forum fotoğraflarından, otogarlarınki internetten öğrenilir
 *   4. haftada bir künyesi belli fotoğraflarla kendini sınar; sonuç hem karneye hem paneldeki rapora yazılır
 */
class AiLearnCommand extends Command
{
    protected $signature = 'media:ai-learn {--limit=6 : Bu gece yapay zekâya sorulacak en çok soru} {--test=20 : Sınamada kullanılacak fotoğraf} {--index=400 : Dizine eklenecek en çok fotoğraf} {--posts= : Sınama yalnız bu gönderilerle (virgülle); daha önce sorulmuş olsa da} {--only= : index, pins, pairs, places, web, test (virgülle)}';
    protected $description = 'Yapay zekâ marka, model ve çekim yerini forumdan ve internetten öğrenir, sonra kendini sınar';

    protected Client $client;
    protected int $budget = 0;
    protected int $failed = 0;

    /** Sorular sınamaya ayrılmış projeye mi gidiyor */
    protected bool $apart = false;

    public function handle(
        ConnectionInterface $db,
        SettingsRepositoryInterface $settings,
        AiMemory $memory,
        ModelRefs $refs,
        VehicleCatalog $catalog,
        VehicleReader $vehicles,
        PlaceReader $places,
        VisionAnalyzer $vision,
        VisionHistory $history,
        VisionLocation $location,
        VisionSimilarity $similarity,
        AutoPin $pins,
        TwoLook $looks,
        AiUsage $usage
    ): int {
        if ($settings->get('framio-upload-exif.ai_learn', '1') === '0' || !$vision->enabled()) {
            $this->info('Gece öğrenmesi kapalı.');

            return 0;
        }
        if (!$memory->ready() || !$history->available()) {
            $this->error('Tablolar eksik; önce php flarum migrate çalıştırın.');

            return 1;
        }
        $candidates = $vision->candidates(null);
        if (!$candidates) {
            $this->error('Yapay zekâ sağlayıcısı tanımlı değil.');

            return 1;
        }
        // Sınamaya ayrılmış yedek proje varsa gece öğrenmesi ve sınama yalnız onu kullanır; birinci projenin hakkı üyelere kalır
        $candidates = $vision->withBackup($candidates, 'test');
        $this->apart = (bool) array_filter($candidates, fn ($c) => $c['source'] !== 'site');
        if (!$candidates) $this->warn('Sınamaya ayrılan projenin günlük sınırı dolu; yapay zekâya soru sorulmayacak.');
        $only = array_filter(array_map('trim', explode(',', (string) $this->option('only'))));
        // Sınama kota harcadığı için haftada bir: pazar gecesi
        $on = fn (string $step) => $only ? in_array($step, $only, true) : ($step !== 'test' || Carbon::now()->isSunday());
        $this->budget = max(0, (int) $this->option('limit'));
        $this->client = new Client(['timeout' => 25, 'connect_timeout' => 5]);
        $catalog->forget();
        $report = ['at' => Carbon::now()->toIso8601String(), 'pairs' => 0, 'places' => 0, 'web' => 0];

        if ($on('index') && $similarity->available()) {
            $this->call('media:vision-index', ['--limit' => (int) $this->option('index'), '--retry' => true]);
            try {
                $refs->syncFromForum(60);
            } catch (\Throwable $e) {
                // Örnek fotoğraf listesi yardımcıdır; hatası öğrenmeyi ve sınamayı durdurmasın
                $this->warn('Örnek fotoğraflar güncellenemedi: ' . mb_substr($e->getMessage(), 0, 160));
            }
        }

        if ($on('pins')) {
            $p = $pins->run();
            $report['pins'] = $p['told'] + $p['matched'];
            $this->line("Pin: {$p['told']} künyeden, {$p['matched']} benzer arka plandan, {$p['pending']} onay bekliyor");
        }

        $photo = function (string $url) use ($vision): ?string {
            try {
                return base64_encode($vision->shrink((string) $this->client->get(str_replace(' ', '%20', $url))->getBody(), 'image/jpeg', 768, true)[0]);
            } catch (\Throwable $e) {
                return null;
            }
        };
        // Birkaç fotoğrafı birlikte gösterip tek metin ister
        $compare = function (array $shots, string $prompt) use ($candidates, $vision): string {
            $last = array_pop($shots);
            foreach (array_slice($vision->fastOrder($candidates), 0, 2) as $c) {
                try {
                    $this->budget--;
                    $res = $vision->askAsync($this->client, ['think' => 'low'] + $c, $last['b64'], 'image/jpeg', $prompt, 45, $shots)->wait();
                    $this->failed = 0;

                    return trim((string) ($res['text'] ?? ''));
                } catch (\Throwable $e) {
                    $this->failed++;
                }
            }

            return '';
        };
        $fresh = fn (string $kind, string $name, int $days) => $db->table(AiMemory::KNOWLEDGE)->where('kind', $kind)->where('name', $name)->where('updated_at', '>', Carbon::now()->subDays($days))->exists();
        $go = fn () => $this->budget > 0 && $this->failed < 4 && $candidates && ($this->apart || $usage->spare());
        $web = [];

        if ($on('pairs')) {
            foreach (array_slice($vehicles->pairs(), 0, 40) as [$guess, $actual]) {
                if (!$go() || $report['pairs'] >= 3) break;
                $name = $guess . ' / ' . $actual;
                if ($fresh('pair', $name, 45) || $fresh('pair', $actual . ' / ' . $guess, 45)) continue;
                $shots = [];
                foreach ([$guess, $actual] as $model) {
                    $n = 0;
                    foreach ($this->photosOf($db, $catalog, $model) as $url) {
                        if ($n >= 2) break;
                        if ($b64 = $photo($url)) {
                            $shots[] = ['label' => $model, 'b64' => $b64, 'mime' => 'image/jpeg', 'of' => $model];
                            $n++;
                        }
                    }
                }
                if (count(array_unique(array_column($shots, 'of'))) < 2) {
                    $web[] = ['pair', $name, "Türkiye'deki \"{$guess}\" ile \"{$actual}\" araçları fotoğrafta DIŞ görünüşünden nasıl ayırt edilir?"];
                    continue;
                }
                $text = $compare($shots, "Örneklerin adı üstünde yazıyor; en sondaki fotoğraf \"{$actual}\". \"{$guess}\" ile \"{$actual}\" sık karıştırılıyor.\n"
                    . "Yalnız bu fotoğraflarda gerçekten gördüğün, firma renginden ve plakadan bağımsız, kalıcı 2-3 farkı yaz (far, ızgara, ön cam, yan cam çizgisi, arka, aks). Emin olmadığın farkı yazma.\n"
                    . "Yalnız şu JSON'u döndür: {\"text\": \"{$guess}: …; {$actual}: …\"} (en çok 300 karakter; fark göremiyorsan boş)");
                if ($text !== '') {
                    $memory->learn('pair', $name, $text, 'forum');
                    $report['pairs']++;
                    $this->line('Model farkı: ' . $name);
                }
            }
        }

        if ($on('places')) {
            foreach ($this->photosByPlace($db, $places) as $name => $urls) {
                if (!$go() || $report['places'] >= 3) break;
                if (count($urls) < 3 || $fresh('place', $name, 60)) continue;
                shuffle($urls);
                $shots = [];
                foreach (array_slice($urls, 0, 7) as $url) {
                    if (count($shots) < 4 && ($b64 = $photo($url))) $shots[] = ['label' => $name, 'b64' => $b64, 'mime' => 'image/jpeg'];
                }
                if (count($shots) < 3) continue;
                $text = $compare($shots, "Bu fotoğrafların hepsi \"{$name}\" çekim yerinde çekildi. Araçları YOK SAY.\n"
                    . "Fotoğrafların en az ikisinde ortak olan, yeri tanıtan değişmez özellikleri yaz: çatı, sütun, peron, cephe, zemin, çit, tabela, arkadaki bina, dağ ya da deniz. Hava, mevsim, insan ve araç yazma.\n"
                    . "Yalnız şu JSON'u döndür: {\"text\": \"…\"} (en çok 260 karakter; ortak özellik yoksa boş)");
                if ($text !== '') {
                    $memory->learn('place', $name, $text, 'forum');
                    $report['places']++;
                    $this->line('Çekim yeri: ' . $name);
                }
            }
        }

        if ($on('web')) {
            // Otogarların görünümü internetten; forumda çok çekim yapılan ilden başlanır
            $cities = $db->table('framio_seo_entities')->where('type', 'city')->groupBy('name')->selectRaw('name, COUNT(DISTINCT post_id) as n')->orderByDesc('n')->limit(81)->pluck('name');
            foreach ($cities as $city) {
                $name = $places->canonical($city, $city . ' Otogarı');
                if ($name !== '') $web[] = ['place', $name, "\"{$name}\" otobüs terminalinin DIŞ görünüşü ve peron alanı fotoğrafta nasıl tanınır (çatı, cephe, sütun, renk, tabela, çevredeki yapı ve doğa)?"];
            }
        }

        if ($on('web')) {
            foreach ($web as [$kind, $name, $question]) {
                if (!$go() || $report['web'] >= 2) break;
                if ($fresh($kind, $name, 90)) continue;
                $this->budget--;
                $text = $vision->searchText($candidates, $question . "\nİnternette ara. Yalnız kaynaklarda açıkça yazan somut görsel ayrıntıları, tek paragraf düz metin ve en çok 280 karakter olarak yaz. Bulamazsan yalnız YOK yaz.");
                if ($text === null || preg_match('/^\W*YOK\b/u', $text)) continue;
                $memory->learn($kind, $name, preg_replace('/[*_#`]+|\[[^\]]*\]/u', '', $text), 'web');
                $report['web']++;
                $this->line('İnternetten: ' . $name);
                sleep(1);
            }
        }

        if ($on('test')) $report += $this->exam($db, $candidates, $memory, $catalog, $vehicles, $places, $vision, $history, $location, $similarity, $looks, $usage);

        $old = json_decode((string) $settings->get('framio-upload-exif.ai_learn_report', ''), true) ?: [];
        $trail = array_slice(array_merge($old['trail'] ?? [], isset($report['model']) ? [['at' => $report['at'], 'model' => $report['model'], 'city' => $report['city']]] : []), -30);
        $report += array_intersect_key($old, array_flip(['model', 'city', 'place', 'ms', 'tokens']));
        $report['trail'] = $trail;
        $report['indexed'] = $similarity->available() ? $db->table(VisionSimilarity::TABLE)->whereNotNull('vec')->count() : 0;
        $report['known'] = ['pair' => count($memory->known('pair')), 'place' => count($memory->known('place'))];
        $report['feedback'] = $db->table(AiMemory::FEEDBACK)->where('source', 'user')->count();
        $settings->set('framio-upload-exif.ai_learn_report', json_encode($report, JSON_UNESCAPED_UNICODE));
        $this->info("Bitti: {$report['pairs']} model farkı, {$report['places']} çekim yeri, {$report['web']} bilgi internetten.");

        return 0;
    }

    /** Künyesinde bu model yazan fotoğraflar; her gönderiden bir tane, en yeniden */
    protected function photosOf(ConnectionInterface $db, VehicleCatalog $catalog, string $label): array
    {
        $key = VehicleCatalog::key($label);
        static $names;
        $names ??= $db->table('framio_seo_entities')->where('type', 'model')->distinct()->pluck('name')->all();
        $same = array_values(array_filter($names, fn ($n) => VehicleCatalog::key($n) === $key));

        return $same ? $db->table('framio_seo_entities')->where('type', 'model')->whereIn('name', $same)->whereNotNull('image_url')
            ->orderByDesc('post_id')->limit(40)->get(['post_id', 'image_url'])->unique('post_id')->pluck('image_url')->take(6)->all() : [];
    }

    /** Belirli bir yerde (otogar, tesis, bayi…) çekilmiş fotoğraflar; künyeden ve fotoğrafın GPS bilgisinden */
    protected function photosByPlace(ConnectionInterface $db, PlaceReader $places): array
    {
        $out = [];
        $city = $db->table('framio_seo_entities')->where('type', 'city')->whereNotNull('image_url')->pluck('name', 'image_url')->all();
        $wide = $db->getSchemaBuilder()->hasTable(NameList::TABLE)
            ? $db->table(NameList::TABLE)->where('type', 'place')->whereIn('kind', ['il', 'ilce', 'otoyol'])->pluck('id', 'fold')->all() : [];
        foreach ($db->table('framio_seo_entities')->where('type', 'place')->whereNotNull('image_url')->orderByDesc('post_id')->get(['name', 'image_url']) as $r) {
            $c = $city[$r->image_url] ?? '';
            $name = $c !== '' ? ($places->canonical($c, $r->name) ?: $r->name . ' - ' . $c) : $r->name;
            // İlçe ve otoyol tek bir görünüm taşımaz
            if (isset($wide[NameList::fold($name)]) || preg_match('/^O-?\d+/', $name)) continue;
            $out[$name][$r->image_url] = $r->image_url;
        }
        foreach ($db->table('framio_media_images')->whereNotNull('exif_data')->orderByDesc('id')->limit(3000)->get(['path', 'exif_data']) as $img) {
            $e = json_decode((string) $img->exif_data, true) ?: [];
            if (empty($e['lat']) || empty($e['lon']) || !is_numeric($e['lat']) || !str_starts_with((string) $img->path, 'http')) continue;
            if ($name = $places->near((float) $e['lat'], (float) $e['lon'])) $out[$name][$img->path] = $img->path;
        }
        uasort($out, fn ($a, $b) => count($b) <=> count($a));

        return array_map('array_values', $out);
    }

    /** Künyesi belli fotoğrafları, künyesini göstermeden okutur */
    protected function exam($db, array $candidates, AiMemory $memory, VehicleCatalog $catalog, VehicleReader $vehicles, PlaceReader $places, VisionAnalyzer $vision, VisionHistory $history, VisionLocation $location, VisionSimilarity $similarity, TwoLook $looks, AiUsage $usage): array
    {
        $want = max(0, (int) $this->option('test'));
        if (!$want || $this->failed >= 4 || !$candidates) return [];
        $done = $db->table(AiMemory::FEEDBACK)->where('source', 'test')->where('created_at', '>', Carbon::now()->subDays(90))->whereNotNull('post_id')->distinct()->pluck('post_id')->all();
        $rows = $db->table('framio_seo_entities')->where('type', 'model')->whereNotNull('image_url')->whereNotIn('post_id', $done ?: [0])->get(['post_id', 'image_url', 'discussion_id'])->unique('post_id')->shuffle();
        if ($posts = array_filter(array_map('intval', explode(',', (string) $this->option('posts'))))) {
            $rows = $db->table('framio_seo_entities')->where('type', 'model')->whereNotNull('image_url')->whereIn('post_id', $posts)->get(['post_id', 'image_url', 'discussion_id'])->unique('post_id')->values();
        }
        $model = ['right' => 0, 'wrong' => 0, 'blank' => 0];
        $city = $model;
        $place = $model;
        $ms = [];
        $tokens = [];
        $n = 0;
        $mark = function (array &$t, string $got, string $real) {
            $t[$got === '' ? 'blank' : (VehicleCatalog::key($got) === VehicleCatalog::key($real) ? 'right' : 'wrong')]++;
        };

        foreach ($rows as $row) {
            if ($n >= $want || $this->failed >= 4 || (!$this->apart && !$usage->spare())) break;
            $k = $history->kunyeOf(['post_id' => $row->post_id, 'image_url' => $row->image_url]);
            $real = $catalog->resolve($k['brand'] ?? '', $k['model'] ?? '');
            if ($real['model'] === '') continue;
            try {
                $bytes = (string) $this->client->get(str_replace(' ', '%20', $row->image_url))->getBody();
                [$small, $mime] = $vision->shrink($bytes, 'image/jpeg', TwoLook::FIRST, true);
                [$large] = $vision->shrink($bytes, 'image/jpeg', TwoLook::SOURCE, true);
                $t0 = microtime(true);
                $spent = $vision->spent;
                $vision->light = true;
                $ask = ['v' => $vision->askFast($this->client, $candidates, base64_encode($small), $mime, $looks->alone(), 6, 'minimal')];
                if ($similarity->available()) {
                    $ask['full'] = $similarity->embedAsync($this->client, $bytes, false, 10);
                    $ask['scene'] = $similarity->embedAsync($this->client, $bytes, true, 10);
                }
                $r = array_map(fn ($s) => $s['value'] ?? null, \GuzzleHttp\Promise\Utils::settle($ask)->wait());
                $vision->light = false;
                $by = $r['v']['_model'] ?? '';
                if (!$r['v']) {
                    $this->failed++;
                    $this->warn("Gönderi {$row->post_id} sorulamadı: " . mb_substr($vision->lastError, 0, 160));
                    if ($vision->lastError === 'Bütün modellerin kotası dolu') break;
                    continue;
                }
                $this->failed = 0;
                $n++;

                // Aynı aracın öbür fotoğrafları kopya sayılır: sınamada kullanılmaz
                $skip = [$row->post_id];
                if (!empty($k['plate'])) $skip = array_merge($skip, $db->table('framio_seo_entities')->where('type', 'plate')->where('name', $k['plate'])->pluck('post_id')->all());
                $near = [];
                foreach (!empty($r['full']) ? $similarity->nearestMany($r['full'], 8, 'vec', $skip) : [] as $x) {
                    $o = $history->kunyeOf($x);
                    if (!empty($o['model'])) $near[] = ['brand' => $o['brand'] ?? '', 'model' => $o['model'], 'score' => $x['score'], 'post_id' => $x['post_id']];
                }
                $first = $r['v'];
                $scenes = [];
                foreach (!empty($r['scene']) ? $similarity->nearestMany($r['scene'], 10, 'scene_vec', [$row->post_id]) : [] as $x) {
                    if ($s = $location->entitiesLocation([$x['post_id']], $x['image_url'])) $scenes[] = $s + ['score' => $x['score'], 'post_id' => $x['post_id']];
                }
                // Yüklemedeki akışın aynısı: gerekiyorsa ikinci, yakından bakış
                $before = $places->decide([PlaceReader::fields($first, true)], $scenes);
                $need = ['vehicle' => $looks->needsVehicle($first, (string) ($first['company'] ?? '')), 'place' => $before['place'] === '', 'city' => $before['city'], 'topic' => (int) $row->discussion_id];
                $second = $need['vehicle'] || $need['place'] ? $looks->second($this->client, $candidates, $large, $first, $need, 8, true) : [];
                $missed = ($need['vehicle'] || $need['place']) && !$second ? mb_substr($vision->lastError ?: 'boş yanıt', 0, 120) : '';
                $ms[] = (int) ((microtime(true) - $t0) * 1000);
                $tokens[] = $vision->spent['in'] + $vision->spent['out'] - $spent['in'] - $spent['out'];
                $asked = $vision->spent['requests'] - $spent['requests'];
                $d = $vehicles->decide($vehicles->answers($first, $second, $need['vehicle']), $near, (string) ($k['company'] ?? ''));
                $label = $real['brand'] . ' ' . $real['model'];
                $got = $d['model'] === '' ? '' : $d['brand'] . ' ' . $d['model'];
                // Beygir okunmadığı için yalnız seri yazıldıysa ("Renault T Evo") ve seri doğruysa yanlış sayılmaz
                $same = $got === $real['brand'] . ' ' . $catalog->series($real['brand'], $real['model']);
                // Kota yüzünden yarım kalan yanıt başarı ölçüsüne ve karneye girmez
                if ($missed !== '') {
                    $this->warn("Sınama $n/$want [gönderi {$row->post_id}]: $label, yakından bakış yapılamadı (ilk tahmin {$d['guess']}): $missed");
                    sleep(2);
                    continue;
                }
                $mark($model, $same ? $label : $got, $label);
                $memory->feedback('model', $d['guess'], $label, 'test', null, (int) $row->post_id);

                if (!empty($k['city'])) {
                    $w = $places->decide(!empty($second['city']) ? [PlaceReader::fields($second), PlaceReader::fields($first, true) + ['weight' => 0.5]] : [PlaceReader::fields($first, true)], $scenes);
                    $mark($city, $w['city'], $k['city']);
                    if (!empty($k['place'])) $mark($place, $w['place'], $places->canonical($k['city'], $k['place']) ?: $k['place'] . ' - ' . $k['city']);
                    if ($w['guess'] !== '') $memory->feedback('place', $w['guess'], !empty($k['place']) ? ($places->canonical($k['city'], $k['place']) ?: $k['city']) : $k['city'], 'test', null, (int) $row->post_id);
                }
                $this->line(sprintf('Sınama %d/%d [gönderi %d, %d bakış, %s sn, %s birim, %s]: %s → %s', $n, $want, $row->post_id, $asked, number_format(end($ms) / 1000, 1, ',', ''), number_format(end($tokens), 0, ',', '.'), $by . (empty($second['_model']) ? '' : ' + ' . $second['_model']), $label, $got === '' ? 'kararsız (' . $d['guess'] . ')' : $got));
                sleep(2);
            } catch (\Throwable $e) {
                $this->failed++;
            }
        }
        sort($ms);

        return $n ? ['model' => $model, 'city' => $city, 'place' => $place, 'ms' => $ms[intdiv(count($ms), 2)], 'tokens' => (int) (array_sum($tokens) / count($tokens))] : [];
    }
}
