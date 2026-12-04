<?php

namespace Framio\Blog\Model;

use Flarum\Database\AbstractModel;

class Template extends AbstractModel
{
    protected $table = 'framio_blog_templates';

    public $timestamps = true;

    protected $casts = [
        'is_active' => 'bool',
    ];
}
