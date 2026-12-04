<?php

namespace Framio\Engagement\Stories\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Http\UrlGenerator;
use GuzzleHttp\Client;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class ProxyImageController implements RequestHandlerInterface
{
    public function __construct(
        protected UrlGenerator $url
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $target = trim((string) Arr::get($request->getQueryParams(), 'url', ''));
        if ($target === '') {
            return new JsonResponse(['error' => 'Görsel adresi gerekli.'], 400);
        }

        // Göreli URL'leri forum taban adresiyle tamamla
        if (!preg_match('#^https?://#i', $target)) {
            $target = rtrim($this->url->to('forum')->base(), '/') . '/' . ltrim($target, '/');
        }

        if (!filter_var($target, FILTER_VALIDATE_URL)) {
            return new JsonResponse(['error' => 'Geçersiz görsel adresi.'], 400);
        }

        $parsed = parse_url($target);
        $scheme = strtolower($parsed['scheme'] ?? '');
        $host = strtolower($parsed['host'] ?? '');

        if (!in_array($scheme, ['http', 'https'], true) || $host === '') {
            return new JsonResponse(['error' => 'Desteklenmeyen protokol.'], 400);
        }

        // SSRF koruması: Yerel ağ ve loopback IP'lerini engelle (forumun kendi host'u hariç)
        $forumHost = strtolower((string) parse_url($this->url->to('forum')->base(), PHP_URL_HOST));
        if ($host !== $forumHost) {
            $ip = gethostbyname($host);
            if ($ip !== $host && !filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
                return new JsonResponse(['error' => 'Yerel ağ adreslerine izin verilmiyor.'], 403);
            }
        }

        try {
            $client = new Client([
                'timeout' => 15,
                'verify' => false,
                'headers' => [
                    'User-Agent' => 'Mozilla/5.0 (compatible; FramioStoriesProxy/1.0)',
                    'Accept' => 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
                ],
            ]);

            $res = $client->get($target);
            $contentType = $res->getHeaderLine('Content-Type') ?: 'image/jpeg';

            if (!str_starts_with(strtolower($contentType), 'image/')) {
                return new JsonResponse(['error' => 'Hedef geçerli bir görsel değil.'], 415);
            }

            $response = new Response('php://memory', 200, [
                'Content-Type' => $contentType,
                'Cache-Control' => 'public, max-age=86400',
                'Access-Control-Allow-Origin' => '*',
            ]);
            $response->getBody()->write((string) $res->getBody());
            $response->getBody()->rewind();

            return $response;
        } catch (\Throwable $e) {
            return new JsonResponse(['error' => 'Görsel indirilemedi: ' . $e->getMessage()], 502);
        }
    }
}
