<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\User\User;
use Flarum\Settings\SettingsRepositoryInterface;
use Intervention\Image\ImageManager;
use Intervention\Image\Drivers\Gd\Driver as GdDriver;
use Intervention\Image\Drivers\Imagick\Driver as ImagickDriver;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Framio\UploadExif\Database\FramioImage;
use Framio\UploadExif\Storage\CloudStorage;
use Framio\UploadExif\Image\ImageMeta;
use Illuminate\Support\Str;
use Throwable;

class UploadImageController implements RequestHandlerInterface
{
    protected $uploadPath;
    protected $settings;

    public function __construct(SettingsRepositoryInterface $settings)
    {
        $this->settings = $settings;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        try {
            $actor = RequestUtil::getActor($request);
            $actor->assertRegistered();

            // 1. AYARLAR & FORMAT YAPILANDIRMASI
            $targetFormat = strtolower($this->settings->get('framio-upload-exif.image_format', 'webp')); // 'webp' veya 'jpg'
            $maxWidth     = (int) ($this->settings->get('framio-upload-exif.resize_width', 3840) ?: 3840);
            $quality      = (int) ($this->settings->get('framio-upload-exif.compression_quality', 88) ?: 88);

            // Thumbnail & Mini GeniÅŸlikleri
            $thumbWidth   = (int) ($this->settings->get('framio-upload-exif.thumb_width', 1024) ?: 1024);
            $miniWidth    = (int) ($this->settings->get('framio-upload-exif.mini_width', 250) ?: 250);

            // Dinamik CDN Image Resizing Modu (SeÃ§enek B)
            $cdnDynamicResize = (bool) $this->settings->get('framio-upload-exif.cdn_dynamic_resize', false);

            // Orijinal (Ä°mzasÄ±z Yedek) AyarlarÄ±
            $origResize  = $this->settings->get('framio-upload-exif.original_resize_width');
            $origQuality = (int) ($this->settings->get('framio-upload-exif.original_compression_quality', 95) ?: 95);

            @ini_set('memory_limit', '512M');
            @ini_set('max_execution_time', 300);

            $files = $request->getUploadedFiles();
            $file = $files['image'] ?? ($files['spotter_image'] ?? null);
            $body = $request->getParsedBody();

            $watermarkFilename = $body['watermark_type'] ?? 'none';
            $targetUsername    = $body['target_username'] ?? null;
            $customFilename    = $body['custom_filename'] ?? null;
            $customMusic       = $body['custom_music'] ?? null;
            $customGps         = $body['custom_gps'] ?? null;
            $locationName      = trim((string) ($body['location_name'] ?? ($body['shooting_location'] ?? '')));

            // Ãœye adÄ±na yÃ¼kleme yalnÄ±zca yÃ¶neticiler iÃ§in; bulunamayan Ã¼yede sessizce yÃ¶neticiye yazÄ±lmaz
            if (!$actor->isAdmin()) {
                $targetUsername = null;
            } elseif (!empty($targetUsername) && !User::where('username', trim($targetUsername))->exists()) {
                return new JsonResponse(['error' => 'SeÃ§ilen Ã¼ye bulunamadÄ±: ' . trim($targetUsername)], 422);
            }

            if (!$file || $file->getError() !== UPLOAD_ERR_OK) {
                return new JsonResponse(['error' => 'Dosya yÃ¼klenemedi veya izin verilen boyut aÅŸÄ±ldÄ±.'], 400);
            }

            // 2. DOSYA ADI & TEMÄ°ZLEME (KÃ¼nye sÄ±rasÄ±: Plaka - Firma - Marka & Model; eksik olan atlanÄ±r)
            $kunyeRaw = $body['kunye'] ?? null;
            $kunyeArr = is_string($kunyeRaw) ? (json_decode($kunyeRaw, true) ?: []) : (is_array($kunyeRaw) ? $kunyeRaw : []);
            $kPlate   = trim((string) ($body['plate']   ?? $body['plaka'] ?? $kunyeArr['plate']   ?? $kunyeArr['plaka'] ?? ''));
            $kCompany = trim((string) ($body['company'] ?? $body['firma'] ?? $kunyeArr['company'] ?? $kunyeArr['firma'] ?? ''));
            $kBrand   = trim((string) ($body['brand']   ?? $body['marka'] ?? $kunyeArr['brand']   ?? $kunyeArr['marka'] ?? ''));
            $kModel   = trim((string) ($body['model']   ?? $kunyeArr['model'] ?? ''));

            $brandModel = trim(
                ($kBrand !== '' && $kModel !== '' && stripos($kModel, $kBrand) === 0)
                    ? $kModel
                    : trim($kBrand . ' ' . $kModel)
            );
            $kunyeParts = array_values(array_filter([$kPlate, $kCompany, $brandModel], fn ($v) => $v !== ''));

            $clientFilename = $file->getClientFilename();
            if (!empty($kunyeParts)) {
                $baseName = implode(' - ', $kunyeParts);
            } else {
                $baseName = !empty($customFilename) ? trim($customFilename) : pathinfo($clientFilename, PATHINFO_FILENAME);
            }
            $displayAltText = $baseName;

            // TÃ¼rkÃ§e karakterleri ve istenmeyen sembolleri temizle
            $asciiName = Str::ascii($baseName);
            $cleanName = preg_replace('/[^A-Za-z0-9\s\.\-_]/', '', $asciiName);
            $cleanNameWithSpaces = trim(preg_replace('/\s+/', ' ', str_replace(['-', '_'], ' ', $cleanName)));
            if (empty($cleanNameWithSpaces)) {
                $cleanNameWithSpaces = 'media_' . time();
            }

            // SEO uyumlu dosya adÄ±: anahtar kelimeler baÅŸta, tire (-) ile ayrÄ±lmÄ±ÅŸ, kÄ±sa benzersiz son ek
            $urlSafeSlug = Str::slug($cleanNameWithSpaces, '-');
            if ($urlSafeSlug === '' || preg_match('/^(img|dsc|pxl|vid|mvimg|screenshot|whatsapp-image|photo|media)[-_0-9]*$/i', $urlSafeSlug)) {
                $urlSafeSlug = 'spotters-turkey-' . ($urlSafeSlug ?: date('Ymd'));
            }
            $urlSafeSlug = trim(mb_substr($urlSafeSlug, 0, 80), '-');

            // Ana gÃ¶rsel WebP; yalnÄ±zca admin panelinden aÃ§Ä±kÃ§a JPG seÃ§ilirse JPG Ã¼retilir
            $extension = ($targetFormat === 'jpg' || $targetFormat === 'jpeg') ? 'jpg' : 'webp';
            $mimeType = ($extension === 'webp') ? 'image/webp' : 'image/jpeg';

            $uniqueSuffix = strtolower(base_convert((string) time(), 10, 36) . Str::random(3));
            $safeName = $urlSafeSlug . '-' . $uniqueSuffix . '.' . $extension;
            // FiligransÄ±z orijinal her zaman JPG (EXIF'in eksiksiz taÅŸÄ±nabildiÄŸi biÃ§im)
            $origSafeName = $urlSafeSlug . '-' . $uniqueSuffix . '-orijinal.jpg';
            $thumbSafeName = $urlSafeSlug . '-' . $uniqueSuffix . '-thumb.' . $extension;
            $miniSafeName = $urlSafeSlug . '-' . $uniqueSuffix . '-mini.' . $extension;

            // Dosya bellekte iÅŸlenir; sunucuya hiÃ§bir gÃ¶rsel dosyasÄ± yazÄ±lmaz
            $sourceBytes = (string) $file->getStream();
            $isJpegSource = substr($sourceBytes, 0, 3) === "\xFF\xD8\xFF";

            // 3. META VERÄ°: dÃ¶nÃ¼ÅŸtÃ¼rmeden Ã¶nce eksiksiz hafÄ±zaya alÄ±nÄ±r
            $rawMeta = $isJpegSource ? ImageMeta::extractJpeg($sourceBytes) : ['exif' => null, 'xmp' => null, 'icc' => null, 'iptc' => null];
            $exifStream = fopen('php://memory', 'r+b');
            fwrite($exifStream, $sourceBytes);
            rewind($exifStream);
            $exifRaw = @exif_read_data($exifStream, null, true);
            fclose($exifStream);
            $cleanExif = $this->parseExif($exifRaw ? $this->flattenExif($exifRaw) : false);
            $cleanExif['all'] = $exifRaw ? $this->sanitizeExif($exifRaw) : null;
            $cleanExif['meta'] = array_map(fn ($v) => $v !== null ? base64_encode($v) : null, $rawMeta);

            $resolvedLat = isset($cleanExif['lat']) ? (float) $cleanExif['lat'] : null;
            $resolvedLon = isset($cleanExif['lon']) ? (float) $cleanExif['lon'] : null;
            $locationSource = ($resolvedLat !== null && $resolvedLon !== null) ? 'exif' : null;

            if (!empty($customGps)) {
                $gpsData = is_string($customGps) ? json_decode($customGps, true) : $customGps;
                if (!empty($gpsData) && isset($gpsData['lat']) && isset($gpsData['lon'])) {
                    $resolvedLat = (float) $gpsData['lat'];
                    $resolvedLon = (float) $gpsData['lon'];
                    $cleanExif['lat'] = $resolvedLat;
                    $cleanExif['lon'] = $resolvedLon;
                    $locationSource = !empty($gpsData['source']) ? (string) $gpsData['source'] : 'manual';
                }
            } elseif ($resolvedLat === null && $locationName !== '') {
                $geo = \Framio\UploadExif\Helpers\LocationGeocoder::geocode($locationName, true);
                if ($geo) {
                    $resolvedLat = (float) $geo['lat'];
                    $resolvedLon = (float) $geo['lon'];
                    $cleanExif['lat'] = $resolvedLat;
                    $cleanExif['lon'] = $resolvedLon;
                    $locationSource = 'kunye';
                }
            }

            // 4. GÃ–RSEL Ä°ÅLEME (Intervention Image v3, bellekte)
            $driverObj = extension_loaded('imagick') ? new ImagickDriver() : new GdDriver();
            $manager = new ImageManager($driverObj);

            // A) Orijinal (filigransÄ±z): JPG ise ve boyutlandÄ±rma ayarÄ± yoksa byte'Ä± byte'Ä±na aynÄ±sÄ± yÃ¼klenir
            if ($isJpegSource && !($origResize && (int) $origResize > 0)) {
                $origBytes = $sourceBytes;
            } else {
                $imgOrig = $manager->read($sourceBytes);
                if ($origResize && (int) $origResize > 0) {
                    $imgOrig->scaleDown(width: (int) $origResize);
                }
                $origBytes = (string) $imgOrig->toJpeg($origQuality);
                unset($imgOrig);
                // Yeniden kodlamada silinen meta veriyi geri yaz (pikseller dÃ¶ndÃ¼rÃ¼ldÃ¼ÄŸÃ¼ iÃ§in yÃ¶n 1 yapÄ±lÄ±r)
                $origMeta = $rawMeta;
                if ($origMeta['exif']) $origMeta['exif'] = ImageMeta::patchExif($origMeta['exif'], [], [], true, true);
                $origBytes = ImageMeta::injectJpeg($origBytes, $origMeta);
            }

            // B) Ana Vitrin: boyutlandÄ±r, filigran ekle, WebP olarak kodla
            $imgMain = $manager->read($sourceBytes);
            $imgMain->scaleDown(width: $maxWidth);
            $this->applyWatermark($imgMain, $watermarkFilename, $actor, $targetUsername, $manager);

            $mainWidth = $imgMain->width();
            $mainHeight = $imgMain->height();
            $mainBytes = $extension === 'webp'
                ? ImageMeta::injectWebpIcc((string) $imgMain->toWebp($quality), $rawMeta['icc'], $mainWidth, $mainHeight)
                : ImageMeta::injectJpeg((string) $imgMain->toJpeg($quality), ['icc' => $rawMeta['icc']]);

            $thumbW = min((int) $thumbWidth, $mainWidth);
            $thumbH = $mainWidth > 0 ? (int) round($mainHeight * $thumbW / $mainWidth) : null;

            // C) Statik model: kÃ¼Ã§Ã¼k boyutlar dosya olarak Ã¼retilir (dinamik modda hiÃ§ dosya Ã¼retilmez)
            $thumbBytes = $miniBytes = null;
            if (!$cdnDynamicResize) {
                $imgThumb = clone $imgMain;
                $imgThumb->scaleDown(width: $thumbWidth);
                $thumbBytes = $extension === 'webp' ? (string) $imgThumb->toWebp(82) : (string) $imgThumb->toJpeg(85);
                unset($imgThumb);

                $imgMini = clone $imgMain;
                $imgMini->scaleDown(width: $miniWidth);
                $miniBytes = $extension === 'webp' ? (string) $imgMini->toWebp(75) : (string) $imgMini->toJpeg(75);
                unset($imgMini);
            }

            unset($imgMain, $sourceBytes);

            // 5. BULUT YÃœKLEME (Firebase Storage) + GÃ–RSEL Ä°Ã‡Ä° XMP KÃœNYE GÃ–MME (Google GÃ¶rseller SEO)
            $creatorName = (!empty($targetUsername) && $actor->isAdmin()) ? trim((string) $targetUsername) : (string) ($actor->username ?? '');
            $licenseUrl = (string) $this->settings->get('framio-seo.license_url', '');
            $xmpKeywords = array_values(array_filter([$kPlate, $kCompany, $kBrand, $kModel, $locationName]));
            $kunyeXmp = ImageMeta::buildKunyeXmp([
                'title' => $displayAltText,
                'description' => trim($displayAltText . ($locationName !== '' ? ' Â· ' . $locationName : '')),
                'creator' => $creatorName,
                'licenseUrl' => $licenseUrl,
                'keywords' => $xmpKeywords,
            ]);
            if ($extension === 'webp') {
                $mainBytes = ImageMeta::injectWebpXmp($mainBytes, $kunyeXmp);
            } else {
                $mainBytes = ImageMeta::injectJpeg($mainBytes, ['xmp' => $kunyeXmp]);
            }
            $origMeta = $rawMeta;
            $origMeta['xmp'] = $kunyeXmp;
            $origBytes = ImageMeta::injectJpeg($origBytes, $origMeta);

            $customCloudMeta = array_filter([
                'kunye' => $displayAltText,
                'plate' => $kPlate,
                'company' => $kCompany,
                'brand' => $kBrand,
                'model' => $kModel,
                'location' => $locationName,
                'creator' => $creatorName,
            ], static fn ($v) => $v !== '');

            $cloud = resolve(CloudStorage::class);
            $bucket = $cloud->bucket();

            $subDir = date('Y/m');
            $cloudFolder = $cloud->folder() . '/' . $subDir . '/';
            $cloudBaseUrl = $cloud->baseUrl();

            $put = function (string $bytes, string $name, string $mime, string $downloadName) use ($bucket, $cloudFolder, $cloudBaseUrl, $customCloudMeta) {
                $meta = [
                    'contentType' => $mime,
                    'cacheControl' => 'public, max-age=31536000, immutable',
                    'contentDisposition' => 'inline; filename="' . $downloadName . '"',
                ];
                if (!empty($customCloudMeta)) {
                    $meta['metadata'] = $customCloudMeta;
                }
                $bucket->upload($bytes, [
                    'name' => $cloudFolder . $name,
                    'predefinedAcl' => 'publicRead',
                    'resumable' => false,
                    'metadata' => $meta,
                ]);

                return $cloudBaseUrl . '/' . $cloudFolder . rawurlencode($name);
            };

            $finalMainUrl = $put($mainBytes, $safeName, $mimeType, $cleanNameWithSpaces . '.' . $extension);
            $finalOrigUrl = $put($origBytes, $origSafeName, 'image/jpeg', $cleanNameWithSpaces . '_orijinal.jpg');
            unset($mainBytes, $origBytes);

            if ($thumbBytes !== null && $miniBytes !== null) {
                $finalThumbUrl = $put($thumbBytes, $thumbSafeName, $mimeType, $cleanNameWithSpaces . '_thumb.' . $extension);
                $finalMiniUrl = $put($miniBytes, $miniSafeName, $mimeType, $cleanNameWithSpaces . '_mini.' . $extension);
            } else {
                // Dinamik boyutlandÄ±rma: gÃ¶rsel sunucusu ?w= ile istenen geniÅŸliÄŸi Ã¼retir
                $finalThumbUrl = $finalMainUrl . '?w=' . $thumbWidth;
                $finalMiniUrl  = $finalMainUrl . '?w=' . $miniWidth;
            }

            // 7. KULLANICI AÅIRMA (IMPERSONATION) & VERÄ°TABANI KAYDI
            $ownerId = $actor->id;
            if ($actor->isAdmin() && !empty($targetUsername)) {
                $targetUser = User::where('username', trim($targetUsername))->first();
                if ($targetUser) {
                    $ownerId = $targetUser->id;
                }
            }

            $imageModel = new FramioImage();
            $imageModel->user_id = $ownerId;
            $imageModel->filename = $cleanNameWithSpaces . '.' . $extension;
            $imageModel->path = $finalMainUrl;
            $imageModel->thumb_path = $finalThumbUrl; // Mesaj alanlarÄ±nda hÄ±zlÄ± yÃ¼klenen 1024px Thumbnail
            $imageModel->original_path = $finalOrigUrl;
            $imageModel->mime_type = $mimeType;
            // SeÃ§ilen imza hatÄ±rlanÄ±r (sosyal medyada orijinal Ã¼zerine aynÄ± imza basÄ±lÄ±r)
            if ($watermarkFilename && $watermarkFilename !== 'none' && $imageModel->getConnection()->getSchemaBuilder()->hasColumn('framio_media_images', 'watermark')) {
                $imageModel->watermark = $watermarkFilename;
                $imageModel->watermark_owner = ($actor->isAdmin() && !empty($targetUsername)) ? trim($targetUsername) : $actor->username;
            }
            $imageModel->exif_data = json_encode($cleanExif);
            if ($imageModel->getConnection()->getSchemaBuilder()->hasColumn('framio_media_images', 'latitude')) {
                $imageModel->latitude = $resolvedLat;
                $imageModel->longitude = $resolvedLon;
                $imageModel->location_name = $locationName !== '' ? mb_substr($locationName, 0, 255) : null;
                $imageModel->location_source = $locationSource;
            }
            $imageModel->width = $mainWidth ?? null;
            $imageModel->height = $mainHeight ?? null;
            $imageModel->thumb_width = $thumbW ?? null;
            $imageModel->thumb_height = $thumbH ?? null;

            if (!empty($customMusic)) {
                $musicData = is_string($customMusic) ? json_decode($customMusic, true) : $customMusic;
                if (!empty($musicData)) {
                    $imageModel->music_data = json_encode($musicData);
                }
            }

            $imageModel->save();

            $activeTag = trim($this->settings->get('framio-upload-exif.active_bbcode_tag', 'framio-image') ?: 'framio-image');
            $activeTag = preg_replace('/[^a-zA-Z0-9_-]/', '', $activeTag);
            if (empty($activeTag)) $activeTag = 'framio-image';

            // BBCode'da thumb_path kullanÄ±yoruz ki konu sayfalarÄ± sÃ¼per hÄ±zlÄ± aÃ§Ä±lsÄ±n!
            $bbcode = "[{$activeTag} id={$imageModel->id} url=\"{$imageModel->thumb_path}\" alt=\"{$displayAltText}\"]";

            return new JsonResponse([
                'id' => $imageModel->id,
                'url' => $imageModel->path,
                'thumb_url' => $imageModel->thumb_path,
                'original_url' => \Framio\UploadExif\Helpers\OriginalAccess::canView($actor, $this->settings) ? $imageModel->original_path : null,
                'bbcode' => $bbcode,
                'music_data' => $imageModel->music_data ? json_decode($imageModel->music_data, true) : null,
                'exif_data' => $cleanExif,
            ]);

        } catch (Throwable $e) {

            // Yakalanan hata Debug modÃ¼lÃ¼ne (Framio General) tam yÄ±ÄŸÄ±nÄ±yla dÃ¼ÅŸsÃ¼n
            if (class_exists(\Framio\General\Debug\DebugLog::class)) {
                try {
                    resolve(\Framio\General\Debug\DebugLog::class)->recordException($e, $request);
                } catch (Throwable $ignored) {
                }
            }

            return new JsonResponse([
                'error' => 'GÃ¶rsel iÅŸlenirken veya yÃ¼klenirken bir hata oluÅŸtu: ' . $e->getMessage()
            ], 500);
        }
    }

