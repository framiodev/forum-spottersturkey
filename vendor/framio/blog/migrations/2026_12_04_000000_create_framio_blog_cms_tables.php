<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\Schema\Builder;

return [
    'up' => function (Builder $schema) {
        if (!$schema->hasTable('framio_blog_categories')) {
            $schema->create('framio_blog_categories', function (Blueprint $table) {
                $table->increments('id');
                $table->unsignedInteger('parent_id')->nullable()->index();
                $table->string('name', 150);
                $table->string('slug', 180)->unique();
                $table->text('description')->nullable();
                $table->string('color', 32)->default('#e74c3c');
                $table->string('icon', 64)->nullable();
                $table->integer('sort_order')->default(0);
                $table->boolean('is_active')->default(true);
                $table->string('meta_title', 200)->nullable();
                $table->text('meta_description')->nullable();
                $table->timestamps();
            });
        }

        if (!$schema->hasTable('framio_blog_articles')) {
            $schema->create('framio_blog_articles', function (Blueprint $table) {
                $table->increments('id');
                $table->unsignedInteger('author_id')->index();
                $table->unsignedInteger('category_id')->nullable()->index();
                $table->string('title', 255);
                $table->string('slug', 255)->unique();
                $table->string('subtitle', 500)->nullable();
                $table->text('summary')->nullable();
                $table->longText('content_markdown');
                $table->longText('content_html')->nullable();
                $table->string('featured_image', 500)->nullable();
                $table->string('featured_image_alt', 255)->nullable();
                $table->string('featured_image_caption', 255)->nullable();
                $table->string('article_type', 40)->default('haber');
                $table->string('status', 24)->default('draft')->index();
                $table->boolean('is_featured')->default(false)->index();
                $table->boolean('is_breaking')->default(false)->index();
                $table->boolean('allow_comments')->default(true);
                $table->unsignedSmallInteger('reading_time_minutes')->default(1);
                $table->unsignedInteger('views_count')->default(0);
                $table->string('meta_title', 200)->nullable();
                $table->text('meta_description')->nullable();
                $table->string('focus_keyword', 120)->nullable();
                $table->string('canonical_url', 500)->nullable();
                $table->timestamp('published_at')->nullable()->index();
                $table->timestamps();

                $table->foreign('author_id')->references('id')->on('users')->onDelete('cascade');
                $table->foreign('category_id')->references('id')->on('framio_blog_categories')->onDelete('set null');
            });
        }

        if (!$schema->hasTable('framio_blog_tags')) {
            $schema->create('framio_blog_tags', function (Blueprint $table) {
                $table->increments('id');
                $table->string('name', 100);
                $table->string('slug', 120)->unique();
                $table->timestamps();
            });
        }

        if (!$schema->hasTable('framio_blog_article_tag')) {
            $schema->create('framio_blog_article_tag', function (Blueprint $table) {
                $table->unsignedInteger('article_id');
                $table->unsignedInteger('tag_id');
                $table->primary(['article_id', 'tag_id']);

                $table->foreign('article_id')->references('id')->on('framio_blog_articles')->onDelete('cascade');
                $table->foreign('tag_id')->references('id')->on('framio_blog_tags')->onDelete('cascade');
            });
        }

        if (!$schema->hasTable('framio_blog_comments')) {
            $schema->create('framio_blog_comments', function (Blueprint $table) {
                $table->increments('id');
                $table->unsignedInteger('article_id')->index();
                $table->unsignedInteger('user_id')->index();
                $table->unsignedInteger('parent_id')->nullable()->index();
                $table->text('content');
                $table->string('status', 24)->default('published')->index();
                $table->timestamps();

                $table->foreign('article_id')->references('id')->on('framio_blog_articles')->onDelete('cascade');
                $table->foreign('user_id')->references('id')->on('users')->onDelete('cascade');
            });
        }

        if (!$schema->hasTable('framio_blog_templates')) {
            $schema->create('framio_blog_templates', function (Blueprint $table) {
                $table->increments('id');
                $table->string('name', 150);
                $table->string('article_type', 40)->default('haber');
                $table->string('description', 300)->nullable();
                $table->longText('default_content_markdown');
                $table->boolean('is_active')->default(true);
                $table->timestamps();
            });
        }
    },

    'down' => function (Builder $schema) {
        $schema->dropIfExists('framio_blog_article_tag');
        $schema->dropIfExists('framio_blog_comments');
        $schema->dropIfExists('framio_blog_tags');
        $schema->dropIfExists('framio_blog_articles');
        $schema->dropIfExists('framio_blog_categories');
        $schema->dropIfExists('framio_blog_templates');
    },
];
