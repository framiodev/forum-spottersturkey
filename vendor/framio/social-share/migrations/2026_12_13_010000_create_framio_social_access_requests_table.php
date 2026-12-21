<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

return [
    'up' => function (Builder $schema) {
        if (!$schema->hasTable('framio_social_access_requests')) {
            $schema->create('framio_social_access_requests', function (Blueprint $table) {
                $table->bigIncrements('id');
                $table->unsignedInteger('user_id')->unique();
                $table->string('facebook_handle', 255);
                $table->enum('status', ['pending', 'invited', 'approved'])->default('pending');
                $table->timestamps();
            });
        }
    },
    'down' => function (Builder $schema) {
        $schema->dropIfExists('framio_social_access_requests');
    },
];
