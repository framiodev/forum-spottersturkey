<?php

namespace Framio\UploadExif\Console;

use Framio\UploadExif\Ai\LearnedVehicleCues;
use Framio\UploadExif\Ai\ModelRefs;
use Framio\UploadExif\Ai\VisionAnalyzer;
use GuzzleHttp\Client;
use Illuminate\Console\Command;
use Illuminate\Database\ConnectionInterface;

/**
 * Tek seferlik / artımlı görsel imza öğrenme komutu:
 * Forumdaki gerçek fotoğraflardan (ModelRefs) her marka/model için ayırt edici görsel
 * imzayı (far, ızgara, kabin/cam hattı, dingil) çıkarır ve LearnedVehicleCues'a kaydeder.
 * Daha önce öğrenilmiş modelleri atlar; yeni modeller eklendikçe sadece yenileri işler.
 */
class LearnModelCuesCommand extends Command
{
    protected $signature = 'media:learn-cues {--limit=30 : En çok işlenecek model sayısı} {--brand= : Yalnızca belirli bir marka (ör. Volvo, Mercedes-Benz)}';
    protected $description = 'Forumdaki gerçek fotoğraflardan her marka/model için ayırt edici görsel imza çıkarıp öğrenir';

    public function handle(
        ConnectionInterface $db,
        ModelRefs $refs,
        VisionAnalyzer $vision,
        LearnedVehicleCues $cues
    ): int {
        if (!$refs->available()) {
            $this->error('ModelRefs tablosu bulunamadı.');
            return 1;
        }
        $candidates = $vision->candidates(null);
        if (!$candidates) {
            $this->error('Yapılandırılmış AI sağlayıcısı yok.');
            return 1;
        }

        // Önce forumdan eksik referansları sıfır kotayla tamamla
        $added = $refs->syncFromForum(60);
        if ($added > 0) {
            $this->info("Forumdan {$added} yeni model referansı eklendi.");
        }

        $limit = max(1, (int) $this->option('limit'));
        $brandFilter = trim((string) $this->option('brand'));

        $q = $db->table(ModelRefs::TABLE)->orderByDesc('id');
        if ($brandFilter !== '') {
            $q->whereRaw('LOWER(brand) = ?', [mb_strtolower($brandFilter, 'UTF-8')]);
        }
        $rows = $q->get();

        $existingText = mb_strtolower($cues->promptText(), 'UTF-8');
        $client = new Client(['timeout' => 15, 'connect_timeout' => 4]);
        $seen = [];
        $learned = 0;

        foreach ($rows as $r) {
            if ($learned >= $limit) break;
            $brand = trim((string) $r->brand);
            $model = trim((string) $r->model);
            $url = trim((string) $r->url);
            if ($brand === '' || $model === '' || $url === '') continue;

            $key = mb_strtolower($brand . '|' . $model, 'UTF-8');
            if (isset($seen[$key])) continue;
            $seen[$key] = true;

            // Zaten öğrenilmişse tekrar kota harcama
            if (str_contains($existingText, mb_strtolower($brand . ' ' . $model, 'UTF-8'))) {
                continue;
            }

            try {
                $bytes = str_starts_with($url, '/') && is_file(public_path(ltrim($url, '/')))
                    ? (string) file_get_contents(public_path(ltrim($url, '/')))
                    : (string) $client->get($url)->getBody();
                if ($bytes === '') continue;

                $prompt = "Bu fotoğraftaki araç kesin olarak '{$brand} {$model}' modelidir.\n"
                    . "Bu modeli aynı markanın diğer yakın kasalarından/nesillerinden (ör. farklı nesil, dingil, kabin veya far tasarımı) ayıran EN BELİRGİN 1-2 somut görsel detayı kısa ve net Türkçe olarak yaz.\n"
                    . "Yalnızca şu JSON'u döndür: {\"cues\": \"kısa ayırt edici görsel detay\"}. SADECE JSON.";

                $vision->fast = true;
                $vision->cap = 15.0;
                $res = $vision->analyze($candidates, $bytes, 'image/jpeg', $prompt);
                $cueText = trim((string) ($res['data']['cues'] ?? ''));
                if ($cueText !== '') {
                    $cues->record($brand, $model, '', '', $cueText);
                    $learned++;
                    $this->line("[OK] {$brand} {$model}: {$cueText}");
                }
            } catch (\Throwable $e) {
                $this->warn("[ATLA] {$brand} {$model}: " . $e->getMessage());
            }
        }

        $this->info("Tamamlandı: {$learned} yeni modelin görsel imzası öğrenildi.");
        return 0;
    }
}
