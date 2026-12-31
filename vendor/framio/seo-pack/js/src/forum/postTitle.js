import app from 'flarum/forum/app';
import { extend } from 'flarum/common/extend';

/**
 * Gönderi DOM öğesinden veya HTML içeriğinden künye başlığını çıkarır.
 * Örn: "Efe Tur | 41 BFE 446 - Setra S 516 HD"
 */
function extractKunyeTitle(startNumber, discussion) {
  let root = null;

  if (typeof document !== 'undefined' && startNumber) {
    const item = document.querySelector(`.PostStream-item[data-number="${startNumber}"]`);
    if (item) {
      root = item.querySelector('.framio-kunye-card') || item.querySelector('.Post-body ul');
    }
  }

  if (!root && discussion && app.store) {
    const discId = discussion.id && discussion.id();
    const post = app.store.all('posts').find(
      (p) =>
        p &&
        typeof p.number === 'function' &&
        Number(p.number()) === Number(startNumber) &&
        p.discussion &&
        p.discussion() &&
        p.discussion().id() === discId
    );
    const html = post && typeof post.contentHtml === 'function' ? post.contentHtml() : '';
    if (html && typeof document !== 'undefined') {
      const div = document.createElement('div');
      div.innerHTML = html;
      root = div.querySelector('.framio-kunye-card') || div.querySelector('ul');
    }
  }

  if (!root) return null;

  const items = Array.from(root.querySelectorAll('li'))
    .map((li) => (li.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  if (items.length >= 2) return `${items[0]} - ${items[1]}`;
  if (items.length === 1) return items[0];

  const text = (root.textContent || '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 80) : null;
}

/**
 * Mesaj sayfasına (/d/X-slug/N) doğrudan gelindiğinde başlık, sunucunun verdiği mesaj başlığı (künye) olarak kalır.
 * Sayfa içinde kaydırıldıkça görünür gönderinin künyesi (yoksa konu başlığı) sekme başlığına yansıtılır.
 */
export default function postTitle() {
  const landing = window.location.pathname;
  const isLandingPost = /^\/d\/[^/]+\/\d+\/?$/.test(landing);
  let landingTitle = null;

  if (isLandingPost) {
    const meta = document.querySelector('meta[property="og:title"]');
    const site = app.forum && app.forum.attribute('title');
    // og:title sonunda site adı var; Flarum başlığa site adını kendisi ekler (çift olmasın)
    let title = meta && meta.getAttribute('content');
    if (title && site && title.endsWith(' | ' + site)) title = title.slice(0, -(' | ' + site).length);
    if (title) landingTitle = title;
  }

  let lastTitle = null;
  const applyTitle = (next) => {
    if (!next || next === lastTitle) return;
    lastTitle = next;
    app.setTitle(next);
  };

  extend('flarum/forum/components/DiscussionPage', 'show', function () {
    if (landingTitle && window.location.pathname.replace(/\/\d+\/?$/, '') === landing.replace(/\/\d+\/?$/, '')) {
      applyTitle(landingTitle);
    } else if (this.discussion && typeof this.discussion.title === 'function') {
      lastTitle = this.discussion.title();
    }
  });

  extend('flarum/forum/components/DiscussionPage', 'positionChanged', function (_result, startNumber) {
    const discussion = this.discussion;
    if (!discussion || !startNumber) return;

    const kunyeTitle = extractKunyeTitle(startNumber, discussion);
    if (kunyeTitle) {
      applyTitle(kunyeTitle);
    } else if (typeof discussion.title === 'function') {
      applyTitle(discussion.title());
    }
  });
}
