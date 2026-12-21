<?php

namespace Framio\UploadExif\Image;

/**
 * GÃ¶rsel meta verisini byte dÃ¼zeyinde korur (yeniden kodlamada kayÄ±p olmamasÄ± iÃ§in).
 *
 *  - extractJpeg():   JPEG'deki EXIF (TIFF bloÄŸu, Ã¼retici notlarÄ± dahil), XMP, ICC renk profili ve IPTC'yi ham haliyle Ã§Ä±karÄ±r
 *  - injectJpeg():    Bu bloklarÄ± yeni kodlanmÄ±ÅŸ bir JPEG'e geri yazar
 *  - patchExif():     Ham EXIF'te IFD0 metin etiketlerini (baÅŸlÄ±k, yazar, telif, XP etiketleri) ekler/deÄŸiÅŸtirir,
 *                     yÃ¶nÃ¼ 1 yapar ve gÃ¶mÃ¼lÃ¼ kÃ¼Ã§Ã¼k resmi kaldÄ±rÄ±r; diÄŸer tÃ¼m etiketler olduÄŸu gibi kalÄ±r
 *  - injectWebpIcc(): WebP dosyasÄ±na ICC renk profilini ekler (GD profili siler; geniÅŸ renk uzaylÄ± fotoÄŸraflarda renk kaymasÄ±nÄ± Ã¶nler)
 *
 * BÃ¼tÃ¼n iÅŸlemler bellekte yapÄ±lÄ±r, diske dosya yazÄ±lmaz.
 */
class ImageMeta
{
    private const EXIF_HEADER = "Exif\x00\x00";
    private const XMP_HEADER = "http://ns.adobe.com/xap/1.0/\x00";
    private const ICC_HEADER = "ICC_PROFILE\x00";
    private const IPTC_HEADER = "Photoshop 3.0\x00";
    private const MAX_SEGMENT = 65533; // uzunluk alanÄ± dahil 65535

    /** @return array{exif:?string, xmp:?string, icc:?string, iptc:?string} */
    public static function extractJpeg(string $jpeg): array
    {
        $meta = ['exif' => null, 'xmp' => null, 'icc' => null, 'iptc' => null];
        if (substr($jpeg, 0, 2) !== "\xFF\xD8") return $meta;

        $iccChunks = [];
        foreach (self::segments($jpeg) as [$marker, $payload]) {
            if ($marker === 0xE1 && str_starts_with($payload, self::EXIF_HEADER) && $meta['exif'] === null) {
                $meta['exif'] = substr($payload, 6);
            } elseif ($marker === 0xE1 && str_starts_with($payload, self::XMP_HEADER) && $meta['xmp'] === null) {
                $meta['xmp'] = substr($payload, strlen(self::XMP_HEADER));
            } elseif ($marker === 0xE2 && str_starts_with($payload, self::ICC_HEADER)) {
                $seq = ord($payload[12] ?? "\x01");
                $iccChunks[$seq] = substr($payload, 14);
            } elseif ($marker === 0xED && str_starts_with($payload, self::IPTC_HEADER) && $meta['iptc'] === null) {
                $meta['iptc'] = $payload;
            }
        }
        if ($iccChunks) {
            ksort($iccChunks);
            $meta['icc'] = implode('', $iccChunks);
        }

        return $meta;
    }

