<?php

namespace Framio\CustomHomepage\Api\Controller;

use Carbon\Carbon;
use Flarum\Discussion\DiscussionRepository;
use Flarum\Http\RequestUtil;
use Framio\CustomHomepage\Support\Explore;
use Illuminate\Support\Arr;
use Laminas\Diactoros\Response\JsonResponse;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * GET /api/framio/topic-months/{id} → konunun aylara bölünmüş hali (tartışma sayfasındaki zaman çizgisi).
 *
 * "photos": noktayı sürüklerken görünen önizleme, gönderi başına [küçük fotoğraf, "Firma | Plaka"] ya da null.
 *
 * Sıra ve görünürlük, çekirdeğin konu yanıtındaki gönderi listesiyle aynıdır: "from" o listedeki yerdir.
 */
class TopicMonthsController implements RequestHandlerInterface
{
    public function __construct(protected DiscussionRepository $discussions, protected Explore $explore)
    {
    }

    public function handle(ServerRequestInterface $request): ResponseInterface
    {
        $actor = RequestUtil::getActor($request);
        $discussion = $this->discussions->findOrFail((int) Arr::get($request->getQueryParams(), 'id'), $actor);
        $zone = $this->explore->now()->getTimezone();

        $months = [];
        $photos = [];
        $posts = $discussion->posts()->whereVisibleToInDiscussion($actor, $discussion)->orderBy('posts.number')->toBase()
            ->get(['posts.id', 'posts.type', 'posts.created_at', 'posts.content']);
        foreach ($posts as $i => $post) {
            $photos[] = $post->type === 'comment' ? $this->photo((string) $post->content) : null;
            $month = Carbon::parse($post->created_at, 'UTC')->setTimezone($zone)->format('Y-m');
            $last = array_key_last($months);
            // Birleştirilen konularda tarih geri gidebilir: ay yalnız ardışık gönderilerde sürer
            if ($last !== null && $months[$last]['month'] === $month) $months[$last]['n']++;
            else $months[] = ['month' => $month, 'from' => $i, 'n' => 1];
        }

        return new JsonResponse(['months' => $months, 'photos' => $photos]);
    }

    /** Mesajın ilk fotoğrafı; kayıtlı içerik s9e XML'idir (<SPOTTER-IMAGE alt="…" url="…"> ya da <IMG src="…">) */
    private function photo(string $xml): ?array
    {
        if (!preg_match('/<(?:[A-Z][A-Z0-9_-]*IMAGE\b[^>]*?\surl|IMG\b[^>]*?\ssrc)="([^"]+)"/', $xml, $m)) return null;
        $url = html_entity_decode($m[1], ENT_QUOTES | ENT_XML1);
        if (!preg_match('#^(https?:)?//|^/#', $url)) return null;

        // Künyenin ilk satırı: "Firma | Plaka"
        $line = preg_match('/<LI>(.*?)<\/LI>/s', $xml, $li) ? strip_tags(preg_replace('/<([se])>.*?<\/\1>/s', '', $li[1])) : '';
        $line = trim(preg_replace('/\s+/u', ' ', html_entity_decode($line, ENT_QUOTES | ENT_XML1)));

        return [$this->small($url), mb_strlen($line) <= 60 ? $line : ''];
    }

    /** Yaklaşık 20 KB'lık hali: görsel sunucusu ?w= ile, Flickr dosya adındaki harfle küçültür */
    private function small(string $url): string
    {
        if (preg_match('#^https://live\.staticflickr\.com/.+_[bchkz]\.jpg$#', $url)) return preg_replace('/_[bchkz]\.jpg$/', '_n.jpg', $url);
        if (preg_match('#^https://img\.spottersturkey\.com/#', $url)) return preg_replace('#/thumb_([^/]+)$#', '/$1', strtok($url, '?')) . '?w=480';

        return $url;
    }
}
