<?php

namespace Framio\SocialShare\Api\Controller;

use Flarum\Foundation\Config;
use Flarum\Http\RequestUtil;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\SocialShare\Services\OAuthStateService;
use Framio\SocialShare\Services\UserSocialAccountRepository;
use Framio\SocialShare\Services\SafeClient as Client;
use Laminas\Diactoros\Response\HtmlResponse;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Psr\Log\LoggerInterface;

class MetaOAuthController implements RequestHandlerInterface
{
    private const GRAPH_VERSION = 'v21.0';
    private const SCOPES = 'pages_show_list,pages_read_engagement,pages_manage_posts,instagram_basic,instagram_content_publish,business_management';

    protected SettingsRepositoryInterface $settings;
    protected Config $config;
    protected OAuthStateService $stateService;
    protected UserSocialAccountRepository $repo;
    protected LoggerInterface $logger;

    public function __construct(
        SettingsRepositoryInterface $settings,
        Config $config,
        OAuthStateService $stateService,
        UserSocialAccountRepository $repo,
        LoggerInterface $logger
    ) {
        $this->settings = $settings;
        $this->config = $config;
        $this->stateService = $stateService;
        $this->repo = $repo;
        $this->logger = $logger;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $path = $request->getUri()->getPath();
        if (str_ends_with($path, '/meta-url')) {
            return $this->handleInitUrl($request);
        }

        return $this->handleCallback($request);
    }

    private function handleInitUrl(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $query = $request->getQueryParams();
        $isBrand = (($query['mode'] ?? '') === 'brand');
        if ($isBrand) {
            $actor->assertAdmin();
        }

        $appId = trim((string) $this->settings->get('framio-social-share.meta_app_id', ''));
        $configId = trim((string) $this->settings->get('framio-social-share.meta_config_id', ''));

        if ($appId === '') {
            return new JsonResponse(['error' => 'Meta App ID admin panelinden yapılandırılmamış.'], 400);
        }

        $redirectUri = rtrim((string) ($this->config['url'] ?? ''), '/') . '/api/framio-social/oauth/meta-callback';
        $state = $this->stateService->create((int) $actor->id, $isBrand ? 'meta_brand' : 'meta');

        $params = [
            'client_id' => $appId,
            'redirect_uri' => $redirectUri,
            'scope' => self::SCOPES,
            'state' => $state,
            'response_type' => 'code',
            'override_default_response_type' => 'true',
            'auth_type' => 'rerequest',
            'display' => 'popup',
        ];
        if ($configId !== '') {
            $params['config_id'] = $configId;
        }

        $url = 'https://www.facebook.com/' . self::GRAPH_VERSION . '/dialog/oauth?' . http_build_query($params);

        return new JsonResponse(['url' => $url]);
    }

