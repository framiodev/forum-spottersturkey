<?php

/*
 * This file is part of fof/badges
 *
 * Copyright (c) 2026 FriendsOfFlarum.
 *
 * For detailed copyright and license information, please view the
 * LICENSE file that was distributed with this source code.
 */

namespace FoF\Badges\Api\Controller;

use Flarum\Http\RequestUtil;
use FoF\Badges\Badge;
use FoF\Badges\DefaultBadges;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class InstallDefaultBadgesController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertAdmin();

        // Only allow if no badges exist yet
        if (Badge::count() > 0) {
            return new JsonResponse(['data' => []]);
        }

        DefaultBadges::install();

        $badges = Badge::query()
            ->with('category')
            ->orderBy('order')
            ->get()
            ->map(fn (Badge $badge) => [
                'id' => $badge->id,
                'name' => $badge->name,
                'slug' => $badge->slug,
                'category_id' => $badge->category_id,
            ])
            ->toArray();

        return new JsonResponse(['data' => $badges]);
    }
}
