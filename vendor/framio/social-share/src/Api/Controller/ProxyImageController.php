<?php

namespace Framio\SocialShare\Api\Controller;

use Flarum\Foundation\Config;
use Flarum\Http\RequestUtil;
use Framio\SocialShare\Services\Brand;
use Framio\UploadExif\Storage\CloudStorage;
use Framio\SocialShare\Services\SafeClient as Client;
use GuzzleHttp\Psr7\Uri;
use GuzzleHttp\Psr7\UriResolver;
use GuzzleHttp\RequestOptions;
use Laminas\Diactoros\Response;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\UriInterface;
use Psr\Http\Server\RequestHandlerInterface;
use RuntimeException;
use Throwable;

/**
 * Tuvale çizilecek görselleri forumun kendi adresinden sunar (yalnız üyeler).
 * Yalnız izinli alan adlarına gidilir; her yönlendirme yeniden denetlenir ve yalnız gerçek görseller geçer.
 */
class ProxyImageController implements RequestHandlerInterface
{
    /** Alt alan adlarıyla birlikte izinli dış kaynaklar: Canva, Instagram ve gönderilerdeki Flickr fotoğrafları */
    private const DOMAINS = ['canva.com', 'cdninstagram.com', 'fbcdn.net', 'staticflickr.com'];

    private const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

    private const MAX_BYTES = 40 * 1024 * 1024;

    private const MAX_REDIRECTS = 3;

    public function __construct(protected Config $config)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        RequestUtil::getActor($request)->assertRegistered();

        $url = $request->getQueryParams()['url'] ?? '';
        $url = is_string($url) ? trim($url) : '';

        if ($url === '') {
            return new JsonResponse(['error' => 'URL parametresi gerekli'], 400);
        }

        // Göreli adres forumun kendi adresine tamamlanır
        if (!preg_match('/^[a-z][a-z0-9+.-]*:/i', $url)) {
            $url = rtrim((string) $this->config->url(), '/') . '/' . ltrim($url, '/');
        }

        try {
            $body = $this->fetch(new Uri($url));
        } catch (RuntimeException $e) {
            // Kod yalnız fetch() içindeki bilinçli retlerde HTTP durumudur; ağ hatasının ayrıntısı dışarı verilmez
            $known = get_class($e) === RuntimeException::class && $e->getCode() >= 400;

            return new JsonResponse(['error' => $known ? $e->getMessage() : 'Görsel çekilemedi'], $known ? $e->getCode() : 502);
        } catch (Throwable) {
            return new JsonResponse(['error' => 'Görsel çekilemedi'], 502);
        }

        // Kaynağın bildirdiği tür değil, içeriğin kendisi esas alınır
        $type = (@getimagesizefromstring($body) ?: [])['mime'] ?? '';

        if (!in_array($type, self::TYPES, true)) {
            return new JsonResponse(['error' => 'Adres desteklenen bir görsel değil'], 415);
        }

        $response = new Response();
        $response->getBody()->write($body);

