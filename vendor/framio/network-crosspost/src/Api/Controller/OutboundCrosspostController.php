<?php

namespace Framio\NetworkCrosspost\Api\Controller;

use Flarum\Discussion\Discussion;
use Flarum\Http\RequestUtil;
use Flarum\Http\UrlGenerator;
use Flarum\Post\Post;
use Flarum\Settings\SettingsRepositoryInterface;
use Framio\NetworkCrosspost\Services\PostComposer;
use GuzzleHttp\Client;
use GuzzleHttp\Exception\GuzzleException;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

class OutboundCrosspostController implements RequestHandlerInterface
{
    public function __construct(
        protected SettingsRepositoryInterface $settings,
        protected UrlGenerator $url,
        protected ConnectionInterface $db
    ) {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);

        if ($actor->isGuest()) {
            return new JsonResponse(['error' => 'Bu işlem için giriş yapmalısınız.'], 401);
        }

        $body = (array) $request->getParsedBody();
        $postId = (int) Arr::get($body, 'post_id', 0);
        $discussionId = (int) Arr::get($body, 'discussion_id', 0);
        $selectedNodes = (array) Arr::get($body, 'target_nodes', []);
        $targetTags = (array) Arr::get($body, 'target_tags', []);
        $targetDiscussionUrls = (array) Arr::get($body, 'target_discussion_urls', []);
        $customTitle = trim((string) Arr::get($body, 'custom_title', ''));
        $customDescription = trim((string) Arr::get($body, 'custom_description', ''));
        $watermarkMode = (string) Arr::get($body, 'watermark_mode', 'keep_source');
        $watermarkId = Arr::get($body, 'watermark_id', null);
        $customWatermark = Arr::get($body, 'custom_watermark', null);
        $watermarkMapByUrl = array_filter((array) Arr::get($body, 'watermark_map', []), 'is_string');
        $targetUsernames = (array) Arr::get($body, 'target_usernames', []);
        $targetUserIds = (array) Arr::get($body, 'target_user_ids', []);
        // Başka bir üye adına aktarma yalnız yöneticiye açık (pencerede de öyle)
        if (!$actor->isAdmin()) {
            $targetUsernames = [];
            $targetUserIds = [];
        }
        // Siteye özel başlık, künye, imza, müzik ve konum (yeni aktarma penceresi)
        $nodeOverrides = array_filter((array) Arr::get($body, 'node_overrides', []), 'is_array');
        // Birden çok görselli mesajda sıralama ve aktarılmayacak görseller
        $orderedImageUrls = array_values(array_filter(array_map('strval', (array) Arr::get($body, 'ordered_image_urls', []))));
        $orderedImageIds = array_map('intval', (array) Arr::get($body, 'ordered_image_ids', []));
        $excludedIds = array_map('intval', (array) Arr::get($body, 'excluded_image_ids', []));
        $excludedUrls = array_filter(array_map('strval', (array) Arr::get($body, 'excluded_image_urls', [])));
        $delayHours = max(0, min(168, (int) Arr::get($body, 'delay_hours', 0)));
        $scheduledFor = trim((string) Arr::get($body, 'scheduled_for', ''));
        $saveAsDraft = (bool) Arr::get($body, 'save_as_draft', false);
        $draftIfUnmatched = (bool) Arr::get($body, 'draft_if_unmatched', false);
        $requireExactUser = (bool) Arr::get($body, 'require_exact_user', false);

        if (empty($selectedNodes)) {
            return new JsonResponse([
                'error' => 'En az bir hedef ağ platformu seçilmelidir.'
            ], 422);
        }

        $targetPost = null;
        $discussion = null;

        if ($postId > 0) {
            $targetPost = Post::find($postId);
            if ($targetPost) {
                $discussion = $targetPost->discussion;
            }
        } elseif ($discussionId > 0) {
            $discussion = Discussion::find($discussionId);
            if ($discussion) {
                $targetPost = $discussion->firstPost ?: $discussion->posts()->orderBy('id', 'asc')->first();
            }
        }

