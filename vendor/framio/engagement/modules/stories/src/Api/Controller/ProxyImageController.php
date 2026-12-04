<?php

namespace Framio\Engagement\Stories\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Http\UrlGenerator;
use Framio\UploadExif\Storage\CloudStorage;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class ProxyImageController implements RequestHandlerInterface
{
    public function __construct(
        protected UrlGenerator $url,
        protected ?CloudStorage $cloudStorage = null
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $target = trim((string) Arr::get($request->getQueryParams(), 'url', ''));
        if ($target === '' || !filter_var($target, FILTER_VALIDATE_URL)) {
            return new JsonResponse(['error' => 'Geçersiz görsel adresi.'], 400);
        }

        $parsed = parse_url($target);
        $scheme = strtolower($parsed['scheme'] ?? '');
        $host = strtolower($parsed['host'] ?? '');

        if (!in_array($scheme, ['http', 'https'], true) || $host === '') {
            return new JsonResponse(['error' => 'Desteklenmeyen protokol.'], 400);
        }

        // SSRF koruması: Yalnızca forumun kendi alan adı veya Firebase depolama alan adlarına izin ver
        $allowedHosts = [];
        $forumHost = strtolower((string) parse_url($this->url->to('forum')->base(), PHP_URL_HOST));
        if ($forumHost !== '') {
            $allowedHosts[] = $forumHost;
        }
        $allowedHosts[] = 'storage.googleapis.com';
        $allowedHosts[] = 'firebasestorage.googleapis.com';

        if ($this->cloudStorage && $this->cloudStorage->customDomain() !== '') {
            $customHost = strtolower((string) parse_url($this->cloudStorage->customDomain(), PHP_URL_HOST));
            if ($customHost !== '') {
                $allowedHosts[] = $customHost;
            }
        }

        if (!in_array($host, $allowedHosts, true)) {
            return new JsonResponse(['error' => 'Bu alan adından görsel çekilmesine izin verilmiyor.'], 403);
        }

        $ctx = stream_context_create([
            'http' => [
                'timeout' => 10,
                'user_agent' => 'FramioStoriesProxy/1.0',
            ],
            'ssl' => [
                'verify_peer' => true,
                'verify_peer_name' => true,
            ],
        ]);

        $data = @file_get_contents($target, false, $ctx);
        if ($data === false) {
            return new JsonResponse(['error' => 'Görsel indirilemedi.'], 502);
        }

        $ext = strtolower(pathinfo((string) ($parsed['path'] ?? ''), PATHINFO_EXTENSION));
        $mime = match ($ext) {
            'png' => 'image/png',
            'webp' => 'image/webp',
            default => 'image/jpeg',
        };

        $response = new Response('php://memory', 200, [
            'Content-Type' => $mime,
            'Cache-Control' => 'public, max-age=3600',
            'Access-Control-Allow-Origin' => '*',
        ]);
        $response->getBody()->write($data);
        $response->getBody()->rewind();

        return $response;
    }
}
