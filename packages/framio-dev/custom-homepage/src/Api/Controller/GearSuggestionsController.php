<?php

namespace Framio\CustomHomepage\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\User\Exception\PermissionDeniedException;
use Flarum\User\User;
use Framio\CustomHomepage\Support\Gear;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** GET /api/framio/gear/{id} → üyenin fotoğraflarından ekipman önerileri (yalnız profilini düzenleyebilene) */
class GearSuggestionsController implements RequestHandlerInterface
{
    public function __construct(protected Gear $gear)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $user = User::findOrFail((int) Arr::get($request->getQueryParams(), 'id'));
        if (!Gear::canEdit(RequestUtil::getActor($request), $user)) throw new PermissionDeniedException();

        return new JsonResponse(['data' => $this->gear->suggest($user)]);
    }
}
