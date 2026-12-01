<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

return [
    'up' => function (Builder $schema) {
        if ($schema->hasTable('framio_media_images')) {
            $schema->table('framio_media_images', function (Blueprint $table) use ($schema) {
                if (!$schema->hasColumn('framio_media_images', 'latitude')) {
                    $table->decimal('latitude', 10, 7)->nullable()->after('description');
                }
                if (!$schema->hasColumn('framio_media_images', 'longitude')) {
                    $table->decimal('longitude', 10, 7)->nullable()->after('latitude');
                }
                if (!$schema->hasColumn('framio_media_images', 'location_name')) {
                    $table->string('location_name', 255)->nullable()->after('longitude');
                }
                if (!$schema->hasColumn('framio_media_images', 'location_source')) {
                    $table->string('location_source', 32)->nullable()->after('location_name');
                }
            });

            // Performans için koordinat indeksleri (bbox ve profil haritası sorguları)
            try {
                $schema->table('framio_media_images', function (Blueprint $table) {
                    $table->index(['latitude', 'longitude'], 'framio_media_lat_lon_idx');
                    $table->index(['user_id', 'latitude', 'longitude'], 'framio_media_user_lat_lon_idx');
                });
            } catch (\Throwable $e) {
                // İndeks zaten varsa sessizce geç
            }
        }
    },
    'down' => function (Builder $schema) {
        if ($schema->hasTable('framio_media_images')) {
            try {
                $schema->table('framio_media_images', function (Blueprint $table) {
                    $table->dropIndex('framio_media_lat_lon_idx');
                    $table->dropIndex('framio_media_user_lat_lon_idx');
                });
            } catch (\Throwable $e) {
            }

            $schema->table('framio_media_images', function (Blueprint $table) use ($schema) {
                foreach (['location_source', 'location_name', 'longitude', 'latitude'] as $col) {
                    if ($schema->hasColumn('framio_media_images', $col)) {
                        $table->dropColumn($col);
                    }
                }
            });
        }
    },
];
