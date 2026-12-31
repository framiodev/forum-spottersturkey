<?php

use Illuminate\Database\Schema\Builder;

/** Yükleme tarihi hiç yazılmamış fotoğraflar: tarih, dosya adının başındaki yükleme anından okunur */
return [
    'up' => function (Builder $schema) {
        if (! $schema->hasTable('framio_media_images')) {
            return;
        }
        $db = $schema->getConnection();
        $db->table('framio_media_images')->whereNull('created_at')->select('id', 'path')->chunkById(500, function ($rows) use ($db) {
            foreach ($rows as $row) {
                if (preg_match('~/(?:thumb_|mini_)?(1[5-9]\d{8})_[^/]*$~', (string) $row->path, $m)) {
                    $db->table('framio_media_images')->where('id', $row->id)->update(['created_at' => gmdate('Y-m-d H:i:s', (int) $m[1])]);
                }
            }
        }, 'id');
    },
    'down' => function (Builder $schema) {
        // Tarihler doğru bilgidir, geri alınmaz
    },
];
