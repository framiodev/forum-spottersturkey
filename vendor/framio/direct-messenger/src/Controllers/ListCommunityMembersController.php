<?php

namespace Framio\DirectMessenger\Controllers;

use Carbon\Carbon;
use Flarum\Http\RequestUtil;
use Flarum\User\User;
use Framio\DirectMessenger\ResponseFormatter;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** Topluluk ekranının üye listesi: son görülenler; "çevrimiçi olduğumu gizle" diyenler çevrimiçi sayılmaz */
class ListCommunityMembersController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();

        $since = Carbon::now()->subMinutes(5);
        $users = User::query()
            ->with('groups')
            ->where('is_email_confirmed', true)
            ->whereNotNull('last_seen_at')
            ->orderByDesc('last_seen_at')
            ->limit(60)
            ->get();

        $online = [];
        $offline = [];
        foreach ($users as $user) {
            $isOnline = $user->last_seen_at > $since && ($user->id === $actor->id || $user->getPreference('discloseOnline'));
            $row = [
                'id' => (string) $user->id,
                'username' => $user->username,
                'displayName' => $user->display_name,
                'avatarUrl' => $user->avatar_url,
                'role' => ResponseFormatter::role($user),
            ];
            if ($isOnline) {
                $online[] = $row;
            } elseif (count($offline) < 20) {
                $offline[] = $row;
            }
        }

        // Gizlenenlerin sırası son görülmeyi ele vermesin
        usort($offline, fn ($a, $b) => strcasecmp($a['displayName'], $b['displayName']));

        return new JsonResponse(['online' => $online, 'offline' => $offline]);
    }
}
