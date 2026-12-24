<?php

namespace Framio\UploadExif\Api\Controller;

use Flarum\Http\RequestUtil;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Laminas\Diactoros\Response\JsonResponse;
use Framio\UploadExif\Database\MediaTaxonomy;
use Illuminate\Support\Arr;

class SaveTaxonomyController implements RequestHandlerInterface
{
    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $actor->assertAdmin();

        $body = $request->getParsedBody();
        $action = Arr::get($body, 'action', 'save'); // 'save' | 'delete' | 'sync' | 'reorder' | 'update'

        if ($action === 'reorder') {
            $order = Arr::get($body, 'order', []);
            foreach ($order as $index => $id) {
                MediaTaxonomy::where('id', $id)->update(['sort_order' => $index]);
            }
            return new JsonResponse(['success' => true]);
        }

        if ($action === 'delete') {
            $id = Arr::get($body, 'id');
            MediaTaxonomy::where('id', $id)->delete();
            return new JsonResponse(['success' => true]);
        }

        if ($action === 'delete_discussion_group') {
            $brand = Arr::get($body, 'brand');
            $type = Arr::get($body, 'type');
            $discId = Arr::get($body, 'discussion_id');
            $query = MediaTaxonomy::where('brand', $brand);
            if ($type) {
                $query->where(function($q) use ($type) {
                    $q->where('category', $type);
                });
            }
            if ($discId) {
                $query->where('discussion_id', $discId);
            } else {
                $query->whereNull('discussion_id');
            }
            $query->delete();
            return new JsonResponse(['success' => true]);
        }

        if ($action === 'update_discussion') {
            $brand = Arr::get($body, 'brand');
            $type = Arr::get($body, 'type');
            $oldDiscId = Arr::get($body, 'old_discussion_id');
            $newDiscussion = Arr::get($body, 'new_discussion');
            $newDiscId = null;
            if (!empty($newDiscussion)) {
                if (preg_match('/\/d\/(\d+)/', $newDiscussion, $m)) {
                    $newDiscId = (int)$m[1];
                } elseif (is_numeric($newDiscussion)) {
                    $newDiscId = (int)$newDiscussion;
                }
            }
            $query = MediaTaxonomy::where('brand', $brand);
            if ($type) {
                $query->where('category', $type);
            }
            if ($oldDiscId) {
                $query->where('discussion_id', $oldDiscId);
            } else {
                $query->whereNull('discussion_id');
            }
            $query->update(['discussion_id' => $newDiscId]);
            return new JsonResponse(['success' => true]);
        }

        if ($action === 'update') {
            $id = Arr::get($body, 'id');
            $item = MediaTaxonomy::findOrFail($id);
            if (isset($body['model'])) $item->model = trim($body['model']);
            if (isset($body['brand'])) $item->brand = trim($body['brand']);
            if (array_key_exists('city', $body)) $item->city = $body['city'];
            if (array_key_exists('category', $body)) $item->category = $body['category'];
            if (array_key_exists('type', $body)) $item->category = $body['type'];
            if (array_key_exists('discussion_id', $body)) $item->discussion_id = $body['discussion_id'];
            $item->save();
            return new JsonResponse(['success' => true, 'data' => $item]);
        }