    protected function applyWatermark(&$image, $watermarkFilename, $actor, $targetUsername, $manager)
    {
        if ($watermarkFilename === 'none' || empty($watermarkFilename)) {
            return;
        }

        $baseWmDir = public_path('assets/watermarks');
        $validWmPath = null;

        if ($actor->isAdmin() && !empty($targetUsername)) {
            $candidate = $baseWmDir . '/' . trim($targetUsername) . '/' . $watermarkFilename;
            if (file_exists($candidate)) $validWmPath = $candidate;
        }

        if (!$validWmPath) {
            $userWm = $baseWmDir . '/' . $actor->username . '/' . $watermarkFilename;
            $globalWm = $baseWmDir . '/global/' . $watermarkFilename;
            $rootWm = $baseWmDir . '/' . $watermarkFilename;
            if (file_exists($userWm)) $validWmPath = $userWm;
            elseif (file_exists($globalWm)) $validWmPath = $globalWm;
            elseif (file_exists($rootWm)) $validWmPath = $rootWm;
        }

        if ($validWmPath) {
            $wm = $manager->read($validWmPath);
            $targetWidth = $image->width();
            $wm->scale(width: $targetWidth); // Her zaman tam geniÅŸlik: imza fotoÄŸraftan darsa bÃ¼yÃ¼tÃ¼lÃ¼r, geniÅŸse kÃ¼Ã§Ã¼ltÃ¼lÃ¼r
            $image->place($wm, 'bottom');
            unset($wm);
        }
    }

