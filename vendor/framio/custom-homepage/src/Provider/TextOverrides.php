<?php

namespace Framio\CustomHomepage\Provider;

use Flarum\Foundation\AbstractServiceProvider;
use Flarum\Locale\LocaleManager;

/**
 * Dil paketinde "sen" ile yazılmış metinler "siz" olur. Dil paketi bizden sonra yüklendiği için
 * Extend\Locales yetmez; dosya, bütün eklentilerin çevirileri eklendikten sonra eklenir.
 */
class TextOverrides extends AbstractServiceProvider
{
    public function register(): void
    {
        $this->container->afterResolving(LocaleManager::class, function (LocaleManager $locales) {
            $locales->addTranslations('tr', dirname(__DIR__, 2).'/locale/tr.yml');
        });
    }
}
