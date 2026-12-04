<?php

namespace Framio\Blog\Service;

class ArticleFormatter
{
    /**
     * Generate a Turkish-friendly URL slug.
     */
    public static function slugify(string $text): string
    {
        $map = [
            'ç' => 'c', 'Ç' => 'c',
            'ğ' => 'g', 'Ğ' => 'g',
            'ı' => 'i', 'İ' => 'i',
            'ö' => 'o', 'Ö' => 'o',
            'ş' => 's', 'Ş' => 's',
            'ü' => 'u', 'Ü' => 'u',
        ];

        $text = strtr(trim($text), $map);
        $text = mb_strtolower($text, 'UTF-8');
        $text = preg_replace('/[^a-z0-9]+/', '-', $text) ?? '';
        $text = trim($text, '-');

        return $text !== '' ? $text : 'yazi-'.time();
    }

    /**
     * Estimate reading time in minutes (average 200 words/min).
     */
    public static function estimateReadingTime(string $markdown): int
    {
        $plain = strip_tags($markdown);
        $plain = preg_replace('/[#*_`>\[\]\(\)!:-]+/', ' ', $plain) ?? $plain;
        $words = preg_split('/\s+/u', trim($plain), -1, PREG_SPLIT_NO_EMPTY);
        $count = is_array($words) ? count($words) : 0;

        return max(1, (int) ceil($count / 200));
    }

    /**
     * Convert article Markdown (with news callouts, embeds, figures, tables) into safe HTML.
     */
    public static function toHtml(string $markdown): string
    {
        $text = str_replace(["\r\n", "\r"], "\n", trim($markdown));
        if ($text === '') {
            return '';
        }

        $lines = explode("\n", $text);
        $html = [];
        $i = 0;
        $n = count($lines);

        while ($i < $n) {
            $line = $lines[$i];
            $trimmed = trim($line);

            if ($trimmed === '') {
                $i++;
                continue;
            }

            // Callout block: :::info / :::warning / :::note ... :::
            if (preg_match('/^:::(info|warning|note|tip)\s*(.*)$/i', $trimmed, $m)) {
                $type = strtolower($m[1]);
                $title = trim($m[2]);
                $bodyLines = [];
                $i++;
                while ($i < $n && trim($lines[$i]) !== ':::') {
                    $bodyLines[] = $lines[$i];
                    $i++;
                }
                $i++; // skip closing :::
                $titleHtml = $title !== '' ? '<div class="FramioBlog-calloutTitle">'.self::inline($title).'</div>' : '';
                $bodyHtml = self::inline(implode("\n", $bodyLines));
                $bodyHtml = nl2br($bodyHtml);
                $html[] = '<div class="FramioBlog-callout FramioBlog-callout--'.$type.'">'.$titleHtml.'<div class="FramioBlog-calloutBody">'.$bodyHtml.'</div></div>';
                continue;
            }

            // Horizontal rule
            if (preg_match('/^(-{3,}|\*{3,}|_{3,})$/', $trimmed)) {
                $html[] = '<hr class="FramioBlog-hr" />';
                $i++;
                continue;
            }

            // Headings H1-H4
            if (preg_match('/^(#{1,4})\s+(.+)$/', $trimmed, $m)) {
                $level = strlen($m[1]);
                $content = trim($m[2]);
                $id = self::slugify($content);
                $tag = 'h'.max(2, min(4, $level));
                $html[] = '<'.$tag.' id="'.htmlspecialchars($id, ENT_QUOTES, 'UTF-8').'">'.self::inline($content).'</'.$tag.'>';
                $i++;
                continue;
            }

            // Standalone YouTube embed: @[youtube](URL_OR_ID) or bare YouTube URL
            if (preg_match('/^@\[youtube\]\(([^)]+)\)$/i', $trimmed, $m) || preg_match('/^https?:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{11})\S*$/i', $trimmed, $m)) {
                $videoId = self::extractYoutubeId($m[1]);
                if ($videoId !== null) {
                    $html[] = '<div class="FramioBlog-embed"><iframe src="https://www.youtube.com/embed/'.htmlspecialchars($videoId, ENT_QUOTES, 'UTF-8').'" title="YouTube video" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>';
                    $i++;
                    continue;
                }
            }

            // Standalone image with optional caption: ![alt](url "caption")
            if (preg_match('/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/', $trimmed, $m)) {
                $alt = htmlspecialchars($m[1], ENT_QUOTES, 'UTF-8');
                $src = self::sanitizeUrl($m[2]);
                $caption = isset($m[3]) ? trim($m[3]) : '';
                if ($src !== '') {
                    $capHtml = $caption !== '' ? '<figcaption>'.htmlspecialchars($caption, ENT_QUOTES, 'UTF-8').'</figcaption>' : '';
                    $html[] = '<figure class="FramioBlog-figure"><img src="'.$src.'" alt="'.$alt.'" loading="lazy" />'.$capHtml.'</figure>';
                    $i++;
                    continue;
                }
            }

            // Blockquote
            if (str_starts_with($trimmed, '>')) {
                $quoteLines = [];
                while ($i < $n && str_starts_with(trim($lines[$i]), '>')) {
                    $quoteLines[] = ltrim(preg_replace('/^>\s?/', '', trim($lines[$i])) ?? '');
                    $i++;
                }
                $html[] = '<blockquote class="FramioBlog-quote">'.nl2br(self::inline(implode("\n", $quoteLines))).'</blockquote>';
                continue;
            }

            // Unordered list
            if (preg_match('/^[-*+]\s+(.+)$/', $trimmed)) {
                $items = [];
                while ($i < $n && preg_match('/^[-*+]\s+(.+)$/', trim($lines[$i]), $m)) {
                    $items[] = '<li>'.self::inline($m[1]).'</li>';
                    $i++;
                }
                $html[] = '<ul>'.implode('', $items).'</ul>';
                continue;
            }

            // Ordered list
            if (preg_match('/^\d+\.\s+(.+)$/', $trimmed)) {
                $items = [];
                while ($i < $n && preg_match('/^\d+\.\s+(.+)$/', trim($lines[$i]), $m)) {
                    $items[] = '<li>'.self::inline($m[1]).'</li>';
                    $i++;
                }
                $html[] = '<ol>'.implode('', $items).'</ol>';
                continue;
            }

            // Markdown table
            if (str_contains($trimmed, '|') && $i + 1 < $n && preg_match('/^\|?[\s:-]+\|[\s|:-]+$/', trim($lines[$i + 1]))) {
                $headers = self::parseTableRow($trimmed);
                $i += 2; // skip header + separator
                $rows = [];
                while ($i < $n && str_contains(trim($lines[$i]), '|') && trim($lines[$i]) !== '') {
                    $rows[] = self::parseTableRow(trim($lines[$i]));
                    $i++;
                }
                $thead = '<thead><tr>'.implode('', array_map(fn ($h) => '<th>'.self::inline($h).'</th>', $headers)).'</tr></thead>';
                $tbody = '<tbody>'.implode('', array_map(
                    fn ($r) => '<tr>'.implode('', array_map(fn ($c) => '<td>'.self::inline($c).'</td>', $r)).'</tr>',
                    $rows
                )).'</tbody>';
                $html[] = '<div class="FramioBlog-tableWrap"><table>'.$thead.$tbody.'</table></div>';
                continue;
            }

            // Paragraph
            $paraLines = [];
            while ($i < $n) {
                $cur = trim($lines[$i]);
                if (
                    $cur === '' ||
                    str_starts_with($cur, '#') ||
                    str_starts_with($cur, '>') ||
                    str_starts_with($cur, ':::') ||
                    preg_match('/^[-*+]\s+/', $cur) ||
                    preg_match('/^\d+\.\s+/', $cur) ||
                    preg_match('/^(-{3,}|\*{3,}|_{3,})$/', $cur)
                ) {
                    break;
                }
                $paraLines[] = $cur;
                $i++;
            }
            $html[] = '<p>'.self::inline(implode(' ', $paraLines)).'</p>';
        }

        return implode("\n", $html);
    }

