<?php

use Framio\UploadExif\Ai\AutoPin;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

/** Fotoğrafların bulunan çekim yerleri: kesin olanlar pinlenir, diğerleri panelde onay bekler */
return [
    'up' => function (Builder $schema) {
        if ($schema->hasTable(AutoPin::TABLE)) return;
        $schema->create(AutoPin::TABLE, function (Blueprint $table) {
            $table->increments('id');
            $table->char('image_hash', 40)->unique();
            $table->string('image_url', 500);
            // Önceki yükleyiciyle eklenen fotoğrafların kaydı yoktur: haritaya işlenmez, yeri tanımakta kullanılır
            $table->unsignedInteger('image_id')->nullable();
            $table->unsignedInteger('post_id')->nullable();
            $table->string('place', 160);
            $table->string('status', 10)->default('pending'); // pending | done | rejected
            $table->string('reason', 190)->nullable();
            $table->float('score')->default(0);
            $table->timestamp('created_at')->nullable();
            $table->index(['status', 'place']);
        });
        AutoPin::seed($schema->getConnection());
    },
    'down' => function (Builder $schema) {
        $schema->dropIfExists(AutoPin::TABLE);
    },
];
