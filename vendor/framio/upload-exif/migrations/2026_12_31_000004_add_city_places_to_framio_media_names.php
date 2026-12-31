<?php

use Framio\UploadExif\Helpers\NameList;
use Illuminate\Database\Schema\Builder;

/** Şehir içi çekim yerleri: semt, istasyon, iskele, meydan, cadde ve garajlar */
return [
    'up' => function (Builder $schema) {
        if ($schema->hasTable(NameList::TABLE)) {
            NameList::seed($schema->getConnection(), 'cityplace');
        }
    },
    'down' => function (Builder $schema) {
        $schema->getConnection()->table(NameList::TABLE)->where('type', 'cityplace')->delete();
    },
];
