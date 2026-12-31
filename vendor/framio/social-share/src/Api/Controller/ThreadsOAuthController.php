<?php

namespace Framio\SocialShare\Api\Controller;

use Carbon\Carbon;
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

class ThreadsOAuthController implements RequestHandlerInterface
{
    private const SCOPES = 'threads_basic,threads_content_publish';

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
        if (str_ends_with($path, '/threads-url')) {
            return $this->handleInitUrl($request);
        }

        return $this->handleCallback($request);
    }

    private function handleInitUrl(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $appId = trim((string) $this->settings->get('framio-social-share.threads_app_id', ''));
        if ($appId === '') {
            return new JsonResponse(['error' => 'Threads App ID admin panelinden yapılandırılmamış.'], 400);
        }

        $redirectUri = rtrim((string) ($this->config['url'] ?? ''), '/') . '/api/framio-social/oauth/threads-callback';
        $state = $this->stateService->create((int) $actor->id, 'threads');

        // Doğrudan www.threads.com kullanılmalıdır (threads.net yönlendirmede client_id düşürebilir)
        $url = 'https://www.threads.com/oauth/authorize?' . http_build_query([
            'client_id' => $appId,
            'redirect_uri' => $redirectUri,
            'scope' => self::SCOPES,
            'response_type' => 'code',
            'state' => $state,
        ]);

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
        $verified = $this->stateService->verify($state, 'threads');

        if (!$verified || $code === '') {
            return $this->popupResponse($origin, false, 'Geçersiz veya süresi dolmuş Threads OAuth oturumu.');
        }

        $userId = (int) $verified['uid'];
        $actor = RequestUtil::getActor($request);
        if (!$actor->isGuest() && (int) $actor->id !== $userId) {
            return $this->popupResponse($origin, false, 'Oturum sahibi eşleşmedi.');
        }

        $appId = trim((string) $this->settings->get('framio-social-share.threads_app_id', ''));
        $appSecret = trim((string) $this->settings->get('framio-social-share.threads_app_secret', ''));
        $redirectUri = $origin . '/api/framio-social/oauth/threads-callback';

        if ($appId === '' || $appSecret === '') {
            return $this->popupResponse($origin, false, 'Threads App ayarları eksik.');
        }

        try {
            $client = new Client(['timeout' => 20]);

            // 1. Short-lived Threads token
            $shortRes = $client->post('https://graph.threads.net/oauth/access_token', [
                'form_params' => [
                    'client_id' => $appId,
                    'client_secret' => $appSecret,
                    'grant_type' => 'authorization_code',
                    'redirect_uri' => $redirectUri,
                    'code' => $code,
                ],
            ]);
            $shortJson = json_decode((string) $shortRes->getBody(), true);
            $shortToken = $shortJson['access_token'] ?? null;
            if (!$shortToken) {
                throw new \RuntimeException('Kısa ömürlü Threads jetonu alınamadı.');
            }

            // 2. Long-lived Threads token (60 gün)
            $longRes = $client->get('https://graph.threads.net/access_token', [
                'query' => [
                    'grant_type' => 'th_exchange_token',
                    'client_secret' => $appSecret,
                    'access_token' => $shortToken,
                ],
            ]);
            $longJson = json_decode((string) $longRes->getBody(), true);
            $longToken = $longJson['access_token'] ?? $shortToken;
            $expiresIn = (int) ($longJson['expires_in'] ?? 5184000); // ~60 gün
            $expiresAt = Carbon::now('Europe/Istanbul')->addSeconds($expiresIn)->toDateTimeString();

            // 3. Profil bilgisi
            $meRes = $client->get('https://graph.threads.net/v1.0/me', [
                'query' => [
                    'fields' => 'id,username,name,threads_profile_picture_url',
                    'access_token' => $longToken,
                ],
            ]);
            $me = json_decode((string) $meRes->getBody(), true);
            $threadsId = (string) ($me['id'] ?? ($shortJson['user_id'] ?? ''));
            if ($threadsId === '') {
                throw new \RuntimeException('Threads kullanıcı kimliği alınamadı.');
            }

            $username = !empty($me['username']) ? '@' . ltrim((string) $me['username'], '@') : ($me['name'] ?? $threadsId);

            $this->repo->upsertAccount([
                'user_id' => $userId,
                'platform' => 'threads',
                'account_id' => $threadsId,
                'page_id' => null,
                'ig_user_id' => null,
                'account_name' => $username,
                'profile_picture_url' => $me['threads_profile_picture_url'] ?? null,
                'access_token' => $longToken,
                'token_expires_at' => $expiresAt,
            ]);

            return $this->popupResponse($origin, true, $username . ' Threads hesabı bağlandı.');
        } catch (\Throwable $e) {
            $this->logger->error('[Framio Threads OAuth Error] ' . $e->getMessage());
            return $this->popupResponse($origin, false, $e->getMessage());
        }
    }

    private function popupResponse(string $origin, bool $ok, string $message): HtmlResponse
    {
        $payload = json_encode([
            'type' => 'FRAMIO_SOCIAL_OAUTH_DONE',
            'platform' => 'threads',
            'ok' => $ok,
            'message' => $message,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        $targetOrigin = json_encode($origin ?: '*');
        $safeMsg = htmlspecialchars($message, ENT_QUOTES, 'UTF-8');

        $html = <<<HTML
<!doctype html>
<html lang="tr">
<head><meta charset="utf-8"><title>Threads Bağlantısı</title></head>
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
