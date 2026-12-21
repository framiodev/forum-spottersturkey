<?php

namespace Framio\Ads\Controller;

use Flarum\Settings\SettingsRepositoryInterface;
use Laminas\Diactoros\Response\TextResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class AdsTxtController implements RequestHandlerInterface
{
    public function __construct(
        protected SettingsRepositoryInterface $settings
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $content = trim((string) $this->settings->get('framio-ads.ads_txt', ''));

        if ($content === '') {
            $pubId = trim((string) $this->settings->get('framio-ads.publisher_id', ''));
            if ($pubId !== '') {
                $cleanPub = str_starts_with($pubId, 'ca-') ? substr($pubId, 3) : $pubId;
                $content = "google.com, {$cleanPub}, DIRECT, f08c47fec0942fa0";
            }
        }

        if ($content === '') {
            return new TextResponse('', 404);
        }

        return new TextResponse($content . "\n", 200, [
            'Content-Type' => 'text/plain; charset=utf-8',
            'Cache-Control' => 'public, max-age=3600',
        ]);
    }
}
