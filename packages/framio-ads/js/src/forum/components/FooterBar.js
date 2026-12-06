import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Link from 'flarum/common/components/Link';
import AdSlot from './AdSlot';

export default class FooterBar extends Component {
  view() {
    const footerEnabled = app.forum.attribute('framio-ads.footer_enabled');
    let links = [];

    try {
      links = JSON.parse(app.forum.attribute('framio-ads.footer_links_json') || '[]') || [];
    } catch (e) {
      links = [];
    }

    const copyright =
      (app.forum.attribute('framio-ads.footer_copyright') || '').trim() ||
      `© ${new Date().getFullYear()} ${app.forum.attribute('title') || ''}`;

    return (
      <div className="FramioFooter-wrap">
        <AdSlot slotKey="footer_above" />

        {footerEnabled && (
          <div className="FramioFooter">
            <div className="FramioFooter-inner container">
              {links.length > 0 && (
                <nav className="FramioFooter-links" aria-label="Yasal ve Bilgi Bağlantıları">
                  {links.map((item, idx) => {
                    if (!item || !item.url || !item.label) return null;
                    const isExternal = /^https?:\/\//i.test(item.url);
                    return isExternal ? (
                      <a key={idx} href={item.url} target="_blank" rel="noopener noreferrer" className="FramioFooter-link">
                        {item.label}
                      </a>
                    ) : (
                      <Link key={idx} href={item.url} className="FramioFooter-link">
                        {item.label}
                      </Link>
                    );
                  })}
                </nav>
              )}
              <div className="FramioFooter-copy">{copyright}</div>
            </div>
          </div>
        )}
      </div>
    );
  }
}
