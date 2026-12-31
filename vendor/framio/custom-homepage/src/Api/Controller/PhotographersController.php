<?php

namespace Framio\CustomHomepage\Api\Controller;

use Framio\CustomHomepage\Support\Explore;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** GET /api/framio/photographers → sağ sütundaki "Ayın fotoğrafçıları" */
class PhotographersController implements RequestHandlerInterface
{
    public function __construct(protected Explore $explore)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        return new JsonResponse($this->explore->topPhotographers());
    }
}
