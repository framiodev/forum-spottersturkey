<?php

namespace Framio\SocialShare\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\SocialShare\Services\UserSocialAccountRepository;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class UserSocialAccountsController implements RequestHandlerInterface
{
    protected UserSocialAccountRepository $repo;

    public function __construct(UserSocialAccountRepository $repo)
    {
        $this->repo = $repo;
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $method = strtoupper($request->getMethod());
        $path = $request->getUri()->getPath();

        // Admin tüm üye hesaplarını listeler
        if ($method === 'GET' && str_ends_with($path, '/admin/user-accounts')) {
            $actor->assertAdmin();
            $q = $request->getQueryParams();
            $accounts = $this->repo->listAllForAdmin(
                isset($q['platform']) ? (string) $q['platform'] : null,
                isset($q['q']) ? (string) $q['q'] : null
            );
            return new JsonResponse(['accounts' => $accounts]);
        }

        // Kullanıcının kendi hesaplarını listeleme (kesin user_id izolasyonu)
        if ($method === 'GET' && str_ends_with($path, '/user/accounts')) {
            return new JsonResponse([
                'accounts' => $this->repo->listForUser((int) $actor->id),
            ]);
        }

        // Sıralama güncelleme
        if ($method === 'POST' && str_ends_with($path, '/user/accounts/reorder')) {
            $body = (array) $request->getParsedBody();
            $orderedIds = is_array($body['ordered_ids'] ?? null) ? $body['ordered_ids'] : [];
            $this->repo->reorder((int) $actor->id, $orderedIds);
            return new JsonResponse([
                'ok' => true,
                'accounts' => $this->repo->listForUser((int) $actor->id),
            ]);
        }

        $id = (int) Arr::get($request->getQueryParams(), 'id', 0);

        // Varsayılan (★) toggle
        if ($method === 'PATCH' && str_ends_with($path, '/default')) {
            $updated = $this->repo->toggleDefault((int) $actor->id, $id);
            if (!$updated) {
                return new JsonResponse(['error' => 'Hesap bulunamadı veya yetkiniz yok.'], 404);
            }
            return new JsonResponse(['ok' => true, 'account' => $updated]);
        }

        // Hesap silme (kullanıcı yalnızca kendi hesabını, admin herhangi bir hesabı silebilir)
        if ($method === 'DELETE' && $id > 0) {
            $deleted = $actor->isAdmin()
                ? $this->repo->deleteAsAdmin($id)
                : $this->repo->deleteForUser((int) $actor->id, $id);

            if (!$deleted) {
                return new JsonResponse(['error' => 'Hesap bulunamadı veya yetkiniz yok.'], 404);
            }
            return new JsonResponse(['ok' => true]);
        }

        return new JsonResponse(['error' => 'Desteklenmeyen istek.'], 405);
    }
}
