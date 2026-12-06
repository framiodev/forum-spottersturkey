import app from 'flarum/forum/app';
import { extend } from 'flarum/common/extend';
import IndexPage from 'flarum/forum/components/IndexPage';
import DiscussionList from 'flarum/forum/components/DiscussionList';
import DiscussionPage from 'flarum/forum/components/DiscussionPage';
import PostStream from 'flarum/forum/components/PostStream';
import AdSlot from './components/AdSlot';
import FooterBar from './components/FooterBar';
import { canShowAds, getSlotConfig } from './utils/adHelpers';

app.initializers.add('framio-ads', () => {
  // Boş duran #footer alanına FooterBar (yasal linkler + footer_above reklam slotu) bağla
  const mountFooter = () => {
    const footerEl = document.getElementById('footer') || document.querySelector('footer[role="contentinfo"]');
    if (!footerEl || footerEl.dataset.framioFooterMounted) return;
    footerEl.dataset.framioFooterMounted = '1';
    const mountNode = document.createElement('div');
    mountNode.className = 'FramioFooter-mount';
    footerEl.appendChild(mountNode);
    m.mount(mountNode, FooterBar);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountFooter);
  } else {
    setTimeout(mountFooter, 0);
  }
  // Diğer Framio eklentilerinin (örn. custom-homepage) doğrudan slot çağırabilmesi için global köprü
  window.FramioAds = {
    AdSlot,
    renderSlot: (slotKey, extraAttrs = {}) => m(AdSlot, { slotKey, ...extraAttrs }),
  };

  // 1. Tartışma Listesi (/all) — Üst Alan
  extend(IndexPage.prototype, 'viewItems', function (items) {
    if (!canShowAds() || !getSlotConfig('discussion_list_top')) return;
    items.add(
      'framio-ad-discussion-list-top',
      m(AdSlot, { slotKey: 'discussion_list_top' }),
      50
    );
  });

  // 2. Tartışma Listesi (/all) — Liste İçi (Her N Tartışmada Bir)
  extend(DiscussionList.prototype, 'view', function (vdom) {
    if (!canShowAds() || !getSlotConfig('discussion_list_infeed')) return;
    if (!vdom || !Array.isArray(vdom.children)) return;

    const ul = vdom.children.find((c) => c && c.tag === 'ul' && Array.isArray(c.children));
    if (!ul || ul.children.length < 2) return;

    const interval = Math.max(2, Number(app.forum.attribute('framio-ads.discussion_list_interval')) || 6);
    const nextChildren = [];

    ul.children.forEach((child, idx) => {
      nextChildren.push(child);
      if ((idx + 1) % interval === 0 && idx < ul.children.length - 1) {
        nextChildren.push(
          m(
            'li',
            {
              key: `framio-ad-list-${idx}`,
              className: 'FramioAd-listItem',
            },
            m(AdSlot, { slotKey: 'discussion_list_infeed' })
          )
        );
      }
    });

    ul.children = nextChildren;
  });

  // 3. Konu İçi (/d/*) — İlk Gönderi (OP) Altı & Gönderiler Arası
  extend(PostStream.prototype, 'view', function (vdom) {
    const discussion = this.attrs && this.attrs.discussion ? this.attrs.discussion : null;
    if (!canShowAds(discussion)) return;

    const hasAfterOp = Boolean(getSlotConfig('post_stream_after_op'));
    const hasInFeed = Boolean(getSlotConfig('post_stream_infeed'));
    if (!hasAfterOp && !hasInFeed) return;

    if (!vdom || !Array.isArray(vdom.children)) return;

    const interval = Math.max(2, Number(app.forum.attribute('framio-ads.post_stream_interval')) || 4);
    const nextChildren = [];
    let postCount = 0;

    vdom.children.forEach((child, idx) => {
      nextChildren.push(child);

      const isPostItem =
        child &&
        child.attrs &&
        typeof child.attrs.className === 'string' &&
        child.attrs.className.includes('PostStream-item');

      if (!isPostItem) return;

      postCount += 1;

      if (postCount === 1 && hasAfterOp) {
        nextChildren.push(
          m(
            'div',
            {
              key: 'framio-ad-after-op',
              className: 'PostStream-item FramioAd-postItem',
            },
            m(AdSlot, { slotKey: 'post_stream_after_op', discussion })
          )
        );
      } else if (postCount > 1 && hasInFeed && (postCount - 1) % interval === 0) {
        nextChildren.push(
          m(
            'div',
            {
              key: `framio-ad-post-${idx}`,
              className: 'PostStream-item FramioAd-postItem',
            },
            m(AdSlot, { slotKey: 'post_stream_infeed', discussion })
          )
        );
      }
    });

    vdom.children = nextChildren;
  });

  // 4. Konu İçi (/d/*) — Sağ Scrubber Altı
  extend(DiscussionPage.prototype, 'sidebarItems', function (items) {
    const discussion = this.discussion || null;
    if (!canShowAds(discussion) || !getSlotConfig('discussion_sidebar')) return;

    items.add(
      'framio-ad-discussion-sidebar',
      m(AdSlot, { slotKey: 'discussion_sidebar', discussion }),
      -100
    );
  });
});
