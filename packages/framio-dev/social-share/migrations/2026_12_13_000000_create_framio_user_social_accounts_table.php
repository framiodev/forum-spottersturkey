<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

return [
    'up' => function (Builder $schema) {
        if (!$schema->hasTable('framio_user_social_accounts')) {
            $schema->create('framio_user_social_accounts', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->unsignedInteger('user_id')->index();
                $table->enum('platform', ['facebook', 'instagram', 'threads']);
                $table->string('account_id', 128);
                $table->string('page_id', 128)->nullable()->index();
                $table->string('ig_user_id', 128)->nullable();
                $table->string('account_name', 255);
                $table->text('profile_picture_url')->nullable();
                $table->text('access_token');
                $table->timestamp('token_expires_at')->nullable();
                $table->boolean('is_default')->default(false);
                $table->integer('sort_order')->default(0);
                $table->timestamps();

                $table->unique(['user_id', 'platform', 'account_id'], 'framio_usa_user_plat_acc_unique');
            });
        }
    },
    'down' => function (Builder $schema) {
        $schema->dropIfExists('framio_user_social_accounts');
    },
];
