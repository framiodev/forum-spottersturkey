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
        // Yapay zekâ değişen listeyi hemen kullanır
        resolve(\Framio\UploadExif\Ai\VehicleCatalog::class)->forget();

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
            $groups = [
                [
                    'brand' => 'Mercedes-Benz',
                    'title_match' => 'Mercedes-Benz Actros',
                    'models' => [
                        'Actros MP1 1840', 'Actros MP1 1843',
                        'Actros MP2 1841', 'Actros MP2 1844', 'Actros MP2 1846', 'Actros MP2 1848',
                        'Actros MP3 1841', 'Actros MP3 1844', 'Actros MP3 1846', 'Actros MP3 1848',
                        'Actros MP4 1842', 'Actros MP4 1843', 'Actros MP4 1845', 'Actros MP4 1848', 'Actros MP4 1851', 'Actros MP4 1853',
                        'Actros MP5 1842', 'Actros MP5 1843', 'Actros MP5 1845', 'Actros MP5 1848', 'Actros MP5 1851', 'Actros MP5 1853',
                        'Actros L MP5 1845', 'Actros L MP5 1848', 'Actros L MP5 1851', 'Actros L MP5 1853',
                        'Actros L MP6 1845', 'Actros L MP6 1848', 'Actros L MP6 1851', 'Actros L MP6 1853',
                    ],
                ],
                [
                    'brand' => 'Mercedes-Benz',
                    'title_match' => 'Mercedes-Benz Arocs',
                    'models' => [
                        'Arocs 1842', 'Arocs 1845', 'Arocs 1848', 'Arocs 1851',
                        'Arocs 3342', 'Arocs 3345', 'Arocs 3348', 'Arocs 3351', 'Arocs 3358', 'Arocs 3363',
                    ],
                ],
                [
                    'brand' => 'Mercedes-Benz',
                    'title_match' => 'Mercedes-Benz Axor',
                    'models' => [
                        'Axor MP1 1835', 'Axor MP1 1840', 'Axor MP1 1843',
                        'Axor MP2 1836', 'Axor MP2 1840', 'Axor MP2 1843',
                        'Axor MP3 1840',
                    ],
                ],
                [
                    'brand' => 'Mercedes-Benz',
                    'title_match' => 'Mercedes-Benz Kamyonlar',
                    'models' => [
                        'Arocs 3233', 'Arocs 3236', 'Arocs 3240', 'Arocs 3242', 'Arocs 3340',
                        'Arocs 4140', 'Arocs 4142', 'Arocs 4145', 'Arocs 4148', 'Arocs 4151',
                        'Axor MP2 2528', 'Axor MP2 2529', 'Axor MP2 3028', 'Axor MP2 3029',
                        'Axor MP2 3228', 'Axor MP2 3229', 'Axor MP2 3240', 'Axor MP2 3340', 'Axor MP2 4140',
                        'Antos 1835', 'Antos 1840', 'Antos 1843', 'Antos 2535', 'Antos 2540',
                        'Atego 1218', 'Atego 1517', 'Atego 1518', 'Atego 1524', 'Atego 1624',
                        '2521', '2524', '3228', 'SK 1838', 'SK 2521', 'SK 2524', 'NG 1622',
                        'Econic', 'Zetros', 'Unimog',
                    ],
                ],
                [
                    'brand' => 'Scania',
                    'title_match' => 'Scania Next Generation',
                    'models' => [
                        // 2016-2019 S Serisi (harf önce)
                        'S 450', 'S 500', 'S 520', 'S 580', 'S 650', 'S 730',
                        // 2019+ S Serisi (beygir önce)
                        '450 S', '500 S', '530 S', '540 S', '580 S', '590 S', '650 S', '660 S', '730 S', '770 S',
                        // Super 13L S Serisi (420/460/500/560)
                        '420 S Super', '460 S Super', '500 S Super', '560 S Super',
                        // R Serisi (harf önce + Super)
                        'R 410', 'R 450', 'R 500', 'R 520', 'R 530', 'R 540', 'R 580', 'R 590', 'R 650', 'R 660', 'R 730', 'R 770',
                        '420 R Super', '460 R Super', '500 R Super', '560 R Super',
                        // G Serisi NTG Çekici
                        'G 410', 'G 450', 'G 500', '420 G Super', '460 G Super', '500 G Super',
                    ],
                ],
                [
                    'brand' => 'Scania',
                    'title_match' => 'Scania G',
                    'models' => [
                        'R 380', 'R 400', 'R 420', 'R 440', 'R 450 Streamline', 'R 470', 'R 480',
                        'R 490 Streamline', 'R 500', 'R 520 Streamline', 'R 560', 'R 580 Streamline', 'R 620', 'R 730 Streamline',
                        'G 380', 'G 400', 'G 420', 'G 440', 'G 450 Streamline',
                        'P 340', 'P 360', 'P 380', 'P 400',
                    ],
                ],
                [
                    'brand' => 'Scania',
                    'title_match' => 'Diğer Scania Serileri',
                    'models' => [
                        '114L 340', '114L 380', '124G 400', '124G 420', '124L 400', '124L 420', '124L 470',
                        '144L 460', '144L 530', '164L 480', '164L 580', 'T 124', 'T 144', '113H', '143M',
                    ],
                ],
                [
                    'brand' => 'Scania',
                    'title_match' => 'Scania Kamyonlar',
                    'models' => [
                        'P 280', 'P 310', 'P 320', 'P 340', 'P 360', 'P 380', 'P 400', 'P 410',
                        'G 380', 'G 400', 'G 410', 'G 420', 'G 440', 'G 450', 'G 500',
                        'L 320', 'L 360',
                        'XT G 450', 'XT G 500', 'XT P 410',
                        '114C', '124C', '113M', '143M',
                    ],
                ],
                [
                    'brand' => 'MAN',
                    'title_match' => 'MAN TGX',
                    'models' => [
                        'TGX (TG1) 18.400', 'TGX (TG1) 18.440', 'TGX (TG1) 18.480', 'TGX (TG1) 18.540',
                        'TGX (TG2) 18.420', 'TGX (TG2) 18.440', 'TGX (TG2) 18.460', 'TGX (TG2) 18.480', 'TGX (TG2) 18.500',
                        'TGX (TG2) 18.540', 'TGX (TG2) 18.560', 'TGX (TG2) 18.580', 'TGX (TG2) 18.640',
                        'TGX (TG2) 26.480', 'TGX (TG2) 33.480',
                        'TGX (TG3) 18.430', 'TGX (TG3) 18.470', 'TGX (TG3) 18.480', 'TGX (TG3) 18.510', 'TGX (TG3) 18.520',
                        'TGX (TG3) 18.540', 'TGX (TG3) 18.580', 'TGX (TG3) 18.640',
                        'TGX (TG3) 26.510', 'TGX (TG3) 33.510', 'TGX (TG3) 33.540', 'TGX (TG3) 33.580', 'TGX (TG3) 33.640', 'TGX (TG3) 41.640',
                    ],
                ],
                [
                    'brand' => 'MAN',
                    'title_match' => 'MAN TGS',
                    'models' => [
                        'TGS (TG1) 18.400', 'TGS (TG1) 18.440', 'TGS (TG1) 18.480', 'TGS (TG1) 33.400', 'TGS (TG1) 33.440',
                        'TGS (TG2) 18.400', 'TGS (TG2) 18.420', 'TGS (TG2) 18.440', 'TGS (TG2) 18.460', 'TGS (TG2) 18.480', 'TGS (TG2) 18.500',
                        'TGS (TG2) 33.400', 'TGS (TG2) 33.440', 'TGS (TG2) 33.480',
                        'TGS (TG3) 18.430', 'TGS (TG3) 18.470', 'TGS (TG3) 18.480', 'TGS (TG3) 18.510', 'TGS (TG3) 18.520',
                        'TGS (TG3) 33.430', 'TGS (TG3) 33.470', 'TGS (TG3) 33.480', 'TGS (TG3) 33.510',
                    ],
                ],
                [
                    'brand' => 'MAN',
                    'title_match' => 'MAN TGA',
                    'models' => [
                        'TGA 18.390', 'TGA 18.410', 'TGA 18.430', 'TGA 18.440', 'TGA 18.460', 'TGA 18.480', 'TGA 18.530',
                        'TGA 33.410', 'TGA 33.430', 'TGA 33.480',
                    ],
                ],
                [
                    'brand' => 'MAN',
                    'title_match' => 'MAN Kamyonlar',
                    'models' => [
                        'TGS (TG1) 33.400', 'TGS (TG1) 41.400',
                        'TGS (TG2) 26.400', 'TGS (TG2) 33.400', 'TGS (TG2) 41.400', 'TGS (TG2) 41.440',
                        'TGS (TG3) 26.430', 'TGS (TG3) 33.430', 'TGS (TG3) 33.470', 'TGS (TG3) 41.430', 'TGS (TG3) 41.470', 'TGS (TG3) 41.480', 'TGS (TG3) 41.510',
                        'TGA 26.410', 'TGA 33.410', 'TGA 41.410', 'TGA 41.480',
                        'TGM 15.250', 'TGM 18.250', 'TGM 18.290', 'TGM 18.320',
                        'TGL 8.180', 'TGL 12.180', 'TGL 12.190', 'TGL 12.220', 'TGL 12.250',
                        'F2000 19.403', 'F2000 19.414', 'F2000 19.464', 'F2000 26.403', 'L2000',
                    ],
                ],
                [
                    'brand' => 'Volvo',
                    'title_match' => 'Volvo FH',
                    'models' => [
                        'FH12 380', 'FH12 420', 'FH12 460',
                        'FH II 420', 'FH II 460',
                        'FH III 420', 'FH III 440', 'FH III 460', 'FH III 500', 'FH III 540',
                        'FH IV 420', 'FH IV 460', 'FH IV 500', 'FH IV 540',
                        'FH V 420', 'FH V 460', 'FH V 500', 'FH V 540',
                        'FH16 550', 'FH16 600', 'FH16 650', 'FH16 700', 'FH16 750', 'FH16 780',
                    ],
                ],
                [
                    'brand' => 'Volvo',
                    'title_match' => 'Volvo Aero',
                    'models' => [
                        'Aero 420', 'Aero 460', 'Aero 500', 'Aero 540',
                        'FH16 Aero 600', 'FH16 Aero 700', 'FH16 Aero 780',
                    ],
                ],
                [
                    'brand' => 'Volvo',
                    'title_match' => 'Volvo FM',
                    'models' => [
                        'FM 380', 'FM 410', 'FM 420', 'FM 450', 'FM 460', 'FM 500',
                        'FMX 420', 'FMX 460', 'FMX 500', 'FMX 540',
                    ],
                ],
                [
                    'brand' => 'Volvo',
                    'title_match' => 'Volvo Kamyonlar',
                    'models' => [
                        'FM 300', 'FM 330', 'FM 380', 'FM 420', 'FM 460',
                        'FMX 420', 'FMX 460', 'FMX 500', 'FMX 540',
                        'FL 210', 'FL 250', 'FL 280',
                        'FE 280', 'FE 320', 'FE 350',
                        'F10', 'F12', 'F16',
                    ],
                ],
                [
                    'brand' => 'DAF',
                    'title_match' => 'DAF XF / XG',
                    'models' => [
                        'XF 430', 'XF 450', 'XF 480', 'XF 530',
                        'XG 450', 'XG 480', 'XG 530',
                        'XG+ 450', 'XG+ 480', 'XG+ 530',
                    ],
                ],
                [
                    'brand' => 'DAF',
                    'title_match' => 'DAF XF',
                    'title_exclude' => 'XG',
                    'models' => [
                        'XF 95.380', 'XF 95.430', 'XF 95.480', 'XF 95.530',
                        'XF 105.410', 'XF 105.460', 'XF 105.510',
                        'XF 106.440', 'XF 106.460', 'XF 106.480', 'XF 106.510', 'XF 106.530',
                    ],
                ],
                [
                    'brand' => 'DAF',
                    'title_match' => 'DAF CF',
                    'models' => [
                        'CF 85.410', 'CF 85.460',
                        'CF 400', 'CF 410', 'CF 440', 'CF 450', 'CF 460', 'CF 480', 'CF 510', 'CF 530',
                    ],
                ],
                [
                    'brand' => 'DAF',
                    'title_match' => 'DAF Kamyonlar',
                    'models' => [
                        'XD 340', 'XD 370', 'XD 410', 'XD 450', 'XDC 410', 'XDC 450',
                        'XB 190', 'XB 230', 'XB 260', 'XB 290',
                        'LF 180', 'LF 210', 'LF 230', 'LF 260', 'LF 290',
                        'CF 340', 'CF 370', 'CF 410', 'CF 450', 'CF 480',
                        '95 ATI', '85 CF',
                    ],
                ],
                [
                    'brand' => 'Iveco',
                    'title_match' => 'Iveco S-WAY',
                    'models' => [
                        'S-WAY 460', 'S-WAY 480', 'S-WAY 490', 'S-WAY 500', 'S-WAY 510', 'S-WAY 520', 'S-WAY 530', 'S-WAY 570', 'S-WAY 580',
                    ],
                ],
                [
                    'brand' => 'Iveco',
                    'title_match' => 'Iveco Stralis',
                    'models' => [
                        'Stralis 420', 'Stralis 430', 'Stralis 450', 'Stralis 480', 'Stralis 500', 'Stralis 540', 'Stralis 560',
                        'Stralis Hi-Way 420', 'Stralis Hi-Way 460', 'Stralis Hi-Way 480', 'Stralis Hi-Way 500', 'Stralis Hi-Way 510', 'Stralis Hi-Way 560', 'Stralis Hi-Way 570',
                        'Stralis XP 480', 'Stralis XP 510', 'Stralis XP 570', 'Stralis NP 460',
                    ],
                ],
                [
                    'brand' => 'Iveco',
                    'title_match' => 'Iveco Trakker',
                    'models' => [
                        'Trakker 410', 'Trakker 450', 'Trakker 500',
                        'T-WAY 450', 'T-WAY 510',
                        'X-WAY 460', 'X-WAY 480', 'X-WAY 510', 'X-WAY 570',
                    ],
                ],
                [
                    'brand' => 'Iveco',
                    'title_match' => 'Iveco Kamyonlar',
                    'models' => [
                        'Trakker 380', 'Trakker 410', 'Trakker 450',
                        'T-WAY 410', 'T-WAY 450', 'T-WAY 510',
                        'X-WAY 460', 'X-WAY 480',
                        'Eurocargo 120E', 'Eurocargo 150-210', 'Eurocargo 160E22', 'Eurocargo 180E',
                        'EuroStar', 'EuroTech', 'EuroTrakker',
                    ],
                ],
                [
                    'brand' => 'Renault',
                    'title_match' => 'Renault Range T',
                    'models' => [
                        'T 380', 'T 430', 'T 440', 'T 460', 'T 480', 'T 520',
                        'T High 440', 'T High 480', 'T High 520',
                        'T Evo 430', 'T Evo 440', 'T Evo 460', 'T Evo 480', 'T Evo 520',
                        'T High Evo 440', 'T High Evo 480', 'T High Evo 520',
                    ],
                ],
                [
                    'brand' => 'Renault',
                    'title_match' => 'Renault Magnum',
                    'models' => [
                        'Magnum 440', 'Magnum 460', 'Magnum 480', 'Magnum 500', 'Magnum 520',
                        'Premium 410', 'Premium 420', 'Premium 430', 'Premium 440', 'Premium 450', 'Premium 460',
                    ],
                ],
                [
                    'brand' => 'Renault',
                    'title_match' => 'Renault C / D / K',
                    'models' => [
                        'C 430', 'C 440', 'C 460', 'C 480', 'C 520',
                        'K 440', 'K 480', 'K 520',
                    ],
                ],
                [
                    'brand' => 'Renault',
                    'title_match' => 'Renault Kamyonlar',
                    'models' => [
                        'C 380', 'C 430', 'C 440', 'C 460', 'C 480', 'C 520',
                        'K 440', 'K 480', 'K 520',
                        'D 210', 'D 240', 'D 250', 'D 280', 'D Wide 320',
                        'Midlum 220', 'Midlum 240', 'Kerax 410', 'Kerax 440', 'Kerax 450',
                    ],
                ],
                [
                    'brand' => 'Ford',
                    'title_match' => 'Ford F-MAX',
                    'models' => [
                        'F-MAX', 'F-MAX L', 'F-MAX Blackline', 'F-MAX Select', 'F-MAX Gen 2',
                    ],
                ],
                [
                    'brand' => 'Ford',
                    'title_match' => 'Ford F-LINE',
                    'models' => [
                        'F-LINE 1842 T', 'F-LINE 1845 T', 'F-LINE 1848 T',
                    ],
                ],
                [
                    'brand' => 'Ford',
                    'title_match' => 'Ford Cargo',
                    'models' => [
                        'Cargo 1830', 'Cargo 1835 T', 'Cargo 1838 T', 'Cargo 1842 T', 'Cargo 1846 T', 'Cargo 1848 T',
                    ],
                ],
                [
                    'brand' => 'Ford',
                    'title_match' => 'Ford Kamyonlar',
                    'models' => [
                        'F-LINE 1833', 'F-LINE 2533', 'F-LINE 2633', 'F-LINE 3233S', 'F-LINE 3542', 'F-LINE 3545', 'F-LINE 4142', 'F-LINE 4145',
                        'Cargo 1824', 'Cargo 1826', 'Cargo 1832', 'Cargo 1833',
                        'Cargo 2520', 'Cargo 2524', 'Cargo 2530', 'Cargo 2532', 'Cargo 2533', 'Cargo 2633',
                        'Cargo 3226', 'Cargo 3230', 'Cargo 3232 C', 'Cargo 3232S', 'Cargo 3233S', 'Cargo 3238S',
                        'Cargo 3530', 'Cargo 3535', 'Cargo 3536', 'Cargo 3542', 'Cargo 4135', 'Cargo 4142',
                    ],
                ],
                [
                    'brand' => 'BMC',
                    'title_match' => 'BMC Tuğra',
                    'models' => [
                        'Tuğra TGR 1846',
                    ],
                ],
                [
                    'brand' => 'BMC',
                    'title_match' => 'BMC Fatih',
                    'models' => [
                        'PRO 827', 'PRO 935', 'PRO 938', 'PRO 940', 'PRO 1142', 'PRO 1144',
                        'Fatih 280',
                    ],
                ],
                [
                    'brand' => 'BMC',
                    'title_match' => 'BMC Kamyonlar',
                    'models' => [
                        'Tuğra TGR 1832', 'Tuğra TGR 2532', 'Tuğra TGR 3232', 'Tuğra TGR 3540', 'Tuğra TGR 4340',
                        'PRO 522', 'PRO 625', 'PRO 822', 'PRO 827', 'PRO 935', 'PRO 938', 'PRO 940', 'PRO 1142',
                        'Fatih 162', 'Fatih 180', 'Fatih 200', 'Fatih 220', 'Fatih 280',
                    ],
                ],
                [
                    'brand' => 'HABAŞ',
                    'title_match' => 'HABAŞ SteelPower',
                    'models' => [
                        'SteelPower 450', 'SteelPower 480', 'SteelPower 530', 'SteelPower-e',
                    ],
                ],
                [
                    'brand' => 'HABAŞ',
                    'title_match' => 'HABAŞ Kamyonlar',
                    'models' => [
                        'StonePower', 'StonePower 8x2', 'StonePower 8x4',
                    ],
                ],
                [
                    'brand' => 'Sany',
                    'title_match' => 'Sany Çekiciler',
                    'models' => [
                        'E636', 'e263S',
                    ],
                ],
                [
                    'brand' => 'Sany',
                    'title_match' => 'Sany Kamyonlar',
                    'models' => [
                        'e435', 'e263R', 'SYZ 320', 'SYZ 420',
                    ],
                ],
                [
                    'brand' => 'Sitrak',
                    'title_match' => 'Sitrak C7H',
                    'models' => [
                        'C7H 500', 'C7H 540',
                    ],
                ],
                [
                    'brand' => 'Sitrak',
                    'title_match' => 'Sitrak Kamyonlar',
                    'models' => [
                        'C7H 460', 'C7H 480', 'C7H 540',
                    ],
                ],
            ];

            // Önceki içe aktarmada seri başlıklarına eklenen kamyon şasilerini temizle
            $arocsDiscIds = \Flarum\Discussion\Discussion::whereNull('hidden_at')
                ->where('title', 'like', '%Mercedes-Benz Arocs%')
                ->pluck('id')
                ->all();
            if (!empty($arocsDiscIds)) {
                MediaTaxonomy::where('category', 'truck')
                    ->where('brand', 'Mercedes-Benz')
                    ->whereIn('discussion_id', $arocsDiscIds)
                    ->whereIn('model', ['Arocs 3233', 'Arocs 3236', 'Arocs 3240', 'Arocs 3242', 'Arocs 3340', 'Arocs 4140', 'Arocs 4142', 'Arocs 4145', 'Arocs 4148', 'Arocs 4151'])
                    ->delete();
            }

            // Önceki içe aktarmada Axor başlığına yanlışlıkla eklenen Axor kamyon şasilerini temizle
            $axorDiscIds = \Flarum\Discussion\Discussion::whereNull('hidden_at')
                ->where('title', 'like', '%Mercedes-Benz Axor%')
                ->pluck('id')
                ->all();
            if (!empty($axorDiscIds)) {
                MediaTaxonomy::where('category', 'truck')
                    ->where('brand', 'Mercedes-Benz')
                    ->whereIn('discussion_id', $axorDiscIds)
                    ->whereIn('model', ['Axor MP2 2529', 'Axor MP2 3029', 'Axor MP2 3228', 'Axor MP2 3229', 'Axor MP2 3240', 'Axor MP2 3340', 'Axor MP2 4140'])
                    ->delete();
            }

            $existing = [];
            foreach (MediaTaxonomy::where('category', 'truck')->get(['brand', 'model', 'discussion_id']) as $row) {
                $dk = $row->discussion_id ? (string) $row->discussion_id : '0';
                $existing[mb_strtolower(trim($row->brand) . '|' . trim($row->model) . '|' . $dk, 'UTF-8')] = true;
            }

            $maxOrder = (int) MediaTaxonomy::max('sort_order');
            $added = 0;

            foreach ($groups as $g) {
                $brand = $g['brand'];
                $models = $g['models'];
                $discQuery = \Flarum\Discussion\Discussion::whereNull('hidden_at')
                    ->where('title', 'like', '%' . $g['title_match'] . '%');
                if (!empty($g['title_exclude'])) {
                    $discQuery->where('title', 'not like', '%' . $g['title_exclude'] . '%');
                }
                $discIds = $discQuery->orderBy('id')->pluck('id')->all();

                // Eşleşen başlıklar bulunduysa daha önce "Genel" (discussion_id = null) eklenen kopyaları temizle
                if (!empty($discIds)) {
                    MediaTaxonomy::where('category', 'truck')
                        ->where('brand', $brand)
                        ->whereNull('discussion_id')
                        ->whereIn('model', $models)
                        ->delete();
                }

                $targets = !empty($discIds) ? $discIds : [null];
                foreach ($targets as $discId) {
                    $dk = $discId ? (string) $discId : '0';
                    foreach ($models as $model) {
                        $k = mb_strtolower($brand . '|' . $model . '|' . $dk, 'UTF-8');
                        if (isset($existing[$k])) continue;
                        $maxOrder++;
                        MediaTaxonomy::create([
                            'brand' => $brand,
                            'model' => $model,
                            'category' => 'truck',
                            'tag_slug' => null,
                            'discussion_id' => $discId ? (int) $discId : null,
                            'city' => null,
                            'sort_order' => $maxOrder,
                        ]);
                        $existing[$k] = true;
                        $added++;
                    }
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
