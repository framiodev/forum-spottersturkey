<?php

use Flarum\Database\Migration;
use Flarum\Group\Group;

return Migration::addPermissions([
    'framio-blog.comment' => Group::MEMBER_ID,
    'framio-blog.write' => Group::MODERATOR_ID,
    'framio-blog.publish' => Group::MODERATOR_ID,
    'framio-blog.approve' => Group::MODERATOR_ID,
    'framio-blog.moderateComments' => Group::MODERATOR_ID,
]);