        if ($action === 'import_trucks') {
            $catalog = [
                'Mercedes-Benz' => [
                    'Actros MP1 1840', 'Actros MP1 1843', 'Actros MP2 1844', 'Actros MP2 1846',
                    'Actros MP3 1844', 'Actros MP3 1846', 'Actros MP3 1848',
                    'Actros MP4 1842', 'Actros MP4 1845', 'Actros MP4 1848', 'Actros MP4 1851',
                    'Actros MP5 1845', 'Actros MP5 1848', 'Actros MP5 1851', 'Actros MP5 1853',
                    'Actros L MP5 1848', 'Actros L MP5 1851', 'Actros L MP6 1848', 'Actros L MP6 1851', 'Actros L MP6 1853',
                    'Arocs 1842', 'Arocs 1845', 'Arocs 3236', 'Arocs 3240', 'Arocs 3242',
                    'Arocs 3342', 'Arocs 3345', 'Arocs 3351', 'Arocs 3363', 'Arocs 4142', 'Arocs 4145', 'Arocs 4151',
                    'Axor MP1 1840', 'Axor MP2 1840', 'Axor MP2 1843', 'Axor MP2 2529', 'Axor MP2 3029',
                    'Axor MP2 3228', 'Axor MP2 3229', 'Axor MP2 3240', 'Axor MP2 3340', 'Axor MP2 4140',
                    'Atego 1517', 'Atego 1518', 'Atego 1524', 'Atego 1624', '2521', '3228', 'SK 1838',
                ],
                'Scania' => [
                    'S 450', 'S 500', 'S 520', 'S 540', 'S 580', 'S 650', 'S 730',
                    '460 S Super', '500 S Super', '560 S Super', '590 S V8', '660 S V8', '770 S V8',
                    'R 410', 'R 450', 'R 500', 'R 520', 'R 540', 'R 580', 'R 650', 'R 730',
                    '460 R Super', '500 R Super', '560 R Super', '590 R V8', '660 R V8', '770 R V8',
                    'G 410', 'G 450', 'G 500', 'P 320', 'P 360', 'P 410', 'L 320', 'L 360',
                    'R 420', 'R 440', 'R 450 Streamline', 'R 480', 'R 490 Streamline', 'R 500 V8',
                    'R 520 Streamline', 'R 560 V8', 'R 580 Streamline', 'R 620 V8', 'R 730 Streamline',
                    'G 380', 'G 400', 'G 420', 'G 440', 'P 340', 'P 380',
                    '114L 380', '124G 420', '124L 420', '144L 460', '164L 580',
                ],
                'MAN' => [
                    'TGX (TG1) 18.440', 'TGX (TG1) 18.480',
                    'TGX (TG2) 18.440', 'TGX (TG2) 18.460', 'TGX (TG2) 18.480', 'TGX (TG2) 18.500',
                    'TGX (TG3) 18.470', 'TGX (TG3) 18.480', 'TGX (TG3) 18.510', 'TGX (TG3) 18.520',
                    'TGX (TG3) 18.540', 'TGX (TG3) 18.580', 'TGX (TG3) 18.640',
                    'TGS (TG1) 18.400', 'TGS (TG2) 18.440', 'TGS (TG2) 18.460', 'TGS (TG2) 33.400', 'TGS (TG2) 41.400',
                    'TGS (TG3) 18.430', 'TGS (TG3) 18.470', 'TGS (TG3) 18.510', 'TGS (TG3) 33.430', 'TGS (TG3) 41.430', 'TGS (TG3) 41.480',
                    'TGA 18.410', 'TGA 18.430', 'TGA 18.440', 'TGA 18.480', 'TGA 41.410',
                    'TGM 15.250', 'TGM 18.250', 'TGM 18.290', 'TGL 12.190', 'F2000 19.403', 'F2000 19.464',
                ],
                'Volvo' => [
                    'FH3 420', 'FH3 440', 'FH3 460', 'FH3 500',
                    'FH4 460', 'FH4 500', 'FH4 540',
                    'FH5 460', 'FH5 500', 'FH5 540',
                    'FH12 420', 'FH12 460', 'FH16 550', 'FH16 650', 'FH16 750', 'FH16 780',
                    'Aero 460', 'Aero 500', 'Aero 540', 'FH16 Aero 780',
                    'FM 380', 'FM 420', 'FM 460', 'FM 500',
                    'FMX 420', 'FMX 460', 'FMX 500', 'FMX 540',
                    'FL 250', 'FL 280', 'FE 320', 'F12', 'F16',
                ],
                'DAF' => [
                    'XF 95', 'XF 105', 'XF 106', 'XF 450', 'XF 480', 'XF 530',
                    'XG 450', 'XG 480', 'XG 530', 'XG+ 480', 'XG+ 530',
                    'CF 85', 'CF 410', 'CF 440', 'CF 450', 'CF 480',
                    'XD 410', 'XD 450', 'XB 230', 'LF 230', 'LF 260',
                ],
                'Iveco' => [
                    'S-WAY 460', 'S-WAY 480', 'S-WAY 490', 'S-WAY 500', 'S-WAY 510', 'S-WAY 530', 'S-WAY 570', 'S-WAY 580',
                    'Stralis 430', 'Stralis 450', 'Stralis 460', 'Stralis 480', 'Stralis 500',
                    'Stralis Hi-Way 460', 'Stralis Hi-Way 480', 'Stralis Hi-Way 500', 'Stralis Hi-Way 510', 'Stralis Hi-Way 560',
                    'Trakker 380', 'Trakker 410', 'Trakker 450',
                    'T-WAY 410', 'T-WAY 450', 'T-WAY 510',
                    'X-WAY 460', 'X-WAY 480', 'X-WAY 510',
                    'Eurocargo 120E', 'Eurocargo 160E', 'Eurocargo 180E', 'EuroStar', 'EuroTech',
                ],
                'Renault' => [
                    'T 440', 'T 460', 'T 480', 'T 520', 'T High 480', 'T High 520',
                    'T Evolution 460', 'T Evolution 480', 'T Evolution 520', 'T High Evolution 480', 'T High Evolution 520',
                    'Magnum 440', 'Magnum 460', 'Magnum 480', 'Magnum 500', 'Magnum 520',
                    'Premium 420', 'Premium 430', 'Premium 440', 'Premium 450', 'Premium 460',
                    'C 430', 'C 440', 'C 460', 'C 480', 'C 520',
                    'D 210', 'D 250', 'D 280', 'K 440', 'K 480', 'K 520', 'Midlum 220', 'Kerax 440',
                ],
                'Ford' => [
                    'F-MAX', 'F-MAX 500', 'F-MAX Blackline', 'F-MAX L', 'F-MAX Select', 'F-MAX Gen 2',
                    'F-LINE', 'F-LINE 1842 T', 'F-LINE 1845 T', 'F-LINE 2533', 'F-LINE 2633',
                    'F-LINE 3233S', 'F-LINE 3542', 'F-LINE 3545', 'F-LINE 4142', 'F-LINE 4145',
                    'Cargo 1838 T', 'Cargo 1842 T', 'Cargo 1846 T', 'Cargo 1848 T',
                    'Cargo 1832', 'Cargo 1833', 'Cargo 2520', 'Cargo 2524', 'Cargo 2530', 'Cargo 2532', 'Cargo 2533',
                    'Cargo 2633', 'Cargo 3230', 'Cargo 3232S', 'Cargo 3233S', 'Cargo 3238S',
                    'Cargo 3536', 'Cargo 3542', 'Cargo 4135', 'Cargo 4142',
                ],
                'BMC' => [
                    'Tuğra TGR 1832', 'Tuğra TGR 1846', 'Tuğra TGR 2532', 'Tuğra TGR 3232',
                    'Tuğra TGR 3240', 'Tuğra TGR 3540', 'Tuğra TGR 4140',
                    'PRO 522', 'PRO 625', 'PRO 827', 'PRO 935', 'PRO 938', 'PRO 940', 'PRO 1142', 'PRO 1144',
                    'Fatih 162', 'Fatih 180', 'Fatih 200', 'Fatih 220', 'Fatih 280',
                ],
            ];

            $existing = [];
            foreach (MediaTaxonomy::where('category', 'truck')->whereNull('discussion_id')->get(['brand', 'model']) as $row) {
                $existing[mb_strtolower(trim($row->brand) . '|' . trim($row->model), 'UTF-8')] = true;
            }

            $maxOrder = (int) MediaTaxonomy::max('sort_order');
            $added = 0;
            foreach ($catalog as $brand => $models) {
                foreach ($models as $model) {
                    $k = mb_strtolower($brand . '|' . $model, 'UTF-8');
                    if (isset($existing[$k])) continue;
                    $maxOrder++;
                    MediaTaxonomy::create([
                        'brand' => $brand,
                        'model' => $model,
                        'category' => 'truck',
                        'tag_slug' => null,
                        'discussion_id' => null,
                        'city' => null,
                        'sort_order' => $maxOrder,
                    ]);
                    $existing[$k] = true;
                    $added++;
                }
            }

            return new JsonResponse(['success' => true, 'added' => $added]);
        }

