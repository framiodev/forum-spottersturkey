<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

/**
 * İçerik Planlayıcı (Ajans Masası) – 1. aşama tabloları
 *  - framio_social_candidates : forumdan taranan, puanlanan içerik adayları
 *  - framio_social_published  : paylaşılmış içeriklerin parmak izi (tekrar paylaşım koruması)
 */
return [
    'up' => function (Builder $schema) {
        if (!$schema->hasTable('framio_social_candidates')) {
            $schema->create('framio_social_candidates', function (Blueprint $table) {
                $table->increments('id');
                $table->unsignedInteger('post_id')->unique();
                $table->unsignedInteger('discussion_id')->index();
                $table->unsignedInteger('author_id')->nullable();
                $table->string('title', 255)->nullable();
                $table->string('plate', 20)->nullable()->index();
                $table->string('company', 120)->nullable()->index();
                $table->string('model', 120)->nullable();
                $table->text('images');                       // JSON dizi
                $table->string('image_hash', 16)->nullable()->index();
                $table->boolean('in_portfolio')->default(false);
                $table->boolean('showcase_flag')->default(false); // editörün "vitrin adayı" işareti
                $table->unsignedSmallInteger('plate_firms')->default(0);
                $table->unsignedSmallInteger('plate_records')->default(0);
                $table->unsignedInteger('forum_likes')->default(0);
                $table->unsignedInteger('forum_replies')->default(0);
                $table->text('story_signals')->nullable();     // JSON: ilk/son/nadir...
                $table->unsignedTinyInteger('score')->default(0)->index();
                $table->text('score_breakdown')->nullable();  // JSON
                $table->string('target', 20)->nullable()->index(); // showcase | feed | skip
                $table->string('status', 20)->default('new')->index(); // new | drafted | dismissed | published | duplicate
                $table->text('note')->nullable();
                $table->timestamp('post_created_at')->nullable();
                $table->timestamp('scanned_at')->nullable();
                $table->timestamps();
            });
        }

        if (!$schema->hasTable('framio_social_published')) {
            $schema->create('framio_social_published', function (Blueprint $table) {
                $table->increments('id');
                $table->string('account_key', 64)->index();   // ig_id (hesap)
                $table->string('media_id', 64)->nullable()->index();
                $table->unsignedInteger('queue_id')->nullable()->index();
                $table->unsignedInteger('post_id')->nullable()->index();
                $table->string('plate', 20)->nullable()->index();
                $table->string('image_hash', 16)->nullable()->index();
                $table->string('permalink', 500)->nullable();
                $table->string('source', 20)->default('queue'); // queue | import
                $table->timestamp('published_at')->nullable()->index();
                $table->timestamp('created_at')->nullable();
            });
        }
    },
    'down' => function (Builder $schema) {
        $schema->dropIfExists('framio_social_candidates');
        $schema->dropIfExists('framio_social_published');
    },
];