    protected function parseExif($exif)
    {
        if (!is_array($exif)) return [];

        $clean = [];
        $clean['make'] = $exif['Make'] ?? null;
        $clean['model'] = $exif['Model'] ?? null;
        $clean['lens'] = $exif['UndefinedTag:0xA434'] ?? ($exif['LensModel'] ?? null);
        $clean['artist'] = $exif['Artist'] ?? null;
        $clean['software'] = $exif['Software'] ?? null;
        $clean['copyright'] = $exif['Copyright'] ?? null;
        $clean['description'] = $exif['ImageDescription'] ?? null;
        
        if (isset($exif['FNumber'])) {
            $clean['aperture'] = 'f/' . $this->solveFraction($exif['FNumber']);
        }
        if (isset($exif['ExposureTime'])) {
            $clean['exposure'] = $this->formatExposureTime($exif['ExposureTime']);
        }
        if (isset($exif['ISOSpeedRatings'])) {
            $clean['iso'] = is_array($exif['ISOSpeedRatings']) ? $exif['ISOSpeedRatings'][0] : $exif['ISOSpeedRatings'];
        }
        if (isset($exif['FocalLength'])) {
            $clean['focal'] = $this->solveFraction($exif['FocalLength']) . 'mm';
        }
        if (isset($exif['FocalLengthIn35mmFilm'])) {
            $clean['focal_35mm'] = (int)$exif['FocalLengthIn35mmFilm'] . 'mm';
        }
        if (isset($exif['DateTimeOriginal'])) {
            $clean['date'] = $exif['DateTimeOriginal'];
        }
        if (isset($exif['MeteringMode'])) {
            $clean['metering_mode'] = (int)$exif['MeteringMode'];
        }
        if (isset($exif['ExposureBiasValue'])) {
            $clean['exposure_bias'] = $this->solveFraction($exif['ExposureBiasValue']);
        }
        if (isset($exif['MaxApertureValue'])) {
            $clean['max_aperture'] = 'f/' . $this->solveFraction($exif['MaxApertureValue']);
        }
        if (isset($exif['Flash'])) {
            $clean['flash'] = (int)$exif['Flash'];
        }
        if (isset($exif['WhiteBalance'])) {
            $clean['white_balance'] = (int)$exif['WhiteBalance'];
        }
        if (isset($exif['ColorSpace'])) {
            $clean['color_space'] = (int)$exif['ColorSpace'];
        }
        if (isset($exif['ExposureProgram'])) {
            $clean['exposure_program'] = (int)$exif['ExposureProgram'];
        }
        if (isset($exif['SubjectDistance'])) {
            $clean['subject_distance'] = $this->solveFraction($exif['SubjectDistance']);
        }
        if (isset($exif['BrightnessValue'])) {
            $clean['brightness'] = $this->solveFraction($exif['BrightnessValue']);
        }
        if (isset($exif['LightSource'])) {
            $clean['light_source'] = (int)$exif['LightSource'];
        }
        if (isset($exif['Sharpness'])) {
            $clean['sharpness'] = (int)$exif['Sharpness'];
        }
        $clean['lens_make'] = $exif['LensMake'] ?? ($exif['UndefinedTag:0xA433'] ?? ($clean['make'] ?? null));
        $clean['body_serial'] = $exif['BodySerialNumber'] ?? ($exif['SerialNumber'] ?? ($exif['UndefinedTag:0xA431'] ?? null));
        $clean['exif_version'] = $exif['ExifVersion'] ?? '0232';

        // GPS
        if (isset($exif['GPSLatitude']) && isset($exif['GPSLongitude']) && isset($exif['GPSLatitudeRef']) && isset($exif['GPSLongitudeRef'])) {
            $clean['lat'] = $this->getGpsCoord($exif['GPSLatitude'], $exif['GPSLatitudeRef']);
            $clean['lon'] = $this->getGpsCoord($exif['GPSLongitude'], $exif['GPSLongitudeRef']);
        }

        return array_filter($clean);
    }

