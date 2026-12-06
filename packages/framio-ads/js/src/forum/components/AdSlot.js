import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import { canShowAds, getSlotConfig, SLOT_DEFINITIONS } from '../utils/adHelpers';

export default class AdSlot extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.pushed = false;
    this.observer = null;
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.schedulePush(vnode.dom);
  }

  onremove(vnode) {
    super.onremove(vnode);
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }

  schedulePush(dom) {
    if (!dom || this.pushed) return;

    const ins = dom.querySelector('ins.adsbygoogle');
    if (!ins) return;

    const triggerPush = () => {
      if (this.pushed) return;
      this.pushed = true;
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch (e) {
        // AdSense script blocked or already initialized
      }
    };

    if (typeof window !== 'undefined' && 'IntersectionObserver' in window) {
      this.observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            if (this.observer) {
              this.observer.disconnect();
              this.observer = null;
            }
            triggerPush();
          }
        },
        { rootMargin: '250px 0px' }
      );
      this.observer.observe(dom);
    } else {
      triggerPush();
    }
  }

  view() {
    const { slotKey, discussion = null, className = '' } = this.attrs;

    if (!canShowAds(discussion)) {
      return null;
    }

    const cfg = getSlotConfig(slotKey);
    if (!cfg) {
      return null;
    }

    const def = SLOT_DEFINITIONS.find((s) => s.key === slotKey) || { format: 'auto', minHeight: 90 };
    const showLabel = Boolean(app.forum.attribute('framio-ads.show_label'));
    const pubIdRaw = (app.forum.attribute('framio-ads.publisher_id') || '').trim();
    const pubId = pubIdRaw && !pubIdRaw.startsWith('ca-') ? `ca-${pubIdRaw}` : pubIdRaw;

    const visibilityClass =
      cfg.device === 'desktop'
        ? 'FramioAd--desktopOnly'
        : cfg.device === 'mobile'
          ? 'FramioAd--mobileOnly'
          : '';

    const customHtml = (cfg.customHtml || '').trim();
    const adSlotId = (cfg.adSlot || '').trim();
    const minHeight = Number(cfg.minHeight) || def.minHeight;

    return (
      <div
        className={`FramioAd FramioAd--${slotKey} ${visibilityClass} ${className}`.trim()}
        style={{ '--framio-ad-min-height': `${minHeight}px` }}
        data-framio-slot={slotKey}
      >
        {showLabel && (
          <div className="FramioAd-label">
            {app.translator.trans('framio-ads.forum.ad_label')}
          </div>
        )}

        <div className="FramioAd-body">
          {customHtml ? (
            m.trust(customHtml)
          ) : pubId && adSlotId ? (
            <ins
              className="adsbygoogle"
              style={{ display: 'block' }}
              data-ad-client={pubId}
              data-ad-slot={adSlotId}
              data-ad-format={cfg.format || def.format || 'auto'}
              data-full-width-responsive="true"
            />
          ) : null}
        </div>
      </div>
    );
  }
}