        if (!$discussion || !$targetPost) {
            return new JsonResponse(['error' => 'Aktarılacak içerik veya tartışma bulunamadı.'], 404);
        }

        // Yetki Kontrolü
        if (!$actor->isAdmin() && !$actor->hasPermission('discussion.crosspost')) {
            return new JsonResponse(['error' => 'Bu içeriği ağa aktarma yetkiniz bulunmuyor.'], 403);
        }

        // Kayıtlı Ağ Düğümlerini Çek
        $rawNodes = $this->settings->get('framio-network-crosspost.nodes', '[]');
        $allNodes = json_decode($rawNodes, true);
        if (!is_array($allNodes)) {
            $allNodes = [];
        }

        $currentPlatformName = (string) $this->settings->get('framio-network-crosspost.current_platform_name', 'Flarum Forum');
        $currentForumUrl = rtrim($this->url->to('forum')->base(), '/');
        
        $postUrl = $this->url->to('forum')->route('discussion', [
            'id' => $discussion->id . ($discussion->slug ? '-' . $discussion->slug : ''),
            'near' => $targetPost->number
        ]);

        // Yazar bilgileri (Mesajın gerçek yazarı)
        $authorUser = $targetPost->user ?: $discussion->user;
        $authorName = $authorUser ? ($authorUser->display_name ?: $authorUser->username) : 'Anonim';
        $authorProfileUrl = $authorUser ? $this->url->to('forum')->route('user', ['username' => $authorUser->username]) : null;

        $postContent = $targetPost->content;
        if ($excludedIds || $excludedUrls) {
            $postContent = self::removeImages($postContent, $excludedIds, $excludedUrls);
        }
        if (Arr::get($body, 'reorder_content') && $orderedImageIds) {
            $postContent = PostComposer::reorder($postContent, $orderedImageIds);
        }

        // Görselleri mutlak URL'ye çevir
        $postContent = preg_replace(
            '/\!\[(.*?)\]\(\/assets\/files\/(.*?)\)/i',
            '![$1](' . $currentForumUrl . '/assets/files/$2)',
            $postContent
        );
        $postContent = preg_replace(
            '/src=[\'"]\/assets\/files\/(.*?)[\'"]/i',
            'src="' . $currentForumUrl . '/assets/files/$1"',
            $postContent
        );
        // Siteye özel künye, etiketler Markdown'a çevrilmeden önceki metne işlenir
        $rawContent = $postContent;

        // Ekli görsellerin (EXIF verileri dahil) toplanması
        $attachments = [];
        $imageIds = [];

        if (preg_match_all('/\[(?:spotter-image|ulasimarsiv-image|framio-image)[^\]]*\bid=[\'"]?(\d+)[\'"]?[^\]]*\]/i', $postContent, $idMatches)) {
            $imageIds = array_unique(array_map('intval', $idMatches[1]));
        }

        if (!empty($imageIds)) {
            $dbImages = collect();
            try {
                // 1. framio_media_images tablosunu sorgula (EXIF verilerini içerir)
                $dbImages = $this->db->table('framio_media_images')
                    ->whereIn('id', $imageIds)
                    ->get();
            } catch (\Throwable $e) {
            }

            if ($dbImages->isEmpty()) {
                try {
                    // 2. spotter_images tablosunu dene
                    $dbImages = $this->db->table('spotter_images')
                        ->whereIn('id', $imageIds)
                        ->get();
                } catch (\Throwable $e) {
                }
            }

            foreach ($dbImages as $img) {
                $attachments[] = [
                    'original_id' => $img->id,
                    'filename' => $img->filename ?? '',
                    'path' => $img->path ?? '',
                    'thumb_path' => $img->thumb_path ?? '',
                    'original_path' => $img->original_path ?? null,
                    'exif_data' => $img->exif_data ?? null,
                    'kunye' => $img->kunye ?? null,
                    'music_data' => $img->music_data ?? null,
                    'title' => $img->title ?? null,
                    'description' => $img->description ?? null,
                ];
            }
        }

