<?php

namespace Framio\CustomHomepage\Api\Controller;

use Flarum\Http\RequestUtil;
use Flarum\Http\SlugManager;
use Framio\CustomHomepage\Support\ArchiveSearch;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** GET /framio/search?q= → arama penceresinin sonuçları (boş q: yeni eklenen araçlar) */
class ArchiveSearchController implements RequestHandlerInterface
{
    public function __construct(protected ArchiveSearch $search, protected SlugManager $slugs)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertCan('viewForum');
        $q = Arr::get($request->getQueryParams(), 'q', '');

        return new JsonResponse($this->search->search(is_string($q) ? mb_substr($q, 0, 100) : '', $actor, $this->slugs));
    }
}
