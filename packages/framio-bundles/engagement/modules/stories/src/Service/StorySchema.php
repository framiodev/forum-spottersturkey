<?php

namespace Framio\Engagement\Stories\Service;

use Illuminate\Database\ConnectionInterface;
use Illuminate\Database\Schema\Blueprint;

class StorySchema
{
    private static bool $checked = false;

    public static function ensureTables(): void
    {
        if (self::$checked) {
            return;
        }
        self::$checked = true;

        try {
            /** @var ConnectionInterface $db */
            $db = resolve(ConnectionInterface::class);
            $schema = $db->getSchemaBuilder();

            if (!$schema->hasTable('framio_stories')) {
                $schema->create('framio_stories', function (Blueprint $table) {
                    $table->increments('id');
                    $table->unsignedInteger('user_id');
                    $table->unsignedInteger('post_id')->nullable();
                    $table->unsignedInteger('discussion_id')->nullable();
                    $table->string('image_url', 512);
                    $table->string('storage_object', 512)->nullable();
                    $table->string('caption', 280)->nullable();
                    $table->timestamp('expires_at')->index();
                    $table->timestamps();
                    $table->index(['user_id', 'expires_at']);
                });
            }

            if (!$schema->hasTable('framio_story_views')) {
                $schema->create('framio_story_views', function (Blueprint $table) {
                    $table->increments('id');
                    $table->unsignedInteger('story_id');
                    $table->unsignedInteger('user_id');
                    $table->string('reaction', 16)->nullable();
                    $table->timestamp('viewed_at')->useCurrent();
                    $table->unique(['story_id', 'user_id']);
                });
            }
        } catch (\Throwable $e) {
            // Hata olursa bir sonraki istekte tekrar denenebilir
            self::$checked = false;
        }
    }
}
