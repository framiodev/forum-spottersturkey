<?php

namespace Framio\Blog\Content;

use Flarum\Frontend\Document;
use Psr\Http\Message\ServerRequestInterface;

class BlogComposeContent
{
    public function __invoke(Document $document, ServerRequestInterface $request): void
    {
        $document->title = 'Makale Editörü';
        $document->meta['robots'] = 'noindex, nofollow';
    }
}
