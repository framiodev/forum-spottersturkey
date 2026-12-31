<?php

namespace Framio\NetworkCrosspost\Services;

/**
 * Gönderi içeriğini aktarma penceresi için parçalara ayırır ve hedef siteye özel
 * künye / fotoğraf sırası değişikliklerini içeriğe işler.
 *
 * Forumdaki düzen: bir ya da daha çok görsel etiketi, hemen altında o görsellerin künyesi
 * ([framio-kunye]…[/framio-kunye] ya da kalın madde listesi).
 */
class PostComposer
{
    private const IMAGE = '(?:\[(?:framio-image|spotter-image|ulasimarsiv-image|upl-image-preview)\b[^\]]*\](?:\s*\[\/(?:framio-image|spotter-image|ulasimarsiv-image|upl-image-preview)\])?|!\[[^\]]*\]\([^)\s]+\))';
    private const KUNYE = '(?:\[framio-kunye[^\]]*\].*?\[\/framio-kunye\]|(?:[ \t]*[-*•][ \t]+\*\*[^\n]+\*\*[ \t]*(?:\n|$)){1,6})';

    private static function groupPattern(): string
    {
        return '/(?<imgs>' . self::IMAGE . '(?:\s*' . self::IMAGE . ')*)(?:\s*?\n\s*?(?<kunye>' . self::KUNYE . '))?/isu';
    }

    /** @return string[] */
    private static function imagesIn(string $text): array
    {
        preg_match_all('/' . self::IMAGE . '/isu', $text, $m);

        return $m[0];
    }

    public static function imageId(string $tag): int
    {
        return preg_match('/\bid=[\'"]?(\d+)/i', $tag, $m) ? (int) $m[1] : 0;
    }

    public static function imageUrl(string $tag): string
    {
        if (preg_match('/^!\[[^\]]*\]\(([^)\s]+)\)$/', $tag, $m)) {
            return $m[1];
        }

        return preg_match('/\burl=["\']([^"\']+)["\']/i', $tag, $m) || preg_match('/\burl=([^\s\]]+)/i', $tag, $m) ? $m[1] : '';
    }

    /** Künye bloğunun sade satırları @return string[] */
    public static function kunyeLines(string $block): array
    {
        $inner = preg_replace('/^\s*\[framio-kunye[^\]]*\]|\[\/framio-kunye\]\s*$/i', '', $block);
        $lines = array_map(
            fn ($l) => trim(preg_replace('/^\*\*(.*)\*\*$/u', '$1', trim(preg_replace('/^\s*[-*•]\s+/u', '', $l)))),
            explode("\n", (string) $inner)
        );

        return array_values(array_filter($lines, fn ($l) => $l !== ''));
    }

    /**
     * @return array<int, array{type: string, text?: string, images?: array, kunye?: string[]}>
     */
    public static function parts(string $content): array
    {
        $parts = [];
        $offset = 0;
        $text = function (string $raw) use (&$parts) {
            $clean = self::plain($raw);
            if ($clean !== '') {
                $parts[] = ['type' => 'text', 'text' => $clean];
            }
        };

        if (preg_match_all(self::groupPattern(), $content, $found, PREG_SET_ORDER | PREG_OFFSET_CAPTURE)) {
            foreach ($found as $m) {
                $text(substr($content, $offset, $m[0][1] - $offset));
                $parts[] = [
                    'type' => 'photos',
                    'images' => array_map(fn ($t) => ['id' => self::imageId($t), 'url' => self::imageUrl($t)], self::imagesIn($m['imgs'][0])),
                    'kunye' => self::kunyeLines($m['kunye'][0] ?? ''),
                ];
                $offset = $m[0][1] + strlen($m[0][0]);
            }
        }
        $text(substr($content, $offset));

        return $parts;
    }

