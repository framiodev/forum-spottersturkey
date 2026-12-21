<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

return [
    'up' => function (Builder $schema) {
        if (!$schema->hasTable('drafts')) {
            return;
        }

        $columns = [
            'scheduled_for' => ['dateTime', 'nullable' => true],
            'scheduled_validation_error' => ['mediumText', 'nullable' => true],
            'ip_address' => ['string', 'length' => 45, 'nullable' => true],
        ];

        foreach ($columns as $name => $options) {
            if ($schema->hasColumn('drafts', $name)) {
                continue;
            }
            $schema->table('drafts', function (Blueprint $table) use ($name, $options) {
                $type = array_shift($options);
                $table->addColumn($type, $name, $options);
            });
        }
    },
    'down' => function (Builder $schema) {
        // No-op: columns are managed by original drafts migrations.
    },
];
