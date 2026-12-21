<?php

namespace Illuminate\Console\Scheduling;

/**
 * Shared hosting (cPanel / LiteSpeed) ortamlarında pcntl eklentisi yüklü görünse de
 * pcntl_signal / pcntl_async_signals disable_functions ile kapalı olabiliyor.
 * Bu ad alanı yönlendiricisi Event::ensureMutexIsReleasedOnSignal() çağrısının
 * fatal Error vermesini önler.
 */
if (!\function_exists(__NAMESPACE__ . '\\pcntl_async_signals')) {
    function pcntl_async_signals(?bool $enable = null): bool
    {
        if (\function_exists('\\pcntl_async_signals')) {
            return $enable === null ? \pcntl_async_signals() : \pcntl_async_signals($enable);
        }

        return false;
    }
}

if (!\function_exists(__NAMESPACE__ . '\\pcntl_signal')) {
    function pcntl_signal(int $signal, $handler, bool $restart_syscalls = true): bool
    {
        if (\function_exists('\\pcntl_signal')) {
            return \pcntl_signal($signal, $handler, $restart_syscalls);
        }

        return true;
    }
}
