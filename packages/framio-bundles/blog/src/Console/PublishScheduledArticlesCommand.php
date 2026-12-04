<?php

namespace Framio\Blog\Console;

use Carbon\Carbon;
use Flarum\Console\AbstractCommand;
use Framio\Blog\Model\Article;

class PublishScheduledArticlesCommand extends AbstractCommand
{
    protected function configure(): void
    {
        $this
            ->setName('framio:blog:publish-scheduled')
            ->setDescription('Publish scheduled Framio Blog articles whose published_at time has passed.');
    }

    protected function fire(): void
    {
        $now = Carbon::now();

        $count = Article::query()
            ->where('status', Article::STATUS_SCHEDULED)
            ->whereNotNull('published_at')
            ->where('published_at', '<=', $now)
            ->update([
                'status' => Article::STATUS_PUBLISHED,
                'updated_at' => $now,
            ]);

        $this->info("Published {$count} scheduled blog article(s).");
    }
}
