<?php

namespace Framio\Ads\Listener;

use Flarum\Frontend\Document;
use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Psr\Http\Message\ServerRequestInterface;

class InjectAdSenseHead
{
    public function __construct(
        protected SettingsRepositoryInterface $settings
    ) {
    }

    public function __invoke(Document $document, ServerRequestInterface $request): void
    {
        $enabled = (bool) $this->settings->get('framio-ads.enabled', false);
        $pubId = trim((string) $this->settings->get('framio-ads.publisher_id', ''));

        if ($pubId === '') {
            return;
        }

        // AdSense site doğrulama meta etiketi (onay aşamasında her zaman mevcut olsun)
        $cleanPub = str_starts_with($pubId, 'ca-') ? $pubId : 'ca-' . $pubId;
        $escapedPub = htmlspecialchars($cleanPub, ENT_QUOTES, 'UTF-8');
        $document->head[] = '<meta name="google-adsense-account" content="' . $escapedPub . '">';

        if (!$enabled) {
            return;
        }

        $actor = RequestUtil::getActor($request);

        // Sadece misafirlere göster ayarı aktifse ve kullanıcı giriş yapmışsa script yükleme
        $guestsOnly = (bool) $this->settings->get('framio-ads.guests_only', false);
        if ($guestsOnly && !$actor->isGuest()) {
            return;
        }

        // Reklamsız deneyim iznine sahip kullanıcılara script yükleme
        if (!$actor->isGuest() && $actor->can('framio-ads.hideAds')) {
            return;
        }

        $document->head[] = '<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client='
            . $escapedPub
            . '" crossorigin="anonymous"></script>';
    }
}