    protected function extractRawExifApp1(string $filePath): ?string
    {
        $handle = @fopen($filePath, 'rb');
        if (!$handle) return null;
        
        $soi = fread($handle, 2);
        if ($soi !== "\xFF\xD8") {
            fclose($handle);
            return null;
        }

        while (!feof($handle)) {
            $markerHeader = fread($handle, 2);
            if (strlen($markerHeader) < 2 || $markerHeader[0] !== "\xFF") {
                break;
            }
            $marker = ord($markerHeader[1]);
            if ($marker === 0xD8 || $marker === 0xD9 || ($marker >= 0xD0 && $marker <= 0xD7)) {
                continue;
            }
            $lenBytes = fread($handle, 2);
            if (strlen($lenBytes) < 2) break;
            $len = unpack('n', $lenBytes)[1];
            $payload = fread($handle, $len - 2);

            if ($marker === 0xE1) { // APP1
                if (substr($payload, 0, 6) === "Exif\x00\x00") {
                    fclose($handle);
                    return "\xFF\xE1" . $lenBytes . $payload;
                }
            } elseif ($marker === 0xDA) { // SOS
                break;
            }
        }
        fclose($handle);
        return null;
    }

    /** BÃ¶lÃ¼mlÃ¼ exif_read_data Ã§Ä±ktÄ±sÄ±nÄ± parseExif'in beklediÄŸi dÃ¼z yapÄ±ya Ã§evirir */
    protected function flattenExif(array $sections): array
    {
        $flat = [];
        foreach ($sections as $name => $tags) {
            if ($name === 'COMPUTED' || $name === 'THUMBNAIL' || !is_array($tags)) continue;
            $flat = array_merge($flat, $tags);
        }
        $flat['COMPUTED'] = $sections['COMPUTED'] ?? [];

        return $flat;
    }

