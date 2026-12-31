<?php

namespace Framio\Profiles\ProfileStories\Controller;

use Flarum\Api\Controller\AbstractListController;
use Flarum\Http\RequestUtil;
use Flarum\Http\UrlGenerator;
use Framio\Profiles\ProfileStories\Model\Story;
use Framio\Profiles\ProfileStories\Serializer\StorySerializer;
use Psr\Http\Message\ServerRequestInterface;
use Tobscure\JsonApi\Document;

/** Bütün üyelerin hikâyeleri, en yeniler önce ("Genel hikayeleri görüntüle" izniyle) */
class GlobalStories extends AbstractListController
{
    public $serializer = StorySerializer::class;

    public $limit = 20;
    public $maxLimit = 20;

    public function __construct(protected UrlGenerator $url)
    {
    }

    protected function data(ServerRequestInterface $request, Document $document)
    {
        RequestUtil::getActor($request)->assertCan('viewStory');

        $limit = $this->extractLimit($request);
        $offset = $this->extractOffset($request);
        $total = Story::query()->count();

        $document->addPaginationLinks($this->url->to('api')->route('globalstories.index'), $request->getQueryParams(), $offset, $limit, $total);
        $document->setMeta(['total' => $total, 'totalPages' => (int) ceil($total / $limit)]);

        return Story::query()->orderByDesc('created_at')->orderByDesc('id')->skip($offset)->take($limit)->get();
    }
}
