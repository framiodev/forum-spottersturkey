<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

return [
    'up' => function (Builder $schema) {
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
                $table->foreign('user_id')->references('id')->on('users')->onDelete('cascade');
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
                $table->foreign('story_id')->references('id')->on('framio_stories')->onDelete('cascade');
                $table->foreign('user_id')->references('id')->on('users')->onDelete('cascade');
            });
        }
    },
    'down' => function (Builder $schema) {
        $schema->dropIfExists('framio_story_views');
        $schema->dropIfExists('framio_stories');
    },
];
