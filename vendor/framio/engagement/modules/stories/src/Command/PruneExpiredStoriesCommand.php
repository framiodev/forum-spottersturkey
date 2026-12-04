<?php

namespace Framio\Engagement\Stories\Command;

use Carbon\Carbon;
use Framio\Engagement\Stories\Model\Story;
use Framio\Engagement\Stories\Service\StoryStorageService;
use Illuminate\Console\Command;

class PruneExpiredStoriesCommand extends Command
{
    protected $signature = 'framio:stories:prune';
    protected $description = '24 saati dolan hikayeleri veritabanından ve Firebase Storage üzerinden temizler.';

    public function __construct(
        protected StoryStorageService $storage
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        $expired = Story::query()
            ->where('expires_at', '<=', Carbon::now())
            ->get();

        $count = 0;
        foreach ($expired as $story) {
            $this->storage->delete($story->storage_object);
            $story->delete();
            $count++;
        }

        $this->info("Temizlenen süresi dolmuş hikaye sayısı: {$count}");

        return 0;
    }
}
