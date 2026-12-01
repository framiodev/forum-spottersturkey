<?php

namespace Framio\UploadExif\Ai;

use Flarum\Settings\SettingsRepositoryInterface;

/**
 * Sitede paylaşılan ve kullanıcıların onayladığı/düzelttiği künyelerden
 * marka/model ayırt edici ipuçlarını ve sık yapılan karışıklıkları öğrenir.
 */
class LearnedVehicleCues
{
    private const KEY = 'framio-upload-exif.learned_vehicle_cues';
    private const MAX_MODELS = 60;

    public function __construct(protected SettingsRepositoryInterface $settings)
    {
    }

    /**
     * @return array<string, array{brand: string, model: string, hits: int, confused_with: array<string, int>, cues: string[]}>
     */
    public function all(): array
    {
        $raw = (string) $this->settings->get(self::KEY, '');
        $decoded = $raw !== '' ? json_decode($raw, true) : [];
        return is_array($decoded) ? $decoded : [];
    }

    /**
     * Kullanıcı bir künyeyi onayladığında veya AI tahminini düzelttiğinde öğrenir.
     */
    public function record(string $brand, string $model, string $aiWrongBrand = '', string $aiWrongModel = '', string $cue = ''): void
    {
        $brand = trim($brand);
        $model = trim($model);
        if ($brand === '' || $model === '') return;

        $key = mb_strtolower($brand . '|' . $model, 'UTF-8');
        $map = $this->all();

        if (!isset($map[$key])) {
            $map[$key] = [
                'brand' => $brand,
                'model' => $model,
                'hits' => 0,
                'confused_with' => [],
                'cues' => [],
            ];
        }

        $map[$key]['brand'] = $brand;
        $map[$key]['model'] = $model;
        $map[$key]['hits'] = ((int) ($map[$key]['hits'] ?? 0)) + 1;

        $wrongLabel = trim(trim($aiWrongBrand) . ' ' . trim($aiWrongModel));
        $realLabel = trim($brand . ' ' . $model);
        if ($wrongLabel !== '' && mb_strtolower($wrongLabel, 'UTF-8') !== mb_strtolower($realLabel, 'UTF-8')) {
            $confused = (array) ($map[$key]['confused_with'] ?? []);
            $confused[$wrongLabel] = ((int) ($confused[$wrongLabel] ?? 0)) + 1;
            arsort($confused);
            $map[$key]['confused_with'] = array_slice($confused, 0, 4, true);
        }

        $cue = trim($cue);
        if ($cue !== '' && mb_strlen($cue, 'UTF-8') >= 8) {
            $cues = (array) ($map[$key]['cues'] ?? []);
            if (!in_array($cue, $cues, true)) {
                array_unshift($cues, mb_substr($cue, 0, 140, 'UTF-8'));
                $map[$key]['cues'] = array_slice($cues, 0, 3);
            }
        }

        // En çok kullanılan/düzeltilen modelleri tut
        uasort($map, function ($a, $b) {
            $ca = array_sum((array) ($a['confused_with'] ?? []));
            $cb = array_sum((array) ($b['confused_with'] ?? []));
            if ($ca !== $cb) return $cb <=> $ca;
            return ((int) ($b['hits'] ?? 0)) <=> ((int) ($a['hits'] ?? 0));
        });
        $map = array_slice($map, 0, self::MAX_MODELS, true);

        $this->settings->set(self::KEY, json_encode($map, JSON_UNESCAPED_UNICODE));
    }

    /**
     * Prompt'a eklenecek öğrenilmiş ayrım ve görsel ipucu özetini üretir.
     */
    public function promptText(): string
    {
        $map = $this->all();
        if (!$map) return '';

        $lines = [];
        foreach ($map as $entry) {
            $label = trim(($entry['brand'] ?? '') . ' ' . ($entry['model'] ?? ''));
            if ($label === '') continue;

            $parts = [];
            $confused = array_keys((array) ($entry['confused_with'] ?? []));
            if ($confused) {
                $parts[] = implode(', ', array_slice($confused, 0, 2)) . ' ile karıştırma';
            }
            $cues = (array) ($entry['cues'] ?? []);
            if ($cues) {
                $parts[] = $cues[0];
            }
            if ($parts) {
                $lines[] = '- ' . $label . ': ' . implode('; ', $parts);
            }
            if (count($lines) >= 20) break;
        }

        if (!$lines) return '';
        return "\nForum gönderilerinden öğrenilen marka/model ayrımları:\n" . implode("\n", $lines) . "\n";
    }
}