    private static function parseTableRow(string $line): array
    {
        $line = trim($line, '| ');

        return array_map('trim', explode('|', $line));
    }

    private static function extractYoutubeId(string $input): ?string
    {
        $input = trim($input);
        if (preg_match('/^[A-Za-z0-9_-]{11}$/', $input)) {
            return $input;
        }
        if (preg_match('/(?:v=|youtu\.be\/|embed\/)([A-Za-z0-9_-]{11})/', $input, $m)) {
            return $m[1];
        }

        return null;
    }

    private static function sanitizeUrl(string $url): string
    {
        $url = trim($url);
        if (str_starts_with($url, '/') || preg_match('/^https?:\/\//i', $url)) {
            return htmlspecialchars($url, ENT_QUOTES, 'UTF-8');
        }

        return '';
    }

    private static function inline(string $text): string
    {
        $escaped = htmlspecialchars($text, ENT_QUOTES, 'UTF-8');

        // Inline images
        $escaped = preg_replace_callback(
            '/!\[([^\]]*)\]\(([^)\s]+)\)/',
            function ($m) {
                $src = self::sanitizeUrl(html_entity_decode($m[2], ENT_QUOTES, 'UTF-8'));
                if ($src === '') {
                    return '';
                }

                return '<img src="'.$src.'" alt="'.$m[1].'" loading="lazy" />';
            },
            $escaped
        ) ?? $escaped;

        // Links
        $escaped = preg_replace_callback(
            '/\[([^\]]+)\]\(([^)\s]+)\)/',
            function ($m) {
                $href = self::sanitizeUrl(html_entity_decode($m[2], ENT_QUOTES, 'UTF-8'));
                if ($href === '') {
                    return $m[1];
                }
                $isExternal = str_starts_with($href, 'http');
                $attrs = $isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';

                return '<a href="'.$href.'"'.$attrs.'>'.$m[1].'</a>';
            },
            $escaped
        ) ?? $escaped;

        // Bold + Italic
        $escaped = preg_replace('/\*\*\*(.+?)\*\*\*/s', '<strong><em>$1</em></strong>', $escaped) ?? $escaped;
        $escaped = preg_replace('/\*\*(.+?)\*\*/s', '<strong>$1</strong>', $escaped) ?? $escaped;
        $escaped = preg_replace('/\*(.+?)\*/s', '<em>$1</em>', $escaped) ?? $escaped;
        $escaped = preg_replace('/`([^`]+)`/', '<code>$1</code>', $escaped) ?? $escaped;

        return $escaped;
    }
}