        // [framio-image ...] ve [upl-image-preview ...] etiketlerini Markdown formatına dönüştür ve eksikse attachments'a ekle
        $toMarkdown = fn (string $text) => preg_replace_callback(
            '/\[(?:framio-image|upl-image-preview|spotter-image|ulasimarsiv-image)[^\]]*\]/i',
            function ($matches) use (&$attachments) {
                $tag = $matches[0];
                $url = '';
                $alt = '';
                $id = 0;

                if (preg_match('/\bid=[\'"]?(\d+)[\'"]?/i', $tag, $m)) {
                    $id = (int)$m[1];
                }
                if (preg_match('/\burl=["\']([^"\']+)["\']/i', $tag, $m)) {
                    $url = $m[1];
                } elseif (preg_match('/\burl=([^\s\]]+)/i', $tag, $m)) {
                    $url = $m[1];
                }

                if (preg_match('/\balt=["\']([^"\']*)["\']/i', $tag, $m)) {
                    $alt = $m[1];
                }

                if (!empty($url)) {
                    // Eğer bu ID veya URL henüz attachments içinde yoksa ekle
                    $alreadyExists = false;
                    foreach ($attachments as $att) {
                        if (($id > 0 && ($att['original_id'] ?? 0) === $id) || ($att['path'] ?? '') === $url || ($att['thumb_path'] ?? '') === $url) {
                            $alreadyExists = true;
                            break;
                        }
                    }

                    if (!$alreadyExists) {
                        $attachments[] = [
                            'original_id' => $id,
                            'filename' => basename(parse_url($url, PHP_URL_PATH) ?: 'image.webp'),
                            'path' => $url,
                            'thumb_path' => $url,
                            'original_path' => $url,
                            'alt' => $alt,
                        ];
                    }

                    $cleanUrl = str_replace([' ', '(', ')'], ['%20', '%28', '%29'], $url);
                    return '![' . $alt . '](' . $cleanUrl . ')';
                }

                return $tag;
            },
            $text
        );
        $postContent = $toMarkdown($postContent);

        // Hariç tutulan görselleri attachments listesinden temizle
        if (!empty($excludedIds) || !empty($excludedUrls)) {
            $attachments = array_values(array_filter($attachments, function ($att) use ($excludedIds, $excludedUrls) {
                $aId = (int) ($att['original_id'] ?? 0);
                if ($aId > 0 && in_array($aId, $excludedIds, true)) {
                    return false;
                }
                $aPath = (string) ($att['path'] ?? '');
                $aOrig = (string) ($att['original_path'] ?? '');
                foreach ($excludedUrls as $eUrl) {
                    if ($aPath === $eUrl || $aOrig === $eUrl || ($aPath && str_ends_with($eUrl, basename($aPath)))) {
                        return false;
                    }
                }
                return true;
            }));
        }

        // Kullanıcının belirlediği görsel sırasına (özellikle kapak fotoğrafı seçimine) göre attachments listesini sırala
        if (!empty($orderedImageUrls) || !empty($orderedImageIds)) {
            usort($attachments, function ($a, $b) use ($orderedImageUrls, $orderedImageIds) {
                $calcWeight = function ($item) use ($orderedImageUrls, $orderedImageIds) {
                    $itemId = (int) ($item['original_id'] ?? 0);
                    $path = (string) ($item['path'] ?? '');
                    $orig = (string) ($item['original_path'] ?? '');
                    $thumb = (string) ($item['thumb_path'] ?? '');

                    foreach ($orderedImageUrls as $idx => $url) {
                        if ($url === $path || $url === $orig || $url === $thumb) {
                            return $idx;
                        }
                        if ($path && str_ends_with($url, basename($path))) {
                            return $idx;
                        }
                    }

                    if ($itemId > 0 && !empty($orderedImageIds)) {
                        $idIdx = array_search($itemId, $orderedImageIds, true);
                        if ($idIdx !== false) {
                            return $idIdx;
                        }
                    }

                    return 9999;
                };

                return $calcWeight($a) <=> $calcWeight($b);
            });
        }