    /** JPEG'in APP0/APP1/APP2/APP13 bÃ¶lÃ¼mlerini atar ve verilen meta verisini SOI'den hemen sonra yazar */
    public static function injectJpeg(string $jpeg, array $meta): string
    {
        if (substr($jpeg, 0, 2) !== "\xFF\xD8") return $jpeg;

        $out = "\xFF\xD8";
        // JFIF (APP0) uyumluluk iÃ§in korunur, EXIF varsa gerekmez
        if (!empty($meta['exif'])) {
            $payload = self::EXIF_HEADER . $meta['exif'];
            if (strlen($payload) <= self::MAX_SEGMENT) $out .= self::segment(0xE1, $payload);
        }
        if (!empty($meta['xmp'])) {
            $payload = self::XMP_HEADER . $meta['xmp'];
            if (strlen($payload) <= self::MAX_SEGMENT) $out .= self::segment(0xE1, $payload);
        }
        if (!empty($meta['icc'])) {
            $parts = str_split($meta['icc'], self::MAX_SEGMENT - 14);
            $n = count($parts);
            foreach ($parts as $i => $part) {
                $out .= self::segment(0xE2, self::ICC_HEADER . chr($i + 1) . chr($n) . $part);
            }
        }
        if (!empty($meta['iptc']) && strlen($meta['iptc']) <= self::MAX_SEGMENT) {
            $out .= self::segment(0xED, $meta['iptc']);
        }

        // Kalan bÃ¶lÃ¼mler: eski meta bÃ¶lÃ¼mleri atlanÄ±r, gerisi (DQT, SOF, DHT, SOS ve gÃ¶rÃ¼ntÃ¼ verisi) aynen kopyalanÄ±r
        $pos = 2;
        $len = strlen($jpeg);
        while ($pos + 4 <= $len && $jpeg[$pos] === "\xFF") {
            $marker = ord($jpeg[$pos + 1]);
            if ($marker === 0xDA) break; // SOS: buradan sonrasÄ± gÃ¶rÃ¼ntÃ¼ verisi
            $segLen = unpack('n', substr($jpeg, $pos + 2, 2))[1];
            $isMeta = in_array($marker, [0xE1, 0xE2, 0xED], true) || ($marker === 0xE0 && !empty($meta['exif']));
            if (!$isMeta) $out .= substr($jpeg, $pos, $segLen + 2);
            $pos += $segLen + 2;
        }

        return $out . substr($jpeg, $pos);
    }

    /**
     * Ham EXIF (TIFF bloÄŸu) Ã¼zerinde IFD0 etiketlerini deÄŸiÅŸtirir. IFD0 bloÄŸun sonuna yeniden yazÄ±lÄ±r;
     * Exif/GPS alt dizinleri ve diÄŸer tÃ¼m deÄŸerler yerinde kalÄ±r (ofsetler deÄŸiÅŸmez).
     *
     * @param array<int,string> $ascii  ASCII etiketler (0x010E aÃ§Ä±klama, 0x013B sanatÃ§Ä±, 0x8298 telif ...)
     * @param array<int,string> $xp     Windows XP etiketleri (UTF-16LE: 0x9C9B baÅŸlÄ±k, 0x9C9C yorum, 0x9C9D yazar, 0x9C9E anahtar kelime, 0x9C9F konu)
     */
    public static function patchExif(string $tiff, array $ascii = [], array $xp = [], bool $resetOrientation = true, bool $dropThumbnail = true): ?string
    {
        if (strlen($tiff) < 8) return null;
        $order = substr($tiff, 0, 2);
        if ($order !== 'II' && $order !== 'MM') return null;
        $le = $order === 'II';
        $u16 = fn (string $b) => unpack($le ? 'v' : 'n', $b)[1];
        $u32 = fn (string $b) => unpack($le ? 'V' : 'N', $b)[1];
        $p16 = fn (int $v) => pack($le ? 'v' : 'n', $v);
        $p32 = fn (int $v) => pack($le ? 'V' : 'N', $v);

        $ifd0 = $u32(substr($tiff, 4, 4));
        if ($ifd0 + 2 > strlen($tiff)) return null;
        $count = $u16(substr($tiff, $ifd0, 2));
        if ($ifd0 + 2 + $count * 12 + 4 > strlen($tiff)) return null;

        $entries = [];
        for ($i = 0; $i < $count; $i++) {
            $raw = substr($tiff, $ifd0 + 2 + $i * 12, 12);
            $entries[$u16(substr($raw, 0, 2))] = $raw;
        }
        $next = $dropThumbnail ? 0 : $u32(substr($tiff, $ifd0 + 2 + $count * 12, 4));

        if ($resetOrientation && isset($entries[0x0112])) {
            // SHORT, 1 deÄŸer: deÄŸer alanÄ±nÄ±n ilk 2 baytÄ±
            $entries[0x0112] = substr($entries[0x0112], 0, 8) . $p16(1) . "\x00\x00";
        }

        $out = $tiff;
        $newValue = function (int $tag, int $type, string $data) use (&$out, &$entries, $p16, $p32) {
            $countVal = $type === 1 ? strlen($data) : strlen($data); // ASCII(2) ve BYTE(1): bayt sayÄ±sÄ±
            if (strlen($data) <= 4) {
                $entries[$tag] = $p16($tag) . $p16($type) . $p32($countVal) . str_pad($data, 4, "\x00");
                return;
            }
            if (strlen($out) % 2) $out .= "\x00"; // kelime hizasÄ±
            $offset = strlen($out);
            $out .= $data;
            $entries[$tag] = $p16($tag) . $p16($type) . $p32($countVal) . $p32($offset);
        };

        foreach ($ascii as $tag => $text) {
            if ($text === null || $text === '') continue;
            $newValue($tag, 2, self::toLatin($text) . "\x00");
        }
        foreach ($xp as $tag => $text) {
            if ($text === null || $text === '') continue;
            $newValue($tag, 1, mb_convert_encoding($text, 'UTF-16LE', 'UTF-8') . "\x00\x00");
        }

        // Dahili kÃ¼Ã§Ã¼k resim kaldÄ±rÄ±ldÄ±ysa ona ait IFD0 dÄ±ÅŸÄ± veriler Ã¶nemsizdir; yeni IFD0'Ä± sona yaz
        ksort($entries);
        if (strlen($out) % 2) $out .= "\x00";
        $newIfd0 = strlen($out);
        $out .= $p16(count($entries)) . implode('', $entries) . $p32($next);
        $out = substr($out, 0, 4) . $p32($newIfd0) . substr($out, 8);

        return strlen(self::EXIF_HEADER . $out) <= self::MAX_SEGMENT ? $out : null;
    }

