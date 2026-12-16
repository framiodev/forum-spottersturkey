<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

/**
 * Ajans Masası – 2-5. aşama tabloları
 */
return [
    'up' => function (Builder $schema) {
        if (!$schema->hasTable('framio_social_media_insights')) {
            $schema->create('framio_social_media_insights', function (Blueprint $t) {
                $t->increments('id');
                $t->string('account_key', 64)->index();
                $t->string('media_id', 64)->unique();
                $t->string('media_type', 20)->nullable();
                $t->string('permalink', 500)->nullable();
                $t->text('caption')->nullable();
                $t->string('thumbnail', 1000)->nullable();
                $t->timestamp('posted_at')->nullable()->index();
                $t->unsignedInteger('reach')->default(0);
                $t->unsignedInteger('views')->default(0);
                $t->unsignedInteger('likes')->default(0);
                $t->unsignedInteger('comments')->default(0);
                $t->unsignedInteger('saves')->default(0);
                $t->unsignedInteger('shares')->default(0);
                $t->unsignedInteger('profile_visits')->default(0);
                $t->unsignedInteger('follows')->default(0);
                $t->unsignedInteger('reach_24h')->nullable();
                $t->unsignedInteger('saves_24h')->nullable();
                $t->unsignedInteger('queue_id')->nullable()->index();
                $t->unsignedInteger('candidate_id')->nullable()->index();
                $t->string('content_type', 30)->nullable(); // hayat_hikayesi | devir_sonu | ilk | nadir | haber | diger
                $t->timestamp('snapshot_at')->nullable();
            });
        }

        if (!$schema->hasTable('framio_social_account_daily')) {
            $schema->create('framio_social_account_daily', function (Blueprint $t) {
                $t->increments('id');
                $t->string('account_key', 64);
                $t->date('day');
                $t->unsignedInteger('followers')->default(0);
                $t->unsignedInteger('reach')->default(0);
                $t->unsignedInteger('profile_views')->default(0);
                $t->text('online_followers')->nullable(); // JSON saat => kişi
                $t->unique(['account_key', 'day']);
            });
        }

        if (!$schema->hasTable('framio_social_recommendations')) {
            $schema->create('framio_social_recommendations', function (Blueprint $t) {
                $t->increments('id');
                $t->string('type', 30)->index();       // seri | takip | vitrine_tasi | format | profil | dusuk | isbirligi | gundem | gunun_onerisi
                $t->string('account_key', 64)->nullable()->index();
                $t->string('title', 255);
                $t->text('body')->nullable();
                $t->text('payload')->nullable();       // JSON
                $t->string('dedupe_key', 120)->nullable()->unique();
                $t->unsignedTinyInteger('priority')->default(50);
                $t->string('status', 15)->default('new')->index(); // new | done | dismissed
                $t->timestamps();
            });
        }

        if (!$schema->hasTable('framio_social_reference_accounts')) {
            $schema->create('framio_social_reference_accounts', function (Blueprint $t) {
                $t->increments('id');
                $t->string('username', 64)->unique();
                $t->string('label', 120)->nullable();
                $t->unsignedInteger('followers')->default(0);
                $t->boolean('active')->default(true);
                $t->text('style_profile')->nullable();  // JSON
                $t->timestamp('analyzed_at')->nullable();
                $t->timestamps();
            });
        }

        if (!$schema->hasTable('framio_social_reference_media')) {
            $schema->create('framio_social_reference_media', function (Blueprint $t) {
                $t->increments('id');
                $t->string('username', 64)->index();
                $t->string('media_id', 64)->unique();
                $t->string('media_type', 20)->nullable();
                $t->string('permalink', 500)->nullable();
                $t->text('caption')->nullable();
                $t->unsignedInteger('likes')->default(0);
                $t->unsignedInteger('comments')->default(0);
                $t->decimal('er', 8, 4)->default(0);   // (beğeni+yorum)/takipçi*100
                $t->timestamp('posted_at')->nullable()->index();
                $t->timestamp('fetched_at')->nullable();
            });
        }

        if (!$schema->hasTable('framio_social_inbox')) {
            $schema->create('framio_social_inbox', function (Blueprint $t) {
                $t->increments('id');
                $t->string('account_key', 64)->index();
                $t->string('kind', 15);                 // comment | mention
                $t->string('external_id', 64)->unique();
                $t->string('media_id', 64)->nullable()->index();
                $t->string('permalink', 500)->nullable();
                $t->string('username', 64)->nullable();
                $t->text('text')->nullable();
                $t->string('category', 15)->default('diger')->index(); // bilgi | soru | marka | spam | diger
                $t->string('status', 15)->default('new')->index();     // new | replied | archived | forwarded
                $t->text('reply_text')->nullable();
                $t->timestamp('posted_at')->nullable();
                $t->timestamps();
            });
        }

        if (!$schema->hasTable('framio_social_reports')) {
            $schema->create('framio_social_reports', function (Blueprint $t) {
                $t->increments('id');
                $t->date('week_start')->unique();
                $t->longText('body');                  // JSON
                $t->timestamp('created_at')->nullable();
            });
        }
    },
    'down' => function (Builder $schema) {
        foreach (['framio_social_media_insights', 'framio_social_account_daily', 'framio_social_recommendations',
                  'framio_social_reference_accounts', 'framio_social_reference_media', 'framio_social_inbox',
                  'framio_social_reports'] as $t) {
            $schema->dropIfExists($t);
        }
    },
];
