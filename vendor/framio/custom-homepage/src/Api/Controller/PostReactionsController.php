<?php

namespace Framio\CustomHomepage\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Post\PostRepository;
use Framio\CustomHomepage\Support\PostReactions;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** GET /api/framio/post-reactions/{id} → mesajı beğenen ve ifade bırakan üyeler */
class PostReactionsController implements RequestHandlerInterface
{
    public function __construct(protected PostRepository $posts, protected PostReactions $reactions)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $post = $this->posts->findOrFail((int) Arr::get($request->getQueryParams(), 'id'), $actor);

        return new JsonResponse($this->reactions->people($post, $actor));
    }
}