    /**
     * WebP'ye EXIF (TIFF bloÄŸu), XMP ve ICC ekler (indirme iÃ§in). Var olan EXIF/XMP/ICC parÃ§alarÄ± deÄŸiÅŸtirilir.
     * ParÃ§a sÄ±rasÄ± WebP belirtimine uygundur: VP8X, ICCP, gÃ¶rÃ¼ntÃ¼, EXIF, XMP.
     */
    public static function injectWebpMeta(string $webp, array $meta, int $width, int $height): string
    {
        if (substr($webp, 0, 4) !== 'RIFF' || substr($webp, 8, 4) !== 'WEBP') return $webp;

        // ParÃ§alarÄ± ayrÄ±ÅŸtÄ±r
        $chunks = [];
        $pos = 12;
        $len = strlen($webp);
        while ($pos + 8 <= $len) {
            $fourcc = substr($webp, $pos, 4);
            $size = unpack('V', substr($webp, $pos + 4, 4))[1];
            $chunks[] = [$fourcc, substr($webp, $pos + 8, $size)];
            $pos += 8 + $size + ($size % 2);
        }

        $vp8xFlags = 0;
        $image = [];
        foreach ($chunks as [$fourcc, $data]) {
            if ($fourcc === 'VP8X') {
                $vp8xFlags = ord($data[0]);
            } elseif (!in_array($fourcc, ['ICCP', 'EXIF', 'XMP '], true)) {
                $image[] = [$fourcc, $data];
                if ($fourcc === 'VP8L') $vp8xFlags |= 0x10;
            }
        }

        $icc = $meta['icc'] ?? null;
        $exif = $meta['exif'] ?? null;
        $xmp = $meta['xmp'] ?? null;
        $flags = ($vp8xFlags & 0x12) | ($icc ? 0x20 : 0) | ($exif ? 0x08 : 0) | ($xmp ? 0x04 : 0);

        $chunk = fn (string $fourcc, string $data) => $fourcc . pack('V', strlen($data)) . $data . (strlen($data) % 2 ? "\x00" : '');
        $body = 'WEBP' . $chunk('VP8X', chr($flags) . "\x00\x00\x00" . substr(pack('V', $width - 1), 0, 3) . substr(pack('V', $height - 1), 0, 3));
        if ($icc) $body .= $chunk('ICCP', $icc);
        foreach ($image as [$fourcc, $data]) $body .= $chunk($fourcc, $data);
        if ($exif) $body .= $chunk('EXIF', $exif);
        if ($xmp) $body .= $chunk('XMP ', $xmp);

        return 'RIFF' . pack('V', strlen($body)) . $body;
    }

