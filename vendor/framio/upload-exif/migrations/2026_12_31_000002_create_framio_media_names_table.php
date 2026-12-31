<?php

use Framio\UploadExif\Helpers\NameList;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

/** Künyede önerilen firma ve çekim yeri adları; hazır liste resources/data altından yüklenir */
return [
    'up' => function (Builder $schema) {
        if ($schema->hasTable(NameList::TABLE)) {
            return;
        }
        $schema->create(NameList::TABLE, function (Blueprint $table) {
            $table->increments('id');
            $table->string('type', 20);
            $table->string('kind', 20)->default('');
            $table->string('name', 160);
            // Büyük/küçük harf ve Türkçe harf ayrımı olmadan karşılaştırma
            $table->string('fold', 160);
            $table->string('note', 190)->nullable();
            // Çekim yeri: künyede yalnız ili yazılır (merkez ilçeler)
            $table->boolean('short')->default(false);
            $table->boolean('hidden')->default(false);
            $table->unique(['type', 'fold']);
        });
        NameList::seed($schema->getConnection());
    },
    'down' => function (Builder $schema) {
        $schema->dropIfExists(NameList::TABLE);
    },
];
