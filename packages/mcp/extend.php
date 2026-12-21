<?php

namespace Framio\Mcp;

use Flarum\Extend;

return [
    (new Extend\Frontend('admin'))
        ->js(__DIR__ . '/js/dist/admin.js'),

    (new Extend\Routes('api'))
        ->post('/mcp', 'framio.mcp.post', Api\Controller\McpController::class)
        ->get('/mcp', 'framio.mcp.get', Api\Controller\McpController::class),

    (new Extend\Csrf())
        ->exemptRoute('framio.mcp.post'),
];
