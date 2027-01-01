<?php

namespace Framio\UploadExif\Helpers;

use Framio\UploadExif\Ai\AutoPin;
use Framio\UploadExif\Ai\PlaceReader;
use Illuminate\Database\ConnectionInterface;

/**
 * Künyede yazan yerin haritadaki noktası. Yalnız belirli bir yer pinlenir ("AŞTİ", "Antalya Otogarı", "Kızılay - Ankara");
 * il, ilçe ve otoyol geniş alandır, kendiliğinden pin almaz.
 */
class PlacePin
{
    /** Üyenin elle koyduğu ve fotoğrafın GPS'inden gelen pinler yazıdan değişmez */
    public const FIXED = ['manual', 'exif'];

    public function __construct(protected ConnectionInterface $db, protected PlaceReader $places, protected AutoPin $pins)
    {
    }

    /** @return array{lat:float, lon:float}|null */
    public function find(string $text): ?array
    {
        $text = trim($text, " \t\n\r\0\x0B*•-|_");
        if (NameList::fold($text) === '') return null;
        $parts = array_values(array_filter(array_map('trim', preg_split('/\s+[-–]\s+|\s*[,\/]\s*/u', $text))));
        $city = count($parts) > 1 ? (string) array_pop($parts) : '';
        $place = implode(' - ', $parts);
        if ($city !== '') $name = $this->places->canonical($city, $place) ?: $place . ' - ' . $city;
        else $name = $this->places->named($place) ?: $place;
        if ($this->isWide($name) || ($city === '' && $this->isWide($place))) return null;
        $c = $this->pins->coords($name);
        // Semt ve meydan gibi bilinen noktalar ("Kızılay - Ankara"): hazır koordinat tablosu, internete sorulmaz
        if (!$c && ($geo = LocationGeocoder::spot($place))) $c = [$geo['lat'], $geo['lon']];

        return $c ? ['lat' => $c[0], 'lon' => $c[1]] : null;
    }

    protected function isWide(string $name): bool
    {
        static $wide;
        if ($wide === null) {
            $wide = [];
            $data = json_decode((string) @file_get_contents(__DIR__ . '/../../resources/data/yerler.json'), true) ?: [];
            foreach (['il', 'ilce', 'otoyol'] as $kind) foreach ($data[$kind] ?? [] as $n) $wide[NameList::fold(is_array($n) ? $n[0] : $n)] = true;
            if ($this->db->getSchemaBuilder()->hasTable(NameList::TABLE)) {
                $wide += $this->db->table(NameList::TABLE)->where('type', 'place')->whereIn('kind', ['il', 'ilce', 'otoyol'])->pluck('id', 'fold')->all();
            }
            // İl yazılmamış ilçe ("Polatlı")
            foreach (array_keys($wide) as $fold) {
                $w = explode(' ', (string) $fold);
                if (count($w) > 1) {
                    array_pop($w);
                    $wide[implode(' ', $w)] ??= true;
                }
            }
        }

        return isset($wide[NameList::fold($name)]) || (bool) preg_match('/^[oed]-?\s?\d+\b/i', $name);
    }
}