        if ($action === 'sync') {
            $rules = Arr::get($body, 'rules', []);
            MediaTaxonomy::truncate();
            foreach ($rules as $index => $rule) {
                MediaTaxonomy::create([
                    'brand' => $rule['brand'] ?? '',
                    'model' => $rule['model'] ?? '',
                    'category' => $rule['category'] ?? 'bus',
                    'tag_slug' => $rule['tag_slug'] ?? null,
                    'discussion_id' => !empty($rule['discussion_id']) ? (int)$rule['discussion_id'] : null,
                    'city' => $rule['city'] ?? null,
                    'sort_order' => $index,
                ]);
            }
            return new JsonResponse(['success' => true]);
        }

        // Discussion parsing (URL or ID)
        $discussionInput = Arr::get($body, 'discussion');
        $discussionId = Arr::get($body, 'discussion_id');
        if (!empty($discussionInput) && empty($discussionId)) {
            if (preg_match('/\/d\/(\d+)/', $discussionInput, $m)) {
                $discussionId = (int)$m[1];
            } elseif (is_numeric($discussionInput)) {
                $discussionId = (int)$discussionInput;
            }
        }

        $id = Arr::get($body, 'id');
        $data = [
            'brand' => trim(Arr::get($body, 'brand', '')),
            'model' => trim(Arr::get($body, 'model', '')),
            'category' => Arr::get($body, 'category') ?? Arr::get($body, 'type', 'bus'),
            'tag_slug' => Arr::get($body, 'tag_slug') ?: null,
            'discussion_id' => $discussionId ? (int)$discussionId : null,
            'city' => Arr::get($body, 'city') ?: null,
            'sort_order' => (int)Arr::get($body, 'sort_order', 0),
        ];

        if ($id) {
            $item = MediaTaxonomy::findOrFail($id);
            $item->update($data);
        } else {
            $item = MediaTaxonomy::create($data);
        }

        return new JsonResponse(['success' => true, 'data' => $item]);
    }
}