        // Görsel başına seçilen imza: görsel adresini ekin kaynak kimliğine eşle
        $watermarkMap = [];
        foreach ($watermarkMapByUrl as $imgUrl => $wmId) {
            $bare = preg_replace('/\?.*$/', '', (string) $imgUrl);
            foreach ($attachments as $att) {
                $attId = (int) ($att['original_id'] ?? 0);
                if ($attId <= 0) continue;
                foreach (['path', 'thumb_path', 'original_path'] as $k) {
                    $u = preg_replace('/\?.*$/', '', (string) ($att[$k] ?? ''));
                    if ($u !== '' && ($u === $bare || basename($u) === basename($bare))) {
                        $watermarkMap[$attId] = $wmId;
                        continue 3;
                    }
                }
            }
        }

        $client = new Client([
            'timeout' => 300.0, // alıcı taraf her görseli indirip imzalayıp buluta yüklüyor
            'connect_timeout' => 15.0,
            'http_errors' => false,
            'verify' => false
        ]);

        $results = [];
        $uniqueSyncKey = 'crosspost_p' . $targetPost->id . '_' . md5($currentForumUrl . '_' . $targetPost->id);

        $finalTitle = !empty($customTitle) ? $customTitle : $discussion->title;

        foreach ($allNodes as $index => $node) {
            $nodeId = Arr::get($node, 'id', (string) $index);
            if (!in_array($nodeId, $selectedNodes) && !in_array(Arr::get($node, 'name'), $selectedNodes)) {
                continue;
            }

            $nodeName = Arr::get($node, 'name', 'Bilinmeyen Forum');
            $nodeBaseUrl = rtrim((string) Arr::get($node, 'url', ''), '/');
            $nodeSecret = trim((string) Arr::get($node, 'secret_key', ''));
            $nodeTagSlug = Arr::get($targetTags, $nodeId, Arr::get($node, 'default_tag_slug', ''));
            $nodeTargetDiscussion = trim((string) Arr::get($targetDiscussionUrls, $nodeId, ''));

            if (empty($nodeBaseUrl) || empty($nodeSecret)) {
                $results[] = [
                    'node' => $nodeName,
                    'node_id' => $nodeId,
                    'success' => false,
                    'error' => 'Bu ağ düğümünün URL veya Güvenlik Anahtarı tanımlı değil.'
                ];
                continue;
            }

            $targetEndpoint = $nodeBaseUrl . '/api/framio/crosspost/inbound';

            $over = $nodeOverrides[$nodeId] ?? [];
            [$nodeContent, $nodeAttachments] = $this->contentForNode($over, $rawContent, $postContent, $attachments, $toMarkdown);
            $nodeTitle = trim((string) Arr::get($over, 'title', '')) ?: $finalTitle;
            $nodeDescription = array_key_exists('description', $over) ? trim((string) $over['description']) : $customDescription;
            $nodeWatermark = $this->watermarkForNode($over, $watermarkMode, $watermarkId, $watermarkMap, $customWatermark);

            $nodeTargetUsername = trim((string) Arr::get($targetUsernames, $nodeId, ''));
            $nodeTargetUserId = Arr::get($targetUserIds, $nodeId, null);

            $payload = [
                'source' => [
                    'platform' => $currentPlatformName,
                    'url' => $currentForumUrl,
                    'post_url' => $postUrl,
                    'sync_key' => $uniqueSyncKey,
                ],
                'author' => [
                    'name' => $authorName,
                    'username' => $authorUser?->username,
                    'avatar_url' => $authorUser?->avatar_url,
                    'profile_url' => $authorProfileUrl,
                ],
                'target_username' => !empty($nodeTargetUsername) ? $nodeTargetUsername : ($authorUser?->username),
                'target_user_id' => $nodeTargetUserId,
                'content' => [
                    'title' => $nodeTitle,
                    'body' => $nodeContent,
                    'description' => $nodeDescription,
                ],
                'custom_description' => $nodeDescription,
                'attachments' => $nodeAttachments,
                'watermark' => $nodeWatermark + [
                    'username' => !empty($nodeTargetUsername) ? $nodeTargetUsername : ($authorUser?->username),
                    'require_clean_original' => (bool) Arr::get($body, 'require_clean_original', false),
                ],
                'target_tag_slug' => $nodeTagSlug,
                'target_discussion_url' => $nodeTargetDiscussion,
                'delay_hours' => $delayHours,
                'scheduled_for' => $scheduledFor,
                'save_as_draft' => $saveAsDraft,
                'draft_if_unmatched' => $draftIfUnmatched,
                'require_exact_user' => $requireExactUser,
                'auto_match_discussion' => (bool) Arr::get($over, 'auto_match_discussion', Arr::get($body, 'auto_match_discussion', true)),
                'photographer_name' => trim((string) Arr::get($over, 'photographer_name', Arr::get($body, 'photographer_name', ''))),
                'location_name' => trim((string) Arr::get($over, 'location_name', Arr::get($body, 'location_name', ''))),
                'latitude' => Arr::get($over, 'latitude', Arr::get($body, 'latitude', null)),
                'longitude' => Arr::get($over, 'longitude', Arr::get($body, 'longitude', null)),
            ];

            try {
                $response = $client->post($targetEndpoint, [
                    'headers' => [
                        'X-Crosspost-Secret' => $nodeSecret,
                        'Accept' => 'application/json',
                    ],
                    'json' => $payload
                ]);

                $statusCode = $response->getStatusCode();
                $respBody = json_decode((string) $response->getBody(), true);

                if ($statusCode >= 200 && $statusCode < 300 && Arr::get($respBody, 'success')) {
                    $results[] = [
                        'node' => $nodeName,
                        'node_id' => $nodeId,
                        'success' => true,
                        'duplicate' => Arr::get($respBody, 'duplicate', false),
                        'is_draft' => Arr::get($respBody, 'is_draft', false),
                        'scheduled_for' => Arr::get($respBody, 'scheduled_for', null),
                        'url' => Arr::get($respBody, 'url', ''),
                        'message' => Arr::get($respBody, 'message', 'Başarıyla aktarıldı.')
                    ];
                } else {
                    $results[] = [
                        'node' => $nodeName,
                        'node_id' => $nodeId,
                        'success' => false,
                        'skipped' => Arr::get($respBody, 'skipped', false),
                        'error' => Arr::get($respBody, 'error', 'Sunucudan ' . $statusCode . ' durum kodu alındı.')
                    ];
                }
            } catch (GuzzleException $e) {
                $results[] = [
                    'node' => $nodeName,
                    'node_id' => $nodeId,
                    'success' => false,
                    'error' => 'Bağlantı hatası: ' . $e->getMessage()
                ];
            }
        }

