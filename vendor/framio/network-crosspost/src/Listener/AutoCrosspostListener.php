<?php

namespace Framio\NetworkCrosspost\Listener;

use Flarum\Post\CommentPost;
use Flarum\Post\Event\Posted;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\NetworkCrosspost\Api\Controller\ListNodesController;
use Framio\NetworkCrosspost\Api\Controller\OutboundCrosspostController;
use Illuminate\Support\Arr;
use Laminas\Diactoros\ServerRequest;

/**
 * Kullanıcının "Otonom Ortak Paylaşım" tercihi açıksa, yeni bir mesaj/konu
 * paylaşıldığında aynı kullanıcı adına sahip hedef forumlara otomatik olarak
 * seçilen gecikme süresiyle (1 haftaya kadar) zamanlanmış taslak — tartışma
 * eşleşmemişse normal taslak — olarak aktarır.
 */
class AutoCrosspostListener
{
    public function __construct(
        protected SettingsRepositoryInterface $settings,
        protected OutboundCrosspostController $outboundController
    ) {
    }

    public function handle(Posted $event): void
    {
        $post = $event->post;
        $actor = $event->actor;

        if (!$post instanceof CommentPost || !$actor || $actor->isGuest()) {
            return;
        }

        // Başka bir siteden zaten çapraz aktarımla gelen mesajları tekrar aktarma (döngüyü önle)
        if (!empty($post->crosspost_source_platform)) {
            return;
        }

        // Kullanıcı otonom modu açmamışsa çık
        if (!(bool) $actor->getPreference('crosspostAutoEnabled')) {
            return;
        }

        // Yetki kontrolü
        if (!$actor->isAdmin() && !$actor->hasPermission('discussion.crosspost')) {
            return;
        }

        $rawSelected = $actor->getPreference('crosspostAutoNodes');
        $selectedNodes = is_array($rawSelected)
            ? $rawSelected
            : (is_string($rawSelected) ? json_decode($rawSelected, true) : []);

        if (!is_array($selectedNodes) || empty($selectedNodes)) {
            return;
        }

        $delayHours = max(0, min(168, (int) $actor->getPreference('crosspostAutoDelayHours', 24)));
        $draftIfUnmatched = (bool) $actor->getPreference('crosspostAutoDraftIfUnmatched', true);
        $watermarkMode = (string) ($actor->getPreference('crosspostAutoWatermarkMode') ?: $this->settings->get('framio-network-crosspost.wm_default_mode', 'keep_source'));

        // Mevcut tartışmanın diğer sitelerdeki karşılıklarını discussion_map üzerinden bul
        $targetDiscussionUrls = [];
        $discussionId = (int) $post->discussion_id;
        if ($discussionId > 0) {
            $map = json_decode((string) $this->settings->get('framio-network-crosspost.discussion_map', '[]'), true);
            foreach (is_array($map) ? $map : [] as $row) {
                if (
                    ListNodesController::discussionId((string) Arr::get($row, 'source', '')) === $discussionId
                    && Arr::get($row, 'node')
                    && trim((string) Arr::get($row, 'target_url', '')) !== ''
                ) {
                    $targetDiscussionUrls[(string) $row['node']] = trim((string) $row['target_url']);
                }
            }
        }

        $payload = [
            'post_id' => $post->id,
            'target_nodes' => array_values(array_map('strval', $selectedNodes)),
            'target_discussion_urls' => $targetDiscussionUrls,
            'watermark_mode' => $watermarkMode,
            'delay_hours' => $delayHours,
            'draft_if_unmatched' => $draftIfUnmatched,
            'require_exact_user' => true,
            'auto_match_discussion' => true,
        ];

        try {
            $syntheticRequest = (new ServerRequest())
                ->withAttribute('actor', $actor)
                ->withParsedBody($payload);

            $response = $this->outboundController->handle($syntheticRequest);
            $logLine = sprintf(
                "[%s] post=%d user=%s nodes=%s status=%d body=%s\n",
                date('Y-m-d H:i:s'),
                $post->id,
                $actor->username,
                implode(',', $selectedNodes),
                $response->getStatusCode(),
                substr((string) $response->getBody(), 0, 500)
            );
            @file_put_contents(storage_path('logs/crosspost-auto.log'), $logLine, FILE_APPEND);
        } catch (\Throwable $e) {
            // Otonom aktarım hatası kullanıcının asıl paylaşımını asla etkilemesin
            @file_put_contents(
                storage_path('logs/crosspost-auto.log'),
                sprintf("[%s] post=%d ERROR: %s\n", date('Y-m-d H:i:s'), $post->id, $e->getMessage()),
                FILE_APPEND
            );
        }
    }
}
