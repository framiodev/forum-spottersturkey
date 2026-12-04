<?php

namespace Framio\Blog\Api;

use Flarum\Api\Context;
use Flarum\Api\Schema;

class CmsForumFields
{
    public function __invoke(): array
    {
        return [
            Schema\Boolean::make('canWriteBlog')
                ->get(fn ($forum, Context $ctx) => $ctx->getActor()->isAdmin() || $ctx->getActor()->hasPermission('framio-blog.write') || $ctx->getActor()->hasPermission('framio-blog.approve')),
            Schema\Boolean::make('canPublishBlog')
                ->get(fn ($forum, Context $ctx) => $ctx->getActor()->isAdmin() || $ctx->getActor()->hasPermission('framio-blog.publish') || $ctx->getActor()->hasPermission('framio-blog.approve')),
            Schema\Boolean::make('canApproveBlog')
                ->get(fn ($forum, Context $ctx) => $ctx->getActor()->isAdmin() || $ctx->getActor()->hasPermission('framio-blog.approve')),
            Schema\Boolean::make('canManageBlogCategories')
                ->get(fn ($forum, Context $ctx) => $ctx->getActor()->isAdmin() || $ctx->getActor()->hasPermission('framio-blog.manageCategories')),
            Schema\Boolean::make('canCommentBlog')
                ->get(fn ($forum, Context $ctx) => $ctx->getActor()->isAdmin() || $ctx->getActor()->hasPermission('framio-blog.comment')),
            Schema\Boolean::make('canModerateBlogComments')
                ->get(fn ($forum, Context $ctx) => $ctx->getActor()->isAdmin() || $ctx->getActor()->hasPermission('framio-blog.moderateComments')),
        ];
    }
}
