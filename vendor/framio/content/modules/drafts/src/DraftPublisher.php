<?php

/*
 * This file is part of fof/drafts.
 *
 * Copyright (c) FriendsOfFlarum.
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

namespace Framio\Content\Drafts;

use Carbon\Carbon;
use Flarum\Api\JsonApi;
use Flarum\Api\Resource\DiscussionResource;
use Flarum\Api\Resource\PostResource;
use Flarum\Foundation\ValidationException;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\Content\Drafts\Draft;
use Symfony\Contracts\Translation\TranslatorInterface;

class DraftPublisher
{
    public function __construct(protected JsonApi $api, protected SettingsRepositoryInterface $settings, protected TranslatorInterface $translator)
    {
    }

    /**
     * Publish all due scheduled drafts, or optionally for a specific user.
     *
     * @param int|null $userId
     * @return int
     */
    public function publishDueDrafts(?int $userId = null): int
    {
        if (!$this->settings->get('fof-drafts.enable_scheduled_drafts')) {
            return 0;
        }

        // Hata almış taslak, sahibi düzeltip yeniden kaydedene kadar denenmez (kaydedince hata silinir)
        $query = Draft::where('scheduled_for', '<=', Carbon::now())
            ->where(fn ($q) => $q->whereNull('scheduled_validation_error')->orWhere('scheduled_validation_error', ''))
            ->with('user');
        if ($userId !== null) {
            $query->where('user_id', $userId);
        }

        $publishedCount = 0;

        $cache = resolve(\Illuminate\Contracts\Cache\Repository::class);
        foreach ($query->get() as $draft) {
            // Sunucu cron'u ile web cron aynı anda çalışırsa taslak iki kez yayınlanmasın
            $lock = $cache->lock('fof-drafts.publish.'.$draft->id, 600);
            if (!$lock->get()) {
                continue;
            }
            if (!Draft::whereKey($draft->id)->exists()) {
                $lock->release();
                continue;
            }
            try {
                $relationships = $draft->relationships;
                $extra = is_array($draft->extra) ? $draft->extra : [];
                // Yöneticinin "Üye adına" seçimi: sunucu üyenin kimliğini bekler (upload-exif PostAsHandler)
                $postAs = (int) ($extra['framioPostAs']['id'] ?? 0);
                unset($extra['framioPostAs']);
                $onBehalf = $postAs && $draft->user?->isAdmin() && class_exists(\Framio\UploadExif\PostAs\PostAsHandler::class) ? ['framioPostAs' => $postAs] : [];

                if (is_array($relationships) && isset($relationships['discussion']['data']['id'])) {
                    $discussionId = $relationships['discussion']['data']['id'];

                    // Create a post reply using JsonApi
                    $post = $this->api->forResource(PostResource::class)
                        ->forEndpoint('create')
                        ->process([
                            'data' => [
                                'type'       => 'posts',
                                'attributes' => [
                                    'content' => $draft->content,
                                ] + $onBehalf,
                                'relationships' => [
                                    'discussion' => [
                                        'data' => [
                                            'type' => 'discussions',
                                            'id'   => (string) $discussionId,
                                        ],
                                    ],
                                ],
                            ],
                        ], [], ['actor' => $draft->user]);

                    $post->created_at = $draft->scheduled_for;
                    $post->ip_address = $draft->ip_address;
                    $post->save();
                } else {
                    if (empty(trim((string) $draft->title))) {
                        $draft->scheduled_validation_error = $this->translator->trans('fof-drafts.console.no_title_error');
                        $draft->save();
                        continue;
                    }

                    // Create a new discussion using JsonApi
                    $attributes = [
                        'title'   => $draft->title,
                        'content' => $draft->content,
                    ];

                    // Merge any extra attributes (e.g., tags, etc.) stored in the draft
                    $attributes = array_merge($attributes, $extra, $onBehalf);

                    $discussion = $this->api->forResource(DiscussionResource::class)
                        ->forEndpoint('create')
                        ->process([
                            'data' => [
                                'type'          => 'discussions',
                                'attributes'    => $attributes,
                                'relationships' => $relationships,
                            ],
                        ], [], ['actor' => $draft->user]);

                    $discussion->created_at = $draft->scheduled_for;
                    $discussion->firstPost->created_at = $draft->scheduled_for;
                    $discussion->firstPost->ip_address = $draft->ip_address;
                    $discussion->save();
                    $discussion->firstPost->save();

                    // Discussion published
                }
                $draft->delete();
                $publishedCount++;
            } catch (ValidationException $e) {
                $draft->scheduled_validation_error = $e->getMessage();
                $draft->save();
            } catch (\Throwable $e) {
                resolve('log')->error('[drafts] Planlı taslak yayınlanamadı (#'.$draft->id.'): '.$e->getMessage());
                // Ayrıntı günlükte; taslağın sahibi anlaşılır bir not görür
                $draft->scheduled_validation_error = match (true) {
                    $e instanceof \Illuminate\Database\Eloquent\ModelNotFoundException => 'Konu bulunamadı, silinmiş olabilir.',
                    $e instanceof \Flarum\User\Exception\PermissionDeniedException => 'Bu konuya ya da kategoriye yazma izniniz yok.',
                    default => 'Taslak yayınlanamadı. Yeniden zamanlamayı deneyin.',
                };
                $draft->save();
            } finally {
                $lock->release();
            }
        }

        return $publishedCount;
    }
}
