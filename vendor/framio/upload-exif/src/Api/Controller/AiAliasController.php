<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\UploadExif\Ai\AiMemory;
use Framio\UploadExif\Ai\ModelAliases;
use Framio\UploadExif\Ai\PlaceReader;
use Framio\UploadExif\Ai\VehicleCatalog;
use Framio\UploadExif\Helpers\NameList;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** POST /framio-media/ai-alias — künye onaylanınca yapay zekânın tahmini ile üyenin yazdığı karşılaştırılıp öğrenilir */
class AiAliasController implements RequestHandlerInterface
{
    public function __construct(
        protected ModelAliases $aliases,
        protected VehicleCatalog $catalog,
        protected PlaceReader $places,
        protected AiMemory $memory
    )
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();
        $b = (array) $request->getParsedBody();
        $aiBrand = (string) Arr::get($b, 'ai_brand', '');
        $aiModel = (string) Arr::get($b, 'ai_model', '');
        $realBrand = trim((string) Arr::get($b, 'brand', ''));
        $realModel = trim((string) Arr::get($b, 'model', ''));

        $kind = $this->aliases->kind($this->aliases->slugs(((int) Arr::get($b, 'discussion_id')) ?: null, Arr::get($b, 'tag_slug') ?: null));
        $same = VehicleCatalog::key($aiBrand . ' ' . $aiModel) === VehicleCatalog::key($realBrand . ' ' . $realModel);
        if ($kind && $aiModel !== '' && !$same) {
            $this->aliases->learn($kind, $aiBrand, $aiModel, $realBrand, $realModel, $actor);
        }

        // Marka/model: yalnız sitenin listesindeki bir model onaylandıysa öğrenilir. Yalnız ayrıntı eklenmişse
        // ("Tourismo" → "Tourismo 16 RHD") tahmin yanlış sayılmaz.
        $real = $this->catalog->resolve($realBrand, $realModel);
        $guess = trim((string) Arr::get($b, 'guess', '')) ?: trim($aiBrand . ' ' . $aiModel);
        if ($real['model'] !== '' && $guess !== '') {
            $label = $real['brand'] . ' ' . $real['model'];
            $vague = VehicleCatalog::key($guess) !== VehicleCatalog::key($label) && !array_diff(VehicleCatalog::tokens($guess), VehicleCatalog::tokens($label));
            if (!$vague) $this->memory->feedback('model', $guess, $label, 'user', (int) $actor->id);
        }

        // Çekim yeri: il farklıysa ya da ikisi de belirli bir yerse karşılaştırılır
        $placeGuess = trim((string) Arr::get($b, 'place_guess', ''));
        $location = trim((string) Arr::get($b, 'location', ''));
        if ($placeGuess !== '' && $location !== '') {
            $parts = preg_split('/\s+[-–]\s+/u', $location);
            $city = trim((string) Arr::get($b, 'city', '')) ?: trim((string) end($parts));
            $actual = $this->places->canonical($city, $location) ?: $location;
            $inside = str_contains(' ' . NameList::fold($placeGuess) . ' ', ' ' . NameList::fold($actual) . ' ') || str_contains(' ' . NameList::fold($actual) . ' ', ' ' . NameList::fold($placeGuess) . ' ');
            if (!$inside || NameList::fold($placeGuess) === NameList::fold($actual)) $this->memory->feedback('place', $placeGuess, $actual, 'user', (int) $actor->id);
        }

        return new JsonResponse(['ok' => true, 'kind' => $kind]);
    }
}