        return new JsonResponse([
            'success' => true,
            'results' => $results
        ]);
    }

    /**
     * Hedef siteye özel künye, müzik, konum, çekim bilgisi ve ek metni uygular.
     *
     * @return array{0: string, 1: array}
     */
    protected function contentForNode(array $over, string $raw, string $default, array $attachments, callable $toMarkdown): array
    {
        $photos = [];
        foreach ((array) Arr::get($over, 'images', []) as $id => $set) {
            if ((int) $id > 0 && is_array($set)) $photos[(int) $id] = $set;
        }

        $kunye = [];
        foreach ($photos as $id => $set) {
            if (array_key_exists('kunye', $set)) $kunye[$id] = PostComposer::cleanLines($set['kunye']);
        }
        $content = $kunye ? $toMarkdown(PostComposer::withKunye($raw, $kunye)) : $default;

        $extra = trim((string) Arr::get($over, 'extra_text', ''));
        if ($extra !== '') {
            $content = trim($content) . "\n\n" . $extra;
        }

        foreach ($attachments as &$att) {
            $id = (int) ($att['original_id'] ?? 0);
            $set = $photos[$id] ?? null;
            if ($set === null) continue;

            if (isset($kunye[$id])) {
                $att['kunye'] = implode("\n", $kunye[$id]);
            }
            if (array_key_exists('music', $set)) {
                $att['music_data'] = is_array($set['music']) && $set['music'] ? json_encode($set['music'], JSON_UNESCAPED_UNICODE) : null;
            }
            $exif = json_decode((string) ($att['exif_data'] ?? ''), true);
            $exif = is_array($exif) ? $exif : [];
            foreach (['make', 'model', 'lens', 'focal', 'aperture', 'exposure', 'iso'] as $k) {
                if (isset($set['exif'][$k]) && is_scalar($set['exif'][$k])) $exif[$k] = mb_substr(trim((string) $set['exif'][$k]), 0, 100);
            }
            if (array_key_exists('gps', $set)) {
                $gps = is_array($set['gps']) ? $set['gps'] : [];
                $ok = is_numeric($gps['lat'] ?? null) && is_numeric($gps['lon'] ?? null);
                $exif['lat'] = $ok ? (float) $gps['lat'] : null;
                $exif['lon'] = $ok ? (float) $gps['lon'] : null;
            }
            if (isset($set['exif']) || array_key_exists('gps', $set)) {
                $att['exif_data'] = json_encode($exif, JSON_UNESCAPED_UNICODE);
            }
        }
        unset($att);

        return [$content, $attachments];
    }

    /** Siteye özel imza; yoksa ortak seçim */
    protected function watermarkForNode(array $over, string $mode, mixed $id, array $map, mixed $custom): array
    {
        $wm = Arr::get($over, 'watermark');
        if (is_array($wm)) {
            $mode = (string) Arr::get($wm, 'mode', $mode);
            $id = Arr::get($wm, 'id');
            $custom = Arr::get($wm, 'custom');
            $map = [];
            foreach ((array) Arr::get($over, 'images', []) as $imgId => $set) {
                if ((int) $imgId > 0 && is_array($set) && is_string($set['wm'] ?? null) && $set['wm'] !== '') $map[(int) $imgId] = $set['wm'];
            }
        }

        return ['mode' => $mode, 'id' => $id, 'map' => $map, 'custom' => $custom];
    }

    /**
     * Seçilmeyen görsel etiketlerini (ve hemen ardından gelen künye bloğunu) içerikten çıkarır.
     * Desteklenen biçimler: [spotter-image ...](...[/spotter-image]), [ulasimarsiv-image ...],
     * [upl-image-preview ...] ve ![alt](url).
     */
    public static function removeImages(string $content, array $ids, array $urls): string
    {
        $matches = function (string $tag) use ($ids, $urls): bool {
            if ($ids && preg_match('/\bid=[\'"]?(\d+)/i', $tag, $m) && in_array((int) $m[1], $ids, true)) {
                return true;
            }
            foreach ($urls as $u) {
                if ($u !== '' && str_contains($tag, $u)) {
                    return true;
                }
            }
            return false;
        };
        $kunye = '(?:\s*\[framio-kunye[^\]]*\].*?\[\/framio-kunye\])?';

        $content = preg_replace_callback(
            '/\[(framio-image|spotter-image|ulasimarsiv-image|upl-image-preview)\b[^\]]*\](?:.*?\[\/\])?' . $kunye . '/is',
            fn ($m) => $matches($m[0]) ? '' : $m[0],
            $content
        );
        $content = preg_replace_callback(
            '/!\[[^\]]*\]\([^)]+\)' . $kunye . '/is',
            fn ($m) => $matches($m[0]) ? '' : $m[0],
            $content
        );

        return trim(preg_replace("/\n{3,}/", "\n\n", $content));
    }
}