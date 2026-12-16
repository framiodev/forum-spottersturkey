<?php

namespace Framio\SocialShare\Services\Planner;

use GuzzleHttp\Client;

/**
 * Algısal görsel parmak izi (64-bit dHash, 16 hex).
 * Aynı fotoğrafın yeniden boyutlanmış / sıkıştırılmış / filigranlı halleri
 * düşük Hamming mesafesiyle eşleşir.
 */
class ImageFingerprint
{
    protected Client $client;

    public function __construct()
    {
        $this->client = new Client(['timeout' => 20]);
    }

    public function hashUrl(string $url): ?string
    {
        if (!function_exists('imagecreatefromstring')) {
            return null; // GD yoksa parmak izi atlanır, plaka/post kontrolü yine çalışır
        }
        try {
            $data = $this->client->get($url)->getBody()->getContents();
            return $this->hashBinary($data);
        } catch (\Throwable $e) {
            return null;
        }
    }

    public function hashBinary(string $data): ?string
    {
        $src = @imagecreatefromstring($data);
        if (!$src) {
            return null;
        }
        // Alt %12'lik şerit (filigran / imza bölgesi) karşılaştırmaya dahil edilmez
        $w = imagesx($src);
        $h = (int) round(imagesy($src) * 0.88);
        $small = imagecreatetruecolor(9, 8);
        imagecopyresampled($small, $src, 0, 0, 0, 0, 9, 8, $w, $h);
        imagedestroy($src);

        $bits = '';
        for ($y = 0; $y < 8; $y++) {
            for ($x = 0; $x < 8; $x++) {
                $bits .= $this->gray($small, $x, $y) > $this->gray($small, $x + 1, $y) ? '1' : '0';
            }
        }
        imagedestroy($small);

        $hex = '';
        foreach (str_split($bits, 4) as $nibble) {
            $hex .= dechex(bindec($nibble));
        }
        return $hex;
    }

    public static function distance(string $a, string $b): int
    {
        $d = 0;
        for ($i = 0; $i < 16; $i++) {
            $x = hexdec($a[$i]) ^ hexdec($b[$i]);
            $d += substr_count(decbin($x), '1');
        }
        return $d;
    }

    protected function gray($img, int $x, int $y): int
    {
        $rgb = imagecolorat($img, $x, $y);
        return (int) ((($rgb >> 16) & 0xFF) * 0.299 + (($rgb >> 8) & 0xFF) * 0.587 + ($rgb & 0xFF) * 0.114);
    }
}