    /** WebP'ye ICC profili ekler (VP8X kapsayÄ±cÄ±sÄ± ile). Profil sRGB ise ya da dosya zaten profilliyse dokunmaz. */
    public static function injectWebpIcc(string $webp, ?string $icc, int $width, int $height): string
    {
        if (!$icc || substr($webp, 0, 4) !== 'RIFF' || substr($webp, 8, 4) !== 'WEBP' || self::isSrgb($icc)) return $webp;

        $chunks = substr($webp, 12);
        $type = substr($chunks, 0, 4);
        if ($type === 'VP8X') {
            $flags = ord($chunks[8]);
            if ($flags & 0x20) return $webp; // zaten ICC var
            $vp8xLen = unpack('V', substr($chunks, 4, 4))[1];
            $vp8x = substr($chunks, 0, 8 + $vp8xLen);
            $vp8x[8] = chr($flags | 0x20);
            $rest = substr($chunks, 8 + $vp8xLen);
        } else {
            $alpha = $type === 'VP8L' ? 0x10 : 0; // kayÄ±psÄ±z biÃ§imde saydamlÄ±k olabilir; iÅŸaret zararsÄ±zdÄ±r
            $vp8x = 'VP8X' . pack('V', 10) . chr(0x20 | $alpha) . "\x00\x00\x00"
                . substr(pack('V', $width - 1), 0, 3) . substr(pack('V', $height - 1), 0, 3);
            $rest = $chunks;
        }

        $iccp = 'ICCP' . pack('V', strlen($icc)) . $icc . (strlen($icc) % 2 ? "\x00" : '');
        $body = 'WEBP' . $vp8x . $iccp . $rest;

        return 'RIFF' . pack('V', strlen($body)) . $body;
    }

    /**
     * APP13 (Photoshop 3.0 / IPTC) bÃ¶lÃ¼mÃ¼ oluÅŸturur. Orijinal IPTC verilirse onun kayÄ±tlarÄ± korunur,
     * yalnÄ±zca $tags iÃ§indeki alanlar deÄŸiÅŸtirilir. Karakter seti UTF-8 olarak iÅŸaretlenir.
     *
     * @param array<string,string|string[]> $tags  'kayÄ±t:alan' => deÄŸer (Ã¶rn. '2:05' baÅŸlÄ±k)
     */
    public static function buildIptc(array $tags, ?string $originalApp13 = null): string
    {
        $records = [];
        if ($originalApp13 && ($block = self::findIptcBlock($originalApp13)) !== null) {
            $pos = 0;
            $len = strlen($block);
            while ($pos + 5 <= $len && $block[$pos] === "\x1C") {
                $rec = ord($block[$pos + 1]);
                $ds = ord($block[$pos + 2]);
                $size = unpack('n', substr($block, $pos + 3, 2))[1];
                if ($size & 0x8000) break; // geniÅŸletilmiÅŸ boyut: desteklenmiyor, burada dur
                $records[] = [$rec, $ds, substr($block, $pos + 5, $size)];
                $pos += 5 + $size;
            }
        }

        $override = [];
        foreach ($tags as $key => $val) {
            [$r, $d] = array_map('intval', explode(':', $key));
            $override["$r:$d"] = true;
        }
        $records = array_values(array_filter($records, fn ($x) => !isset($override["{$x[0]}:{$x[1]}"]) && !($x[0] === 1 && $x[1] === 90)));

        $data = "\x1C\x01\x5A\x00\x03\x1B\x25\x47"; // 1:90 karakter seti = UTF-8
        foreach ($records as [$r, $d, $v]) {
            $data .= "\x1C" . chr($r) . chr($d) . pack('n', strlen($v)) . $v;
        }
        foreach ($tags as $key => $val) {
            [$r, $d] = array_map('intval', explode(':', $key));
            foreach ((array) $val as $v) {
                $v = (string) $v;
                if ($v === '') continue;
                $v = substr($v, 0, 32000);
                $data .= "\x1C" . chr($r) . chr($d) . pack('n', strlen($v)) . $v;
            }
        }

        $resource = '8BIM' . pack('n', 0x0404) . "\x00\x00" . pack('N', strlen($data)) . $data . (strlen($data) % 2 ? "\x00" : '');

        return self::IPTC_HEADER . $resource;
    }

    private static function findIptcBlock(string $app13): ?string
    {
        $pos = str_starts_with($app13, self::IPTC_HEADER) ? strlen(self::IPTC_HEADER) : 0;
        $len = strlen($app13);
        while ($pos + 12 <= $len && substr($app13, $pos, 4) === '8BIM') {
            $id = unpack('n', substr($app13, $pos + 4, 2))[1];
            $nameLen = ord($app13[$pos + 6]);
            $nameField = 1 + $nameLen + ((1 + $nameLen) % 2);
            $sizePos = $pos + 6 + $nameField;
            $size = unpack('N', substr($app13, $sizePos, 4))[1];
            $dataPos = $sizePos + 4;
            if ($id === 0x0404) return substr($app13, $dataPos, $size);
            $pos = $dataPos + $size + ($size % 2);
        }

        return null;
    }

