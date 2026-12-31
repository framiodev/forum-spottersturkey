<?php

use Framio\UploadExif\Ai\AiUsage;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

/** Sağlayıcının bildirdiği sınır: hangi model, günlük mü dakikalık mı, kaç soru */
return [
    'up' => function (Builder $schema) {
        if (!$schema->hasTable(AiUsage::TABLE) || $schema->hasColumn(AiUsage::TABLE, 'quota_kind')) return;
        $schema->table(AiUsage::TABLE, function (Blueprint $table) {
            $table->string('quota_kind', 10)->nullable(); // day | minute
            $table->unsignedInteger('quota_value')->nullable();
        });
    },
    'down' => function (Builder $schema) {
        if ($schema->hasColumn(AiUsage::TABLE, 'quota_kind')) $schema->table(AiUsage::TABLE, fn (Blueprint $table) => $table->dropColumn(['quota_kind', 'quota_value']));
    },
];
