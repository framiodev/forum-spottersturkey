<?php

namespace Framio\General\Secrets;

use Flarum\Foundation\AbstractServiceProvider;
use Monolog\Logger;
use Monolog\LogRecord;

/** Hangi eklenti yazarsa yazsın, günlüğe giden her kayıttan anahtarlar silinir */
class MaskLogs extends AbstractServiceProvider
{
    public function register(): void
    {
        $log = $this->container->make('log');

        if ($log instanceof Logger) {
            $log->pushProcessor(fn (LogRecord $record) => $record->with(
                message: Mask::text($record->message),
                context: Mask::value($record->context)
            ));
        }
    }
}
