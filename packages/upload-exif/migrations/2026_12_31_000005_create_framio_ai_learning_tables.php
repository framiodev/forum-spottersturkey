<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

/** Yapay zekânın öğrenmesi: künyede onaylanan/düzeltilen tahminler ve gece çıkarılan ayırt edici bilgiler */
return [
    'up' => function (Builder $schema) {
        if (!$schema->hasTable('framio_ai_feedback')) {
            $schema->create('framio_ai_feedback', function (Blueprint $table) {
                $table->increments('id');
                $table->string('kind', 10);              // model | place
                $table->string('source', 10);            // user | test
                $table->unsignedInteger('user_id')->nullable();
                $table->string('guess', 190);            // yapay zekânın dediği (katalogdaki yazımıyla)
                $table->string('actual', 190);           // künyeye giren
                $table->boolean('correct');
                $table->unsignedInteger('post_id')->nullable();
                $table->timestamp('created_at')->nullable();
                $table->index(['kind', 'guess']);
            });
        }
        if (!$schema->hasTable('framio_ai_knowledge')) {
            $schema->create('framio_ai_knowledge', function (Blueprint $table) {
                $table->increments('id');
                $table->string('kind', 10);              // pair | place
                $table->string('name', 190);
                $table->string('text', 500);
                $table->string('source', 10);            // forum | web
                $table->timestamp('updated_at')->nullable();
                $table->unique(['kind', 'name', 'source']);
            });
        }
    },
    'down' => function (Builder $schema) {
        $schema->dropIfExists('framio_ai_knowledge');
        $schema->dropIfExists('framio_ai_feedback');
    },
];
