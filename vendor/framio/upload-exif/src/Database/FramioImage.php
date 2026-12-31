<?php

namespace Framio\UploadExif\Database;

use Flarum\Database\AbstractModel;
use Flarum\User\User;

class FramioImage extends AbstractModel
{
    protected $table = 'framio_media_images';

    // Flarum modellerinde kapalı gelir; yükleme tarihi yazılmazsa haritadaki süre süzgeci ve küçük boyların önceden üretilmesi çalışmaz
    public $timestamps = true;

    protected $casts = [
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function user()
    {
        return $this->belongsTo(User::class);
    }
}
