<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

return [
    'up' => function (Builder $schema) {
        if (!$schema->hasColumn('users', 'framio_gear')) {
            $schema->table('users', fn (Blueprint $table) => $table->text('framio_gear')->nullable());
        }
    },
    'down' => function (Builder $schema) {
        if ($schema->hasColumn('users', 'framio_gear')) {
            $schema->table('users', fn (Blueprint $table) => $table->dropColumn('framio_gear'));
        }
    },
];
