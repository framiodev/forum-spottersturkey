<?php

namespace Framio\UploadExif\Console;

use Flarum\Console\AbstractCommand;
use Flarum\Settings\SettingsRepositoryInterface;
use Flarum\User\User;
use Framio\UploadExif\Database\FramioImage;
use Framio\UploadExif\Image\ImageMeta;
use Framio\UploadExif\Storage\CloudStorage;
use Illuminate\Database\ConnectionInterface;
use Symfony\Component\Console\Input\InputOption;

/**
 * Mevcut (eski) Firebase gÃ¶rsellerinin URL'sini deÄŸiÅŸtirmeden iÃ§lerine
 * standart XMP kÃ¼nye meta verisi ve Firebase Ã¶zel meta verisi gÃ¶mer.
 *
 * KullanÄ±m:
 *   php flarum media:embed-xmp --limit=50
 *   php flarum media:embed-xmp --limit=500 --force
 *   php flarum media:embed-xmp --dry-run
 */
class EmbedXmpCommand extends AbstractCommand
{
    public function __construct(
        protected ConnectionInterface $db,
        protected SettingsRepositoryInterface $settings
    ) {
        parent::__construct();
    }

    protected function configure()
    {
        $this->setName('media:embed-xmp')
            ->setDescription('Eski Firebase gÃ¶rsellerinin iÃ§ine URL deÄŸiÅŸtirmeden XMP kÃ¼nye ve telif meta verisi gÃ¶mer.')
            ->addOption('limit', null, InputOption::VALUE_REQUIRED, 'Bu Ã§alÄ±ÅŸmada iÅŸlenecek en fazla gÃ¶rsel sayÄ±sÄ±', '100')
            ->addOption('force', null, InputOption::VALUE_NONE, 'Zaten XMP gÃ¶mÃ¼lmÃ¼ÅŸ gÃ¶rselleri de yeniden iÅŸle')
            ->addOption('dry-run', null, InputOption::VALUE_NONE, 'DeÄŸiÅŸiklik yapmadan sadece Ã¶zet gÃ¶ster');
    }

    protected function fire(): int
    {
        $cloud = resolve(CloudStorage::class);
        if (!$cloud->isConfigured()) {
            $this->error('Firebase Storage yapÄ±landÄ±rÄ±lmamÄ±ÅŸ.');
            return 1;
        }

        $limit = max(1, (int) $this->input->getOption('limit'));
        $force = (bool) $this->input->getOption('force');
        $dry = (bool) $this->input->getOption('dry-run');
        $licenseUrl = (string) $this->settings->get('framio-seo.license_url', '');
        $bucket = $cloud->bucket();
        $hasEntitiesTable = $this->db->getSchemaBuilder()->hasTable('framio_seo_entities');

        $images = FramioImage::query()
            ->whereNotNull('path')
            ->where('path', '!=', '')
            ->orderByDesc('id')
            ->limit($limit)
            ->get();

        $this->info(count($images) . ' gÃ¶rsel taranÄ±yor...');
        $ok = 0;
        $skipped = 0;
        $failed = 0;

        foreach ($images as $img) {
            $objectName = $cloud->objectName((string) $img->path);
            if (!$objectName) {
                $skipped++;
                continue;
            }

            try {
                $object = $bucket->object($objectName);
                if (!$object->exists()) {
                    $skipped++;
                    continue;
                }

                $info = $object->info();
                $existingMeta = (array) ($info['metadata'] ?? []);
                if (!$force && !empty($existingMeta['xmp_embedded'])) {
                    $skipped++;
                    continue;
                }

                $creator = $img->user_id ? (string) (User::where('id', $img->user_id)->value('username') ?? '') : '';
                $title = trim((string) ($img->title ?: pathinfo((string) $img->filename, PATHINFO_FILENAME)));
                $location = trim((string) ($img->location_name ?? ''));
                $keywords = [];

                if ($hasEntitiesTable) {
                    $ents = $this->db->table('framio_seo_entities')
                        ->where('image_url', $img->path)
                        ->get(['type', 'name']);
                    foreach ($ents as $ent) {
                        if (!empty($ent->name)) {
                            $keywords[] = (string) $ent->name;
                        }
                    }
                }
                if ($location !== '') {
                    $keywords[] = $location;
                }

                $desc = trim((string) ($img->description ?: ($title . ($location !== '' ? ' Â· ' . $location : ''))));
                $xmp = ImageMeta::buildKunyeXmp([
                    'title' => $title,
                    'description' => $desc,
                    'creator' => $creator,
                    'licenseUrl' => $licenseUrl,
                    'keywords' => $keywords,
                ]);

                if ($dry) {
                    $this->info("[DRY-RUN] #{$img->id} {$objectName} -> {$title}");
                    $ok++;
                    continue;
                }

                $bytes = $object->downloadAsString();
                $isWebp = substr($bytes, 0, 4) === 'RIFF' && substr($bytes, 8, 4) === 'WEBP';
                $isJpeg = substr($bytes, 0, 2) === "\xFF\xD8";

                if ($isWebp) {
                    $bytes = ImageMeta::injectWebpXmp($bytes, $xmp);
                    $mime = 'image/webp';
                } elseif ($isJpeg) {
                    $rawMeta = ImageMeta::extractJpeg($bytes);
                    $rawMeta['xmp'] = $xmp;
                    $bytes = ImageMeta::injectJpeg($bytes, $rawMeta);
                    $mime = 'image/jpeg';
                } else {
                    $skipped++;
                    continue;
                }

                $customMeta = array_filter([
                    'kunye' => $title,
                    'location' => $location,
                    'creator' => $creator,
                    'xmp_embedded' => '1',
                ], static fn ($v) => $v !== '');

                $bucket->upload($bytes, [
                    'name' => $objectName,
                    'predefinedAcl' => 'publicRead',
                    'resumable' => false,
                    'metadata' => [
                        'contentType' => $mime,
                        'cacheControl' => 'public, max-age=31536000, immutable',
                        'contentDisposition' => $info['contentDisposition'] ?? ('inline; filename="' . basename($objectName) . '"'),
                        'metadata' => array_merge($existingMeta, $customMeta),
                    ],
                ]);

                $ok++;
            } catch (\Throwable $e) {
                $failed++;
                $this->error("#{$img->id} hata: " . $e->getMessage());
            }
        }

        $this->info("TamamlandÄ±: {$ok} gÃ¼ncellendi, {$skipped} atlandÄ±, {$failed} hata.");
        return 0;
    }
}
