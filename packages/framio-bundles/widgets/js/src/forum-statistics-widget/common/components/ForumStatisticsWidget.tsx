import app from 'flarum/common/app';
import type Mithril from 'mithril';
import Widget, { WidgetAttrs } from '../../../forum-widgets-core/common/components/Widget';
import StatsView from './StatsView';
import { readConfig } from '../metrics';
import { isModern, statsSide } from '../../../modern/Side';

let liveStats: any = null;
let liveStatsAt = 0;
let liveStatsLoading = false;

function fetchLiveStats(force = false) {
  if (liveStatsLoading) return;
  if (!force && Date.now() - liveStatsAt < 15000) return;
  liveStatsLoading = true;
  app
    .request<any>({
      method: 'GET',
      url: app.forum.attribute('apiUrl') + '/framio-stats?_=' + Date.now(),
      errorHandler: () => {},
    } as any)
    .then((res) => {
      if (res && typeof res === 'object') {
        liveStats = res.data || res;
        liveStatsAt = Date.now();
        m.redraw();
      }
    })
    .catch(() => {})
    .then(() => {
      liveStatsLoading = false;
    });
}

/**
 * Forum İstatistikleri widget'ı. İlk açılışta forum verisindeki "framioStats" ile gelir,
 * ardından yeni mesajlarda, sekmeye dönüşte ve periyodik olarak arka planda tazelenir.
 */
export default class ForumStatisticsWidget extends Widget<WidgetAttrs> {
  timer: number | null = null;
  onRefresh: (() => void) | null = null;
  onVisible: (() => void) | null = null;

  oncreate(vnode: Mithril.VnodeDOM) {
    super.oncreate(vnode);
    fetchLiveStats(true);
    this.onRefresh = () => setTimeout(() => fetchLiveStats(true), 800);
    this.onVisible = () => {
      if (document.visibilityState === 'visible') fetchLiveStats(true);
    };
    window.addEventListener('framio:new-posts', this.onRefresh);
    window.addEventListener('framio:posted', this.onRefresh);
    document.addEventListener('visibilitychange', this.onVisible);
    this.timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') fetchLiveStats(true);
    }, 45000);
  }

  onremove(vnode: Mithril.VnodeDOM) {
    super.onremove(vnode);
    if (this.timer) window.clearInterval(this.timer);
    if (this.onRefresh) {
      window.removeEventListener('framio:new-posts', this.onRefresh);
      window.removeEventListener('framio:posted', this.onRefresh);
    }
    if (this.onVisible) {
      document.removeEventListener('visibilitychange', this.onVisible);
    }
  }

  config() {
    return readConfig(app.forum.attribute('framioStatsConfig'));
  }

  view(): Mithril.Children {
    return isModern() ? statsSide(liveStats || app.forum.attribute('framioStats'), this.config(), this.moreHref()) : super.view();
  }

  className(): string {
    const c = this.config();
    return 'Framio-ForumStatisticsWidget' + (c.showTitle ? '' : ' Framio-ForumStatisticsWidget--notitle');
  }

  icon(): string {
    return 'fas fa-chart-bar';
  }

  title(): string {
    return this.config().title || 'Forum İstatistikleri';
  }

  description(): string {
    return '';
  }

  moreHref(): string | null {
    if (!app.forum.attribute('framioCanViewStatsPage')) return null;
    try {
      return app.route('framio.stats');
    } catch (e) {
      return null;
    }
  }

  content(): Mithril.Children {
    // Çevrimiçi satırı için üyeler (Çevrimiçi Kullanıcılar modülünün forum verisinden)
    const forum: any = app.forum;
    const users = (typeof forum.onlineUsers === 'function' ? forum.onlineUsers() || [] : []).filter(Boolean);
    const onlineUsers = users.map((u: any) => ({ avatarUrl: u.avatarUrl(), displayName: u.displayName() }));

    return <StatsView stats={liveStats || app.forum.attribute('framioStats')} config={this.config()} onlineUsers={onlineUsers} moreHref={this.moreHref()} />;
  }
}
