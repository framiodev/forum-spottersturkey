<?php

/*
 * This file is part of fof/pwa
 *
 * Copyright (c) 2021 Alexander Skvortsov.
 * Copyright (c) 2025 FriendsOfFlarum
 *
 * For detailed copyright and license information, please view the
 * LICENSE file that was distributed with this source code.
 */

namespace Framio\PWA;

use Flarum\Discussion\Discussion;
use Flarum\Http\UrlGenerator;
use Flarum\Locale\TranslatorInterface;
use Flarum\Notification\Blueprint\BlueprintInterface;
use Flarum\Notification\MailableInterface;
use Flarum\Post\CommentPost;
use Flarum\Post\Post;
use Flarum\User\User;
use ReflectionClass;

class NotificationBuilder
{
    const array SUPPORTED_NON_EMAIL_BLUEPRINTS = [
        "Flarum\Likes\Notification\PostLikedBlueprint",
        "Flarum\Notification\DiscussionRenamedBlueprint",
    ];

    public function __construct(protected TranslatorInterface $translator, protected UrlGenerator $url)
    {
    }

    public function supports(string $blueprintClass): bool
    {
        return (new ReflectionClass($blueprintClass))->implementsInterface(MailableInterface::class)
            || in_array($blueprintClass, self::SUPPORTED_NON_EMAIL_BLUEPRINTS);
    }

    public function build(BlueprintInterface $blueprint): NotificationMessage
    {
        return new NotificationMessage(
            $this->cleanText($this->getTitle($blueprint), 120),
            $this->cleanText($this->getBody($blueprint), 180),
            $this->getUrl($blueprint),
        );
    }

    protected function cleanText(string $html, int $maxLength = 180): string
    {
        if ($html === '') {
            return '';
        }

        // Remove script/style blocks and replace block tags with spaces before stripping
        $text = preg_replace('/<(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/i', ' ', $html) ?? $html;
        $text = strip_tags($text);
        $text = html_entity_decode($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $text = preg_replace('/\s+/u', ' ', $text) ?? $text;
        $text = trim($text);

        if ($maxLength > 0 && mb_strlen($text, 'UTF-8') > $maxLength) {
            return rtrim(mb_substr($text, 0, $maxLength - 1, 'UTF-8')) . '…';
        }

        return $text;
    }

    protected function getTitle(BlueprintInterface $blueprint): string
    {
        if ($blueprint instanceof MailableInterface) {
            return $blueprint->getEmailSubject($this->translator);
        } elseif (in_array(get_class($blueprint), self::SUPPORTED_NON_EMAIL_BLUEPRINTS)) {
            $fromUser = $blueprint->getFromUser();
            $username = $fromUser ? $fromUser->getDisplayNameAttribute() : '';

            if ($blueprint->getType() == 'postLiked') {
                return $this->translator->trans(
                    'flarum-likes.forum.notifications.post_liked_text',
                    ['username' => $username]
                );
            }

            if ($blueprint->getType() == 'discussionRenamed') {
                return $this->translator->trans(
                    'core.forum.notifications.discussion_renamed_text',
                    ['username' => $username]
                );
            }
        }

        return '';
    }

    protected function getBody(BlueprintInterface $blueprint): string
    {
        // If the blueprint provides the post that triggered the notification, use its content instead of falling back to the discussion content.
        $properties = get_object_vars($blueprint);
        // `reply` is the new reply, while `post` may be the referenced post.
        $triggerPost = $properties['reply'] ?? $properties['post'] ?? null;
        if ($triggerPost instanceof CommentPost) {
            return $triggerPost->formatContent();
        }

        $subject = $blueprint->getSubject();

        if ($subject instanceof Discussion) {
            return $this->getRelevantPostContent($subject);
        }

        if ($subject instanceof CommentPost) {
            return $subject->formatContent();
        }

        return '';
    }

    protected function getRelevantPostContent(Discussion $discussion): string
    {
        $relevantPost = $discussion->mostRelevantPost
            ?: $discussion->firstPost
            ?: $discussion->comments()->first();

        return $relevantPost instanceof CommentPost
            ? $relevantPost->formatContent()
            : '';
    }

    protected function getUrl(BlueprintInterface $blueprint): string
    {
        $link = $this->url->to('forum')->base();

        $subject = $blueprint->getSubject();

        switch ($blueprint::getSubjectModel()) {
            case User::class:
                /** @var User $subject */
                return $this->url->to('forum')->route('user', ['username' => $subject->display_name]);

            case Discussion::class:
                /** @var Discussion $subject */
                return $this->url->to('forum')->route('discussion', ['id' => $subject->id]);

            case Post::class:
                /** @var Post $subject */
                return $this->url->to('forum')->route(
                    'discussion',
                    ['id' => $subject->discussion_id, 'near' => $subject->number]
                );

            default:
                return $this->url->to('forum')->base();
        }
    }
}
