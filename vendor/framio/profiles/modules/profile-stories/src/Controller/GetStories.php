<?php

namespace Framio\Profiles\ProfileStories\Controller;

use Flarum\Api\Controller\AbstractListController;
use Flarum\Http\UrlGenerator;
use Flarum\User\User;
use Framio\Profiles\ProfileStories\Model\Story;
use Framio\Profiles\ProfileStories\Serializer\StorySerializer;
use Psr\Http\Message\ServerRequestInterface;
use Tobscure\JsonApi\Document;

/** Bir üyenin hikâyeleri, en yeniler önce */
class GetStories extends AbstractListController
{
    public $serializer = StorySerializer::class;

    public $limit = 9;
    public $maxLimit = 20;

    public function __construct(protected UrlGenerator $url)
    {
    }

    protected function data(ServerRequestInterface $request, Document $document)
    {
        $user = User::findOrFail((int) ($request->getQueryParams()['userId'] ?? 0));
        $limit = $this->extractLimit($request);
        $offset = $this->extractOffset($request);

        $query = Story::query()->where('user_id', $user->id);
        $total = (clone $query)->count();

        $document->addPaginationLinks($this->url->to('api')->route('stories.list'), $request->getQueryParams(), $offset, $limit, $total);
        $document->setMeta(['total' => $total, 'totalPages' => (int) ceil($total / $limit)]);

        return $query->orderByDesc('created_at')->orderByDesc('id')->skip($offset)->take($limit)->get();
    }
}