        return $response
            ->withHeader('Content-Type', $type)
            ->withHeader('Content-Length', (string) strlen($body))
            ->withHeader('X-Content-Type-Options', 'nosniff')
            ->withHeader('Content-Security-Policy', "default-src 'none'; sandbox")
            ->withHeader('Cache-Control', 'private, max-age=86400');
    }

    private function fetch(Uri $uri): string
    {
        $client = new Client();
        $tooLarge = false;

        for ($hop = 0; $hop <= self::MAX_REDIRECTS; $hop++) {
            $ip = $this->resolveAllowed($uri);
            $port = $uri->getPort() ?? ($uri->getScheme() === 'https' ? 443 : 80);

            try {
                $res = $client->get($uri, [
                    RequestOptions::TIMEOUT => 20,
                    RequestOptions::CONNECT_TIMEOUT => 5,
                    RequestOptions::HTTP_ERRORS => false,
                    RequestOptions::ALLOW_REDIRECTS => false,
                    // Sıkıştırılmış yanıt boyut sınırını aşamasın
                    RequestOptions::DECODE_CONTENT => false,
                    RequestOptions::HEADERS => [
                        'User-Agent' => 'Mozilla/5.0 (compatible; ' . Brand::get()['hashtag'] . '/1.0)',
                        'Accept' => implode(',', self::TYPES),
                    ],
                    RequestOptions::PROGRESS => function ($total, $done) use (&$tooLarge) {
                        if ($total > self::MAX_BYTES || $done > self::MAX_BYTES) {
                            $tooLarge = true;

                            return 1; // indirmeyi keser
                        }

                        return 0;
                    },
                    // Bağlantı, denetlenen IP'ye sabitlenir (DNS sonradan değişse de başka yere gidilmez)
                    'curl' => [CURLOPT_RESOLVE => [$uri->getHost() . ':' . $port . ':' . $ip]],
                ]);
            } catch (Throwable $e) {
                throw $tooLarge ? new RuntimeException('Görsel çok büyük', 413) : $e;
            }

            $status = $res->getStatusCode();

            if (in_array($status, [301, 302, 303, 307, 308], true) && $res->hasHeader('Location')) {
                $uri = UriResolver::resolve($uri, new Uri($res->getHeaderLine('Location')));
                continue;
            }

            if ($status !== 200) {
                throw new RuntimeException('Görsel çekilemedi', $status === 404 ? 404 : 502);
            }

            $body = (string) $res->getBody();

            if (strlen($body) > self::MAX_BYTES) {
                throw new RuntimeException('Görsel çok büyük', 413);
            }

            return $body;
        }

        throw new RuntimeException('Çok fazla yönlendirme', 502);
    }

    /** Adres izinliyse bağlanılacak IP'yi verir, değilse 403 ile reddeder */
    private function resolveAllowed(UriInterface $uri): string
    {
        $host = strtolower($uri->getHost());
        $site = $this->config->url();
        $own = $host !== '' && $host === strtolower($site->getHost());
        $portOk = $uri->getPort() === null || ($own && $uri->getPort() === $site->getPort());

        if (!in_array($uri->getScheme(), ['http', 'https'], true) || $uri->getUserInfo() !== '' || !$portOk || !($own || $this->isAllowedHost($host))) {
            throw new RuntimeException('Bu adrese izin verilmiyor', 403);
        }

        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : (gethostbynamel($host) ?: []);

        if (!$ips) {
            throw new RuntimeException('Görsel çekilemedi', 502);
        }

        // Sitenin kendi adresi yerel IP'ye çözülebilir (lokal kurulum, aynı sunucu); diğerleri herkese açık olmalı
        foreach ($own ? [] : $ips as $ip) {
            if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_GLOBAL_RANGE) || (int) $ip >= 224) {
                throw new RuntimeException('Bu adrese izin verilmiyor', 403);
            }
        }

        return $ips[0];
    }

    private function isAllowedHost(string $host): bool
    {
        $hosts = [];
        $domains = self::DOMAINS;

        if (class_exists(CloudStorage::class)) {
            $hosts[] = strtolower((string) parse_url(resolve(CloudStorage::class)->baseUrl(), PHP_URL_HOST));
        }

        // img.ornek.com → ornek.com: sitenin öbür alt alan adları da geçerli (lokalde canlıdaki fotoğraflar gibi)
        foreach ([...$hosts, strtolower($this->config->url()->getHost())] as $known) {
            $root = preg_replace('/^(forum|www|img|cdn|media|static)\./', '', $known, 1, $cut);
            if ($cut && str_contains($root, '.')) {
                $domains[] = $root;
            }
        }

        if (in_array($host, $hosts, true)) {
            return true;
        }

        foreach ($domains as $domain) {
            if ($host === $domain || str_ends_with($host, '.' . $domain)) {
                return true;
            }
        }

        return false;
    }
}
