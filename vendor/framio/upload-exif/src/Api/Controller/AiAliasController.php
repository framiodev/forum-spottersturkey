<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\UploadExif\Ai\LearnedVehicleCues;
use Framio\UploadExif\Ai\ModelAliases;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** POST /framio-media/ai-alias — künye onaylanırken AI'nın marka/modeli düzeltildiyse öğrenilir */
class AiAliasController implements RequestHandlerInterface
{
    public function __construct(protected ModelAliases $aliases, protected LearnedVehicleCues $learnedCues)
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
        if ($kind) {
            $this->aliases->learn($kind, $aiBrand, $aiModel, $realBrand, $realModel, $actor);
        }

        // Tüm kategorilerde (otobüs, şehiriçi, kamyon) marka/model karışıklıklarını öğren
        if ($realBrand !== '' && $realModel !== '') {
            $this->learnedCues->record($realBrand, $realModel, $aiBrand, $aiModel);
        }

        return new JsonResponse(['ok' => true, 'kind' => $kind]);
    }
}
