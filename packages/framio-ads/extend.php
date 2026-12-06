<?php

namespace Framio\Ads;

use Flarum\Api\Context;
use Flarum\Api\Resource\ForumResource;
use Flarum\Api\Schema;
use Flarum\Extend;
use Framio\Ads\Command\SeedLegalPagesCommand;
use Framio\Ads\Controller\AdsTxtController;
use Framio\Ads\Listener\InjectAdSenseHead;

$extenders = [
    (new Extend\Console())
        ->command(SeedLegalPagesCommand::class),
    (new Extend\Frontend('forum'))
        ->js(__DIR__ . '/js/dist/forum.js')
        ->css(__DIR__ . '/less/forum.less')
        ->content(InjectAdSenseHead::class),

    (new Extend\Frontend('admin'))
        ->js(__DIR__ . '/js/dist/admin.js')
        ->css(__DIR__ . '/less/admin.less'),

    (new Extend\Routes('forum'))
        ->get('/ads.txt', 'framio.ads.ads_txt', AdsTxtController::class),

    (new Extend\ApiResource(ForumResource::class))
        ->fields(fn () => [
            Schema\Boolean::make('framioAdsCanHide')
                ->get(fn (object $model, Context $context) => $context->getActor()->can('framio-ads.hideAds')),
        ]),

    (new Extend\Settings())
        ->serializeToForum('framio-ads.enabled', 'framio-ads.enabled', 'boolval', false)
        ->serializeToForum('framio-ads.publisher_id', 'framio-ads.publisher_id', 'strval', '')
        ->serializeToForum('framio-ads.guests_only', 'framio-ads.guests_only', 'boolval', false)
        ->serializeToForum('framio-ads.excluded_tags', 'framio-ads.excluded_tags', 'strval', '')
        ->serializeToForum('framio-ads.discussion_list_interval', 'framio-ads.discussion_list_interval', 'intval', 6)
        ->serializeToForum('framio-ads.post_stream_interval', 'framio-ads.post_stream_interval', 'intval', 4)
        ->serializeToForum('framio-ads.show_label', 'framio-ads.show_label', 'boolval', true)
        ->serializeToForum('framio-ads.slots_json', 'framio-ads.slots_json', 'strval', '{}')
        ->serializeToForum('framio-ads.footer_enabled', 'framio-ads.footer_enabled', 'boolval', true)
        ->serializeToForum('framio-ads.footer_links_json', 'framio-ads.footer_links_json', 'strval', '[]')
        ->serializeToForum('framio-ads.footer_copyright', 'framio-ads.footer_copyright', 'strval', ''),
];

if (is_dir(__DIR__ . '/locale')) {
    $extenders[] = new Extend\Locales(__DIR__ . '/locale');
}

return $extenders;
