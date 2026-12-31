<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

/**
 * Referans paylaşımlarının görseli: thumbnail Instagram'daki (süreli) adres, image kendi sunucumuzdaki küçük kopya.
 * thumbnail bazı kurulumlarda tarama sırasında eklenmiş olabilir.
 */
return [
    'up' => function (Builder $schema) {
        foreach (['thumbnail' => 'text', 'image' => 'string'] as $column => $type) {
            if (!$schema->hasColumn('framio_social_reference_media', $column)) {
                $schema->table('framio_social_reference_media', fn (Blueprint $t) => $t->{$type}($column)->nullable());
            }
        }
    },
    'down' => function (Builder $schema) {
        foreach (['thumbnail', 'image'] as $column) {
            if ($schema->hasColumn('framio_social_reference_media', $column)) {
                $schema->table('framio_social_reference_media', fn (Blueprint $t) => $t->dropColumn($column));
            }
        }
    },
];
