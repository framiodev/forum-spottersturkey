<?php

use Framio\UploadExif\Ai\AiUsage;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

/** Günlük yapay zekâ kullanım sayacı */
return [
    'up' => function (Builder $schema) {
        if ($schema->hasTable(AiUsage::TABLE)) return;
        $schema->create(AiUsage::TABLE, function (Blueprint $table) {
            $table->increments('id');
            $table->date('day');
            $table->string('provider', 20);
            $table->string('model', 80);
            $table->string('source', 10)->default('site');
            $table->unsignedInteger('requests')->default(0);
            $table->unsignedInteger('limited')->default(0);
            $table->unsignedBigInteger('tokens_in')->default(0);
            $table->unsignedBigInteger('tokens_cached')->default(0);
            $table->unsignedBigInteger('tokens_out')->default(0);
            $table->unique(['day', 'provider', 'model', 'source'], 'framio_ai_usage_day_unique');
        });
    },
    'down' => function (Builder $schema) {
        $schema->dropIfExists(AiUsage::TABLE);
    },
];
