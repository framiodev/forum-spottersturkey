<?php

namespace Framio\Engagement\Stories;

spl_autoload_register(function (string $class) {
    $prefix = 'Framio\\Engagement\\Stories\\';
    if (!str_starts_with($class, $prefix)) return;
    $file = __DIR__ . '/src/' . str_replace('\\', '/', substr($class, strlen($prefix))) . '.php';
    if (is_file($file)) require_once $file;
});

use Flarum\Extend;
use Framio\Engagement\Stories\Api\Controller\CreateStoryController;
use Framio\Engagement\Stories\Api\Controller\DeleteStoryController;
use Framio\Engagement\Stories\Api\Controller\ListStoriesController;
use Framio\Engagement\Stories\Api\Controller\MyPostsController;
use Framio\Engagement\Stories\Api\Controller\ProxyImageController;
use Framio\Engagement\Stories\Api\Controller\ViewStoryController;
use Framio\Engagement\Stories\Command\PruneExpiredStoriesCommand;
use Illuminate\Console\Scheduling\Event;

return [
    (new Extend\Frontend('forum'))
        ->css(__DIR__ . '/resources/less/forum.less'),

    new Extend\Locales(__DIR__ . '/resources/locale'),

    (new Extend\Routes('api'))
        ->get('/framio/stories', 'framio.stories.index', ListStoriesController::class)
        ->post('/framio/stories', 'framio.stories.create', CreateStoryController::class)
        ->delete('/framio/stories/{id}', 'framio.stories.delete', DeleteStoryController::class)
        ->post('/framio/stories/{id}/view', 'framio.stories.view', ViewStoryController::class)
        ->get('/framio/stories/my-posts', 'framio.stories.my-posts', MyPostsController::class)
        ->get('/framio/stories/proxy-image', 'framio.stories.proxy-image', ProxyImageController::class),

    (new Extend\Console())
        ->command(PruneExpiredStoriesCommand::class)
        ->schedule(PruneExpiredStoriesCommand::class, function (Event $event) {
            $event->hourly();
        }),
];