    /**
     * Okunabilen bÃ¼tÃ¼n EXIF etiketleri (bÃ¶lÃ¼m bÃ¶lÃ¼m). Ä°kili veriler (Ã¼retici notlarÄ± vb.) burada tutulmaz;
     * onlar ham EXIF bloÄŸunda (meta.exif) eksiksiz saklanÄ±r.
     */
    protected function sanitizeExif($value, int $depth = 0)
    {
        if (is_array($value)) {
            $out = [];
            foreach ($value as $k => $v) {
                if ($depth === 0 && $k === 'THUMBNAIL') continue;
                $clean = $this->sanitizeExif($v, $depth + 1);
                if ($clean !== null) $out[$k] = $clean;
            }
            return $out;
        }
        if (is_string($value)) {
            if (strlen($value) > 2000 || !mb_check_encoding($value, 'UTF-8') || preg_match('/[\x00-\x08\x0E-\x1F]/', rtrim($value, "\x00"))) {
                return null;
            }
            return rtrim($value, "\x00");
        }

        return $value;
    }

    protected function formatExposureTime($val)
    {
        if (empty($val)) return null;
        if (is_numeric($val)) {
            $num = (float)$val;
            if ($num <= 0) return null;
            if ($num < 1) {
                $denom = round(1 / $num);
                return "1/{$denom}s";
            }
            return round($num, 1) . 's';
        }
        $parts = explode('/', $val);
        if (count($parts) === 2 && $parts[1] != 0) {
            $n = (float)$parts[0];
            $d = (float)$parts[1];
            if ($n == 0) return null;
            $sec = $n / $d;
            if ($sec < 1) {
                $denom = round($d / $n);
                return "1/{$denom}s";
            }
            return round($sec, 1) . 's';
        }
        return $val . 's';
    }

    protected function solveFraction($fraction)
    {
        if (is_numeric($fraction)) return $fraction;
        $parts = explode('/', $fraction);
        if (count($parts) === 2 && $parts[1] != 0) {
            return round($parts[0] / $parts[1], 2);
        }
        return $fraction;
    }

    protected function getGpsCoord($coordinate, $hemisphere)
    {
        if (!is_array($coordinate)) return 0;
        for ($i = 0; $i < 3; $i++) {
            $part = $coordinate[$i];
            $parts = explode('/', $part);
            if (count($parts) <= 0) return 0;
            if (count($parts) == 1) $coordinate[$i] = $parts[0];
            else $coordinate[$i] = floatval($parts[0]) / floatval($parts[1]);
        }
        $degrees = $coordinate[0];
        $minutes = $coordinate[1];
        $seconds = $coordinate[2];
        $sign = ($hemisphere == 'W' || $hemisphere == 'S') ? -1 : 1;
        return $sign * ($degrees + ($minutes / 60) + ($seconds / 3600));
    }
}