    /** Önizlemede gösterilecek sade metin */
    private static function plain(string $raw): string
    {
        $raw = preg_replace('/\[\/?[a-z*][^\]]*\](?!\()/iu', '', $raw);
        $raw = preg_replace('/\[([^\]]+)\]\([^)]*\)/u', '$1', $raw);
        $raw = preg_replace('/^[ \t]*(?:>+|#{1,6})[ \t]?/mu', '', $raw);
        $raw = preg_replace('/(\*\*|__|~~|`)/u', '', $raw);

        return trim(preg_replace("/\n{3,}/", "\n\n", $raw));
    }

    /** Pencereden gelen künye satırları: tek satırlık sade metne indirilir @return string[] */
    public static function cleanLines(mixed $lines): array
    {
        $out = [];
        foreach (is_array($lines) ? $lines : [] as $line) {
            if (!is_string($line)) {
                continue;
            }
            $line = trim(preg_replace('/\s+/u', ' ', str_replace(['**', '[', ']'], ['', '(', ')'], $line)));
            if ($line !== '') {
                $out[] = mb_substr($line, 0, 200);
            }
        }

        return array_slice($out, 0, 6);
    }

    /**
     * Fotoğraf başına künyeleri içeriğe yazar.
     *
     * @param array<int, string[]> $overrides görsel kimliği => künye satırları
     */
    public static function withKunye(string $content, array $overrides): string
    {
        if (!$overrides) {
            return $content;
        }

        return preg_replace_callback(self::groupPattern(), function ($m) use ($overrides) {
            $tags = self::imagesIn($m['imgs']);
            if (!array_filter($tags, fn ($t) => isset($overrides[self::imageId($t)]))) {
                return $m[0];
            }

            $block = $m['kunye'] ?? '';
            $original = self::kunyeLines($block);
            $perPhoto = [];
            foreach ($tags as $t) {
                $id = self::imageId($t);
                $lines = $overrides[$id] ?? $original;
                $perPhoto[] = [isset($overrides[$id]) ? self::withAlt($t, $lines) : $t, $lines];
            }

            // Hepsi aynıysa tek künye altta kalır, değilse her fotoğraf kendi künyesini alır
            if (count(array_unique(array_map(fn ($p) => implode("\n", $p[1]), $perPhoto))) === 1) {
                return implode("\n", array_column($perPhoto, 0)) . "\n\n" . self::block($perPhoto[0][1], $block) . "\n";
            }

            return implode("\n\n", array_map(fn ($p) => trim($p[0] . "\n\n" . self::block($p[1], $block)), $perPhoto)) . "\n";
        }, $content) ?? $content;
    }

    /** Aynı künyeyi paylaşan fotoğrafları verilen sıraya dizer @param int[] $order */
    public static function reorder(string $content, array $order): string
    {
        $rank = array_flip(array_values($order));

        return preg_replace_callback(self::groupPattern(), function ($m) use ($rank) {
            $tags = self::imagesIn($m['imgs']);
            if (count($tags) < 2) {
                return $m[0];
            }
            $sorted = $tags;
            usort($sorted, fn ($a, $b) => ($rank[self::imageId($a)] ?? PHP_INT_MAX) <=> ($rank[self::imageId($b)] ?? PHP_INT_MAX));

            return $sorted === $tags ? $m[0] : implode("\n", $sorted) . substr($m[0], strlen($m['imgs']));
        }, $content) ?? $content;
    }

    private static function block(array $lines, string $original): string
    {
        if (!$lines) {
            return '';
        }
        $list = implode("\n", array_map(fn ($l) => '- **' . $l . '**', $lines));

        return preg_match('/^\s*(\[framio-kunye[^\]]*\])/i', $original, $m) ? $m[1] . "\n" . $list . "\n[/framio-kunye]" : $list;
    }

    /** Görselin alt metni künyenin ilk iki satırından üretilir */
    private static function withAlt(string $tag, array $lines): string
    {
        if (!$lines) {
            return $tag;
        }
        $alt = str_replace(['"', '\\', '$'], ["'", '', ''], implode(' - ', array_slice($lines, 0, 2)));

        return preg_replace('/\balt=(["\']).*?\1(?=\s|\])/iu', 'alt="' . $alt . '"', $tag, 1);
    }
}
