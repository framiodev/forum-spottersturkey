<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Framio\UploadExif\Helpers\NameList;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * GET  /api/framio-media/names?type=company|place          → künye ekranının önerileri (üyeler)
 * GET  /api/framio-media/names?type=cityplace&city=Bursa   → şehir içi künyenin önerileri, yalnız o ilin yerleri
 * GET  /api/framio-media/names?type=…&manage=1             → paneldeki liste (yönetici)
 * POST /api/framio-media/names {action: save|delete|seed}  → yönetici
 */
class MediaNamesController implements RequestHandlerInterface
{
    public function __construct(protected NameList $names, protected ConnectionInterface $db)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertRegistered();
        $post = $request->getMethod() === 'POST';
        $input = $post ? (array) $request->getParsedBody() : $request->getQueryParams();
        $type = (string) Arr::get($input, 'type');
        if (!isset(NameList::KINDS[$type])) {
            return new JsonResponse(['error' => 'Liste türü geçersiz.'], 422);
        }

        if ($post) {
            $actor->assertAdmin();

            return $this->change($type, $input);
        }
        if (Arr::get($input, 'manage')) {
            $actor->assertAdmin();
            $counts = $this->names->counts($type);
            $items = $this->table()->where('type', $type)->orderBy('fold')->get(['id', 'kind', 'name', 'fold', 'note', 'short', 'hidden'])
                ->map(fn ($r) => ['id' => $r->id, 'kind' => $r->kind, 'name' => $r->name, 'note' => $r->note, 'short' => (bool) $r->short, 'hidden' => (bool) $r->hidden, 'count' => $counts[$r->fold] ?? 0]);

            return new JsonResponse(['items' => $items, 'unlisted' => $this->names->unlisted($type)]);
        }

        return new JsonResponse(['data' => $type === 'cityplace' ? $this->names->cityPlaces((string) Arr::get($input, 'city')) : $this->names->suggestions($type)]);
    }

    protected function change(string $type, array $input): ResponseInterface
    {
        $id = (int) Arr::get($input, 'id');
        $result = ['success' => true];

        switch (Arr::get($input, 'action')) {
            case 'seed':
                $result['added'] = NameList::seed($this->db, $type);
                break;

            case 'delete':
                $this->table()->where('type', $type)->where('id', $id)->delete();
                break;

            case 'save':
                $name = mb_substr(trim((string) preg_replace('/\s+/u', ' ', strip_tags((string) Arr::get($input, 'name')))), 0, 160);
                $kind = (string) Arr::get($input, 'kind');
                if (NameList::fold($name) === '' || !isset(NameList::KINDS[$type][$kind])) {
                    return new JsonResponse(['error' => 'Ad ve tür gerekli.'], 422);
                }
                $row = [
                    'type' => $type,
                    'kind' => $kind,
                    'name' => $name,
                    'fold' => NameList::fold($name),
                    'note' => mb_substr(trim(strip_tags((string) Arr::get($input, 'note'))), 0, 190) ?: null,
                    'short' => $type === 'place' && (bool) Arr::get($input, 'short'),
                    'hidden' => (bool) Arr::get($input, 'hidden'),
                ];
                if ($this->table()->where('type', $type)->where('fold', $row['fold'])->where('id', '!=', $id)->exists()) {
                    return new JsonResponse(['error' => 'Bu ad listede zaten var.'], 422);
                }
                if ($id) $this->table()->where('type', $type)->where('id', $id)->update($row);
                else $id = $this->table()->insertGetId($row);
                $result['id'] = $id;
                break;

            default:
                return new JsonResponse(['error' => 'İşlem geçersiz.'], 422);
        }
        $this->names->forget();

        return new JsonResponse($result);
    }

    protected function table()
    {
        return $this->db->table(NameList::TABLE);
    }
}