    /**
     * Google GÃ¶rseller (IPTC/XMP) iÃ§in kÃ¼nye, telif, fotoÄŸrafÃ§Ä± ve anahtar kelimeleri
     * iÃ§eren standart Adobe XMP paketi Ã¼retir.
     *
     * @param array{title?:string, description?:string, creator?:string, credit?:string, rights?:string, licenseUrl?:string, keywords?:string[]} $info
     */
    public static function buildKunyeXmp(array $info): string
    {
        $e = static fn (string $v): string => htmlspecialchars(trim($v), ENT_XML1 | ENT_QUOTES, 'UTF-8');
        $title = $e((string) ($info['title'] ?? ''));
        $desc = $e((string) ($info['description'] ?? $title));
        $creator = $e((string) ($info['creator'] ?? ''));
        $credit = $e((string) ($info['credit'] ?? ($creator !== '' ? $creator . ' / UlaÅŸÄ±m ArÅŸiv' : 'UlaÅŸÄ±m ArÅŸiv')));
        $rights = $e((string) ($info['rights'] ?? 'Â© UlaÅŸÄ±m ArÅŸiv'));
        $licenseUrl = $e((string) ($info['licenseUrl'] ?? ''));
        $keywords = array_values(array_unique(array_filter(array_map('trim', (array) ($info['keywords'] ?? [])))));

        $subjectXml = '';
        if ($keywords) {
            $lis = implode('', array_map(static fn ($k) => '<rdf:li>' . $e($k) . '</rdf:li>', $keywords));
            $subjectXml = "<dc:subject><rdf:Bag>{$lis}</rdf:Bag></dc:subject>";
        }
        $creatorXml = $creator !== '' ? "<dc:creator><rdf:Seq><rdf:li>{$creator}</rdf:li></rdf:Seq></dc:creator>" : '';
        $licenseXml = $licenseUrl !== '' ? "<xmpRights:WebStatement>{$licenseUrl}</xmpRights:WebStatement>" : '';

        return '<?xpacket begin="\xEF\xBB\xBF" id="W5M0MpCehiHzreSzNTczkc9d"?>'
            . '<x:xmpmeta xmlns:x="adobe:ns:meta/">'
            . '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
            . '<rdf:Description rdf:about=""'
            . ' xmlns:dc="http://purl.org/dc/elements/1.1/"'
            . ' xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"'
            . ' xmlns:xmpRights="http://ns.adobe.com/xap/1.0/rights/">'
            . ($title !== '' ? "<dc:title><rdf:Alt><rdf:li xml:lang=\"x-default\">{$title}</rdf:li></rdf:Alt></dc:title>" : '')
            . ($desc !== '' ? "<dc:description><rdf:Alt><rdf:li xml:lang=\"x-default\">{$desc}</rdf:li></rdf:Alt></dc:description>" : '')
            . $creatorXml
            . "<dc:rights><rdf:Alt><rdf:li xml:lang=\"x-default\">{$rights}</rdf:li></rdf:Alt></dc:rights>"
            . "<photoshop:Credit>{$credit}</photoshop:Credit>"
            . $licenseXml
            . $subjectXml
            . '</rdf:Description></rdf:RDF></x:xmpmeta>'
            . '<?xpacket end="r"?>';
    }

