<?php

namespace Framio\CustomHomepage\Support;

use Flarum\Search\Database\DatabaseSearchState;
use Flarum\Search\SearchCriteria;
use Framio\CustomHomepage\Api\Controller\LatestPhotosController;

/**
 * Üye listesinde "En çok fotoğraf" (sort=-photoCount). Çekirdek listeyi arama katmanıyla sıralar ve sıralama adını
 * sütun sanır (photo_count); burada o sıralama gerçek fotoğraf sayısıyla değiştirilir, eşitlikte mesaj sayısı.
 */
class PhotoCountSort
{
    public function __invoke(DatabaseSearchState $state, SearchCriteria $criteria): void
    {
        if (! is_array($criteria->sort) || ! isset($criteria->sort['photoCount'])) {
            return;
        }

        $direction = $criteria->sort['photoCount'] === 'asc' ? 'asc' : 'desc';
        $query = $state->getQuery();
        $db = $query->getModel()->getConnection();
        $query->reorder();
        if (LatestPhotosController::hasTable($db)) {
            $photos = $db->table('framio_media_images')->selectRaw('count(*)')->whereColumn('framio_media_images.user_id', 'users.id');
            $query->orderBy($photos, $direction);
        }
        $query->orderBy('users.comment_count', $direction);
    }
}