    private function handleCallback(ServerRequestInterface $request): ResponseInterface
    {
        $query = $request->getQueryParams();
        $origin = rtrim((string) ($this->config['url'] ?? ''), '/');

        if (!empty($query['error'])) {
            $msg = (string) ($query['error_description'] ?? $query['error']);
            return $this->popupResponse($origin, false, $msg);
        }

        $code = (string) ($query['code'] ?? '');
        $state = (string) ($query['state'] ?? '');
        $isBrand = false;
        $verified = $this->stateService->verify($state, 'meta');
        if (!$verified) {
            $verified = $this->stateService->verify($state, 'meta_brand');
            if ($verified) {
                $isBrand = true;
            }
        }

        if (!$verified || $code === '') {
            return $this->popupResponse($origin, false, 'Geçersiz veya süresi dolmuş OAuth oturumu.');
        }

        $userId = (int) $verified['uid'];
        $actor = RequestUtil::getActor($request);
        if (!$actor->isGuest() && (int) $actor->id !== $userId) {
            return $this->popupResponse($origin, false, 'Oturum sahibi eşleşmedi.');
        }

        $appId = trim((string) $this->settings->get('framio-social-share.meta_app_id', ''));
        $appSecret = trim((string) $this->settings->get('framio-social-share.meta_app_secret', ''));
        $redirectUri = $origin . '/api/framio-social/oauth/meta-callback';

        if ($appId === '' || $appSecret === '') {
            return $this->popupResponse($origin, false, 'Meta App ayarları eksik.');
        }

        try {
            $client = new Client(['timeout' => 20]);

            // 1. Short-lived user token
            $tokenRes = $client->get('https://graph.facebook.com/' . self::GRAPH_VERSION . '/oauth/access_token', [
                'query' => [
                    'client_id' => $appId,
                    'client_secret' => $appSecret,
                    'redirect_uri' => $redirectUri,
                    'code' => $code,
                ],
            ]);
            $tokenJson = json_decode((string) $tokenRes->getBody(), true);
            $shortToken = $tokenJson['access_token'] ?? null;
            if (!$shortToken) {
                throw new \RuntimeException('Kısa ömürlü Meta erişim jetonu alınamadı.');
            }

            // 2. Long-lived user token (60 gün) -> bununla alınan Page Token'lar süresizdir
            $longRes = $client->get('https://graph.facebook.com/' . self::GRAPH_VERSION . '/oauth/access_token', [
                'query' => [
                    'grant_type' => 'fb_exchange_token',
                    'client_id' => $appId,
                    'client_secret' => $appSecret,
                    'fb_exchange_token' => $shortToken,
                ],
            ]);
            $longJson = json_decode((string) $longRes->getBody(), true);
            $longUserToken = $longJson['access_token'] ?? $shortToken;

            // 3. Kullanıcının Facebook Sayfaları + bağlı Instagram Business hesapları
            $accountsRes = $client->get('https://graph.facebook.com/' . self::GRAPH_VERSION . '/me/accounts', [
                'query' => [
                    'fields' => 'id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url}',
                    'limit' => 100,
                    'access_token' => $longUserToken,
                ],
            ]);
            $accountsJson = json_decode((string) $accountsRes->getBody(), true);
            $pages = $accountsJson['data'] ?? [];

            // Marka hesapları için süresiz token yenileme modu
            if ($isBrand) {
                $brandAccounts = json_decode((string) $this->settings->get('framio-social-share.accounts_json', '[]'), true);
                if (!is_array($brandAccounts)) {
                    $brandAccounts = [];
                }
                $pageTokenMap = [];
                $igTokenMap = [];
                foreach ($pages as $p) {
                    $pid = (string) ($p['id'] ?? '');
                    $ptok = (string) ($p['access_token'] ?? '');
                    if ($pid !== '' && $ptok !== '') {
                        $pageTokenMap[$pid] = $ptok;
                        $ig = $p['instagram_business_account'] ?? null;
                        if (is_array($ig) && !empty($ig['id'])) {
                            $igTokenMap[(string) $ig['id']] = $ptok;
                        }
                    }
                }
                $updated = 0;
                $added = 0;
                $matchedPageIds = [];

                foreach ($brandAccounts as &$ba) {
                    if (!is_array($ba)) continue;
                    $pid = (string) ($ba['page_id'] ?? '');
                    $igid = (string) ($ba['ig_id'] ?? '');
                    if ($pid !== '' && isset($pageTokenMap[$pid])) {
                        $ba['token'] = $pageTokenMap[$pid];
                        $matchedPageIds[$pid] = true;
                        $updated++;
                    } elseif ($igid !== '' && isset($igTokenMap[$igid])) {
                        $ba['token'] = $igTokenMap[$igid];
                        $updated++;
                    }
                }
                unset($ba);

                // Yeni seçilen ama listede olmayan marka sayfalarını otomatik ekle
                foreach ($pages as $p) {
                    $pid = (string) ($p['id'] ?? '');
                    $ptok = (string) ($p['access_token'] ?? '');
                    if ($pid === '' || $ptok === '' || isset($matchedPageIds[$pid])) {
                        continue;
                    }
                    $ig = $p['instagram_business_account'] ?? null;
                    $igId = (is_array($ig) && !empty($ig['id'])) ? (string) $ig['id'] : '';
                    $brandAccounts[] = [
                        'name' => (string) ($p['name'] ?? ('Sayfa #' . $pid)),
                        'page_id' => $pid,
                        'ig_id' => $igId,
                        'threads_id' => '',
                        'token' => $ptok,
                        'threads_token' => '',
                    ];
                    $added++;
                }

                if ($updated > 0 || $added > 0) {
                    $this->settings->set('framio-social-share.accounts_json', json_encode($brandAccounts, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
                }
                $summaryParts = [];
                if ($updated > 0) $summaryParts[] = "{$updated} marka token'ı SÜRESİZ yenilendi";
                if ($added > 0) $summaryParts[] = "{$added} yeni marka eklendi";
                return $this->popupResponse(
                    $origin,
                    ($updated + $added) > 0,
                    !empty($summaryParts) ? (implode(', ', $summaryParts) . '!') : 'Bağlanabilir marka sayfası bulunamadı. Açılan ekranda "Ayarları düzenle" ile sayfaları seçin.'
                );
            }

            $savedCount = 0;
            foreach ($pages as $page) {
                $pageId = (string) ($page['id'] ?? '');
                $pageToken = (string) ($page['access_token'] ?? '');
                if ($pageId === '' || $pageToken === '') {
                    continue;
                }

                $ig = $page['instagram_business_account'] ?? null;
                $igId = is_array($ig) && !empty($ig['id']) ? (string) $ig['id'] : null;
                $pagePic = $page['picture']['data']['url'] ?? null;

                // Facebook Sayfası kaydı (süresiz Page Token -> token_expires_at = null)
                $this->repo->upsertAccount([
                    'user_id' => $userId,
                    'platform' => 'facebook',
                    'account_id' => $pageId,
                    'page_id' => $pageId,
                    'ig_user_id' => $igId,
                    'account_name' => (string) ($page['name'] ?? ('Sayfa #' . $pageId)),
                    'profile_picture_url' => $pagePic,
                    'access_token' => $pageToken,
                    'token_expires_at' => null,
                ]);
                $savedCount++;

                // Bağlı Instagram İşletme/İçerik Üretici hesabı varsa aynı page_id ile kaydet
                if ($igId !== null) {
                    $igUsername = !empty($ig['username']) ? '@' . ltrim((string) $ig['username'], '@') : ($page['name'] ?? $igId);
                    $this->repo->upsertAccount([
                        'user_id' => $userId,
                        'platform' => 'instagram',
                        'account_id' => $igId,
                        'page_id' => $pageId,
                        'ig_user_id' => $igId,
                        'account_name' => $igUsername,
                        'profile_picture_url' => $ig['profile_picture_url'] ?? $pagePic,
                        'access_token' => $pageToken,
                        'token_expires_at' => null,
                    ]);
                    $savedCount++;
                }
            }

            return $this->popupResponse($origin, true, $savedCount > 0 ? ($savedCount . ' hesap bağlandı.') : 'Bağlanabilir Facebook Sayfası bulunamadı.');
        } catch (\Throwable $e) {
            $this->logger->error('[Framio Meta OAuth Error] ' . $e->getMessage());
            return $this->popupResponse($origin, false, $e->getMessage());
        }
    }

    private function popupResponse(string $origin, bool $ok, string $message): HtmlResponse
    {
        $payload = json_encode([
            'type' => 'FRAMIO_SOCIAL_OAUTH_DONE',
            'platform' => 'meta',
            'ok' => $ok,
            'message' => $message,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        $targetOrigin = json_encode($origin ?: '*');
        $safeMsg = htmlspecialchars($message, ENT_QUOTES, 'UTF-8');

        $html = <<<HTML
<!doctype html>
<html lang="tr">
<head><meta charset="utf-8"><title>Meta Bağlantısı</title></head>
<body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#1e293b;">
  <div style="text-align:center;padding:24px;">
    <p style="font-size:15px;font-weight:600;">{$safeMsg}</p>
    <p style="font-size:12px;color:#64748b;">Bu pencere otomatik olarak kapanacaktır...</p>
  </div>
  <script>
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage({$payload}, {$targetOrigin});
      }
    } catch (e) {}
    setTimeout(function () { window.close(); }, 350);
  </script>
</body>
</html>
HTML;

        return new HtmlResponse($html, 200);
    }
}