    /**
     * WebP (RIFF) dosyasÄ±na XMP meta veri bloÄŸunu (XMP  chunk + VP8X bayraÄŸÄ±) gÃ¶mer.
     */
    public static function injectWebpXmp(string $webp, string $xmp): string
    {
        if (strlen($webp) < 20 || substr($webp, 0, 4) !== 'RIFF' || substr($webp, 8, 4) !== 'WEBP' || $xmp === '') {
            return $webp;
        }

        $xmpChunk = 'XMP ' . pack('V', strlen($xmp)) . $xmp . (strlen($xmp) % 2 ? "\x00" : '');
        $firstFourCc = substr($webp, 12, 4);

        // Zaten VP8X varsa XMP bayraÄŸÄ±nÄ± (0x04) aÃ§ ve mevcut XMP chunk'Ä±nÄ± deÄŸiÅŸtir/ekle
        if ($firstFourCc === 'VP8X') {
            $pos = 12;
            $len = strlen($webp);
            $out = '';
            while ($pos + 8 <= $len) {
                $fourCc = substr($webp, $pos, 4);
                $cSize = unpack('V', substr($webp, $pos + 4, 4))[1];
                $padded = $cSize + ($cSize % 2);
                $chunk = substr($webp, $pos, 8 + $padded);
                if ($fourCc === 'VP8X' && strlen($chunk) >= 18) {
                    $chunk[8] = chr(ord($chunk[8]) | 0x04);
                    $out .= $chunk;
                } elseif ($fourCc !== 'XMP ') {
                    $out .= $chunk;
                }
                $pos += 8 + $padded;
            }
            $body = 'WEBP' . $out . $xmpChunk;
            return 'RIFF' . pack('V', strlen($body)) . $body;
        }

        // Basit VP8 / VP8L ise boyutlarÄ± okuyup VP8X baÅŸlÄ±ÄŸÄ± ekleyerek XMP gÃ¶m
        $w = 0;
        $h = 0;
        if ($firstFourCc === 'VP8 ' && strlen($webp) >= 30) {
            $w = (unpack('v', substr($webp, 26, 2))[1]) & 0x3FFF;
            $h = (unpack('v', substr($webp, 28, 2))[1]) & 0x3FFF;
        } elseif ($firstFourCc === 'VP8L' && strlen($webp) >= 25) {
            $bits = unpack('V', substr($webp, 21, 4))[1];
            $w = ($bits & 0x3FFF) + 1;
            $h = (($bits >> 14) & 0x3FFF) + 1;
        }
        if ($w <= 0 || $h <= 0) {
            return $webp;
        }

        $wm1 = $w - 1;
        $hm1 = $h - 1;
        $vp8xPayload = chr(0x04) . "\x00\x00\x00"
            . chr($wm1 & 0xFF) . chr(($wm1 >> 8) & 0xFF) . chr(($wm1 >> 16) & 0xFF)
            . chr($hm1 & 0xFF) . chr(($hm1 >> 8) & 0xFF) . chr(($hm1 >> 16) & 0xFF);
        $vp8xChunk = 'VP8X' . pack('V', 10) . $vp8xPayload;

        $body = 'WEBP' . $vp8xChunk . substr($webp, 12) . $xmpChunk;
        return 'RIFF' . pack('V', strlen($body)) . $body;
    }

    public static function isSrgb(string $icc): bool
    {
        // Profil aÃ§Ä±klamasÄ± (desc etiketi) sRGB iÃ§eriyorsa standart sRGB sayÄ±lÄ±r
        return (bool) preg_match('/s\x00?R\x00?G\x00?B/', substr($icc, 0, 2048));
    }

    /** JPEG bÃ¶lÃ¼mleri: [marker, payload] (SOS'ta durur) */
    private static function segments(string $jpeg): \Generator
    {
        $pos = 2;
        $len = strlen($jpeg);
        while ($pos + 4 <= $len && $jpeg[$pos] === "\xFF") {
            $marker = ord($jpeg[$pos + 1]);
            if ($marker === 0xDA || $marker === 0xD9) return;
            if ($marker === 0x01 || ($marker >= 0xD0 && $marker <= 0xD7)) { $pos += 2; continue; }
            $segLen = unpack('n', substr($jpeg, $pos + 2, 2))[1];
            yield [$marker, substr($jpeg, $pos + 4, $segLen - 2)];
            $pos += $segLen + 2;
        }
    }

    private static function segment(int $marker, string $payload): string
    {
        return "\xFF" . chr($marker) . pack('n', strlen($payload) + 2) . $payload;
    }

    private static function toLatin(string $text): string
    {
        // ASCII etiketler TÃ¼rkÃ§e karakter taÅŸÄ±maz; okunabilir karÅŸÄ±lÄ±klara Ã§evrilir (tam metin XP/IPTC/XMP alanlarÄ±nda UTF-8/16 olarak durur)
        $map = ['Ã§' => 'c', 'Ã‡' => 'C', 'ÄŸ' => 'g', 'Ä' => 'G', 'Ä±' => 'i', 'Ä°' => 'I', 'Ã¶' => 'o', 'Ã–' => 'O', 'ÅŸ' => 's', 'Å' => 'S', 'Ã¼' => 'u', 'Ãœ' => 'U', 'Â©' => '(c)', 'Â®' => '(R)', 'â„¢' => '(TM)'];
        $text = strtr($text, $map);

        return preg_replace('/[^\x20-\x7E\n]/', '', $text);
    }
}
