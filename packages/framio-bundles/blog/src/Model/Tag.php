<?php

namespace Framio\Blog\Model;

use Flarum\Database\AbstractModel;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

class Tag extends AbstractModel
{
    protected $table = 'framio_blog_tags';

    public $timestamps = true;

    public function articles(): BelongsToMany
    {
        return $this->belongsToMany(Article::class, 'framio_blog_article_tag', 'tag_id', 'article_id');
    }
}
