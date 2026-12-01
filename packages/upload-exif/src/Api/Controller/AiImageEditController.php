<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class AiImageEditController implements RequestHandlerInterface
{
    public function __construct(
        protected SettingsRepositoryInterface $settings
    ) {}

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $body = $request->getParsedBody();
        if (!is_array($body)) {
            $body = json_decode((string) $request->getBody(), true) ?: [];
        }

        $action = trim((string) ($body['action'] ?? 'remove')); // remove | fill | topaz_enhance | topaz_denoise | topaz_sharpen
        $prompt = trim((string) ($body['prompt'] ?? ''));
        $imageDataUrl = (string) ($body['image'] ?? '');
        $maskDataUrl = (string) ($body['mask'] ?? '');

        if ($imageDataUrl === '') {
            return new JsonResponse(['error' => 'Görsel verisi eksik.'], 422);
        }

        try {
            if (str_starts_with($action, 'topaz_')) {
                $resultDataUrl = $this->runTopaz($action, $imageDataUrl);
                return new JsonResponse([
                    'image' => $resultDataUrl,
                    'provider' => 'topaz',
                    'action' => $action,
                ]);
            }

            $provider = trim((string) $this->settings->get('framio-upload-exif.ai_image_provider', 'gemini')) ?: 'gemini';

            $effectivePrompt = $action === 'remove'
                ? 'Remove the object(s) inside the white masked region completely and seamlessly fill the area with the surrounding natural background, matching lighting, perspective, and texture. Do not alter anything outside the white masked region.'
                : ($prompt !== ''
                    ? 'Edit ONLY the white masked region of the photo according to this instruction: ' . $prompt . '. Keep everything outside the white masked region identical, matching lighting, perspective, and photorealistic texture.'
                    : 'Seamlessly fill the white masked region to match the surrounding scene.');

            $resultDataUrl = match ($provider) {
                'fal' => $this->runFalFill($imageDataUrl, $maskDataUrl, $effectivePrompt),
                'openai' => $this->runOpenAiEdit($imageDataUrl, $maskDataUrl, $effectivePrompt),
                default => $this->runGeminiEdit($imageDataUrl, $maskDataUrl, $effectivePrompt),
            };

            return new JsonResponse([
                'image' => $resultDataUrl,
                'provider' => $provider,
                'action' => $action,
            ]);
        } catch (\Throwable $e) {
            return new JsonResponse(['error' => $e->getMessage()], 500);
        }
    }

    protected function resolveProviderKey(string $providerName, ?string $dedicatedSetting = null): string
    {
        if ($dedicatedSetting) {
            $k = trim((string) $this->settings->get($dedicatedSetting, ''));
            if ($k !== '') return $k;
        }

        $providers = json_decode((string) $this->settings->get('framio-upload-exif.ai_providers', '[]'), true);
        if (is_array($providers)) {
            foreach ($providers as $row) {
                if (is_array($row) && ($row['provider'] ?? '') === $providerName && !empty($row['key']) && ($row['enabled'] ?? true)) {
                    return trim((string) $row['key']);
                }
            }
        }

        if ($providerName === $this->settings->get('framio-upload-exif.ai_provider', 'gemini')) {
            $legacy = trim((string) $this->settings->get('framio-upload-exif.ai_api_key', ''));
            if ($legacy !== '') return $legacy;
        }

        return '';
    }

    protected function parseDataUrl(string $dataUrl): array
    {
        if (preg_match('#^data:([^;]+);base64,(.+)$#s', $dataUrl, $m)) {
            return [$m[1], $m[2]];
        }
        return ['image/jpeg', $dataUrl];
    }

    protected function runGeminiEdit(string $imageDataUrl, string $maskDataUrl, string $prompt): string
    {
        $apiKey = $this->resolveProviderKey('gemini');
        if ($apiKey === '') {
            throw new \RuntimeException('Gemini API anahtarı bulunamadı. Lütfen Admin → Framio Upload & EXIF → AI sekmesinden Gemini anahtarınızı ekleyin.');
        }

        $model = trim((string) $this->settings->get('framio-upload-exif.ai_image_gemini_model', 'gemini-2.5-flash-image')) ?: 'gemini-2.5-flash-image';
        [$imgMime, $imgB64] = $this->parseDataUrl($imageDataUrl);

        $parts = [
            ['text' => $prompt],
            ['inlineData' => ['mimeType' => $imgMime, 'data' => $imgB64]],
        ];

        if ($maskDataUrl !== '') {
            [$maskMime, $maskB64] = $this->parseDataUrl($maskDataUrl);
            $parts[] = ['text' => 'This second image is the binary mask. White pixels indicate the exact region to edit; black pixels must remain unchanged.'];
            $parts[] = ['inlineData' => ['mimeType' => $maskMime, 'data' => $maskB64]];
        }

        $payload = [
            'contents' => [['parts' => $parts]],
            'generationConfig' => [
                'responseModalities' => ['IMAGE', 'TEXT'],
            ],
        ];

        $url = 'https://generativelanguage.googleapis.com/v1beta/models/' . rawurlencode($model) . ':generateContent?key=' . rawurlencode($apiKey);
        $res = $this->httpJsonPost($url, $payload);

        $candidates = $res['candidates'] ?? [];
        foreach ($candidates as $cand) {
            foreach (($cand['content']['parts'] ?? []) as $part) {
                $inline = $part['inlineData'] ?? $part['inline_data'] ?? null;
                if ($inline && !empty($inline['data'])) {
                    $mime = $inline['mimeType'] ?? $inline['mime_type'] ?? 'image/png';
                    return 'data:' . $mime . ';base64,' . $inline['data'];
                }
            }
        }

        $msg = $res['error']['message'] ?? 'Gemini görsel çıktısı döndürmedi. Modelin görsel düzenlemeyi desteklediğinden emin olun (ör. gemini-2.5-flash-image).';
        throw new \RuntimeException($msg);
    }

    protected function runFalFill(string $imageDataUrl, string $maskDataUrl, string $prompt): string
    {
        $apiKey = trim((string) $this->settings->get('framio-upload-exif.ai_image_fal_key', ''));
        if ($apiKey === '') {
            throw new \RuntimeException('Fal.ai API anahtarı tanımlı değil.');
        }

        $payload = [
            'prompt' => $prompt,
            'image_url' => $imageDataUrl,
            'mask_url' => $maskDataUrl ?: $imageDataUrl,
            'output_format' => 'jpeg',
        ];

        $res = $this->httpJsonPost('https://fal.run/fal-ai/flux-pro/v1/fill', $payload, [
            'Authorization: Key ' . $apiKey,
        ]);

        $outUrl = $res['images'][0]['url'] ?? null;
        if (!$outUrl) {
            throw new \RuntimeException($res['detail'] ?? 'Fal.ai görsel döndürmedi.');
        }

        $bin = $this->httpGetBinary($outUrl);
        return 'data:image/jpeg;base64,' . base64_encode($bin);
    }

    protected function runOpenAiEdit(string $imageDataUrl, string $maskDataUrl, string $prompt): string
    {
        $apiKey = $this->resolveProviderKey('openai', 'framio-upload-exif.ai_image_openai_key');
        if ($apiKey === '') {
            throw new \RuntimeException('OpenAI API anahtarı tanımlı değil.');
        }

        [$imgMime, $imgB64] = $this->parseDataUrl($imageDataUrl);
        $tmpImg = tempnam(sys_get_temp_dir(), 'fpe_img_');
        file_put_contents($tmpImg, base64_decode($imgB64));

        $fields = [
            'model' => 'gpt-image-1',
            'prompt' => $prompt,
            'image' => new \CURLFile($tmpImg, $imgMime, 'image.png'),
        ];

        $tmpMask = null;
        if ($maskDataUrl !== '') {
            [$maskMime, $maskB64] = $this->parseDataUrl($maskDataUrl);
            $tmpMask = tempnam(sys_get_temp_dir(), 'fpe_msk_');
            file_put_contents($tmpMask, base64_decode($maskB64));
            $fields['mask'] = new \CURLFile($tmpMask, $maskMime, 'mask.png');
        }

        try {
            $ch = curl_init('https://api.openai.com/v1/images/edits');
            curl_setopt_array($ch, [
                CURLOPT_POST => true,
                CURLOPT_POSTFIELDS => $fields,
                CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $apiKey],
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => 120,
            ]);
            $raw = curl_exec($ch);
            $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);

            $res = json_decode((string) $raw, true) ?: [];
            if ($code >= 400 || empty($res['data'][0]['b64_json'])) {
                throw new \RuntimeException($res['error']['message'] ?? 'OpenAI görsel düzenleme başarısız oldu.');
            }
            return 'data:image/png;base64,' . $res['data'][0]['b64_json'];
        } finally {
            @unlink($tmpImg);
            if ($tmpMask) @unlink($tmpMask);
        }
    }

    protected function runTopaz(string $action, string $imageDataUrl): string
    {
        $apiKey = trim((string) $this->settings->get('framio-upload-exif.topaz_api_key', ''));
        if ($apiKey === '') {
            throw new \RuntimeException('Topaz Labs API anahtarı tanımlı değil.');
        }

        [$imgMime, $imgB64] = $this->parseDataUrl($imageDataUrl);
        $tmpImg = tempnam(sys_get_temp_dir(), 'fpe_tpz_');
        file_put_contents($tmpImg, base64_decode($imgB64));

        $endpoint = match ($action) {
            'topaz_denoise' => 'https://api.topazlabs.com/image/v1/denoise',
            'topaz_sharpen' => 'https://api.topazlabs.com/image/v1/sharpen',
            default => 'https://api.topazlabs.com/image/v1/enhance',
        };

        $model = match ($action) {
            'topaz_denoise' => 'Normal',
            'topaz_sharpen' => 'Standard',
            default => 'Standard V2',
        };

        try {
            $ch = curl_init($endpoint);
            curl_setopt_array($ch, [
                CURLOPT_POST => true,
                CURLOPT_POSTFIELDS => [
                    'image' => new \CURLFile($tmpImg, $imgMime, 'photo.jpg'),
                    'model' => $model,
                    'output_format' => 'jpeg',
                ],
                CURLOPT_HTTPHEADER => [
                    'X-API-Key: ' . $apiKey,
                    'Accept: image/jpeg',
                ],
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_TIMEOUT => 120,
            ]);
            $raw = curl_exec($ch);
            $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $contentType = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
            curl_close($ch);

            if ($code >= 400 || !$raw) {
                $errJson = json_decode((string) $raw, true);
                throw new \RuntimeException($errJson['message'] ?? $errJson['error'] ?? ('Topaz API hatası (HTTP ' . $code . ')'));
            }

            if (str_contains($contentType, 'application/json')) {
                $json = json_decode((string) $raw, true) ?: [];
                throw new \RuntimeException($json['message'] ?? 'Topaz API beklenmeyen JSON yanıtı döndürdü.');
            }

            $mime = str_contains($contentType, 'png') ? 'image/png' : 'image/jpeg';
            return 'data:' . $mime . ';base64,' . base64_encode($raw);
        } finally {
            @unlink($tmpImg);
        }
    }

    protected function httpJsonPost(string $url, array $payload, array $extraHeaders = []): array
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($payload),
            CURLOPT_HTTPHEADER => array_merge(['Content-Type: application/json'], $extraHeaders),
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 120,
        ]);
        $raw = curl_exec($ch);
        $err = curl_error($ch);
        curl_close($ch);

        if ($raw === false) {
            throw new \RuntimeException('API bağlantı hatası: ' . $err);
        }
        return json_decode($raw, true) ?: [];
    }

    protected function httpGetBinary(string $url): string
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_TIMEOUT => 60,
        ]);
        $raw = curl_exec($ch);
        curl_close($ch);
        if ($raw === false) {
            throw new \RuntimeException('Görsel indirilemedi.');
        }
        return $raw;
    }
}
