import app from 'flarum/forum/app';
import Page from 'flarum/common/components/Page';
import Link from 'flarum/common/components/Link';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import Button from 'flarum/common/components/Button';
import HubLightbox from './HubLightbox';
import showcaseWelcome, { localPath } from '../utils/showcase';

// Galeri'de aynı adla filtresi olan türler
const GALLERY_FILTER = { brand: 'marka', city: 'sehir', year: 'yil' };

/**
 * /arac/:type/:slug — marka / model / firma / plaka / şehir / yıl derleme sayfası.
 * İlk açılışta veriyi sunucunun gömdüğü app.data.framioHub'dan alır
 * (ek istek yok); SPA içinde gezinince API'den çeker.
 */
export default class HubPage extends Page {
  oninit(vnode) {
    super.oninit(vnode);

    this.items = [];
    this.data = null;
    this.loading = true;

    const type = m.route.param('type');
    const slug = m.route.param('slug');
    const preloaded = app.data.framioHub;

    if (preloaded && preloaded.slug === slug && preloaded.url.endsWith('/' + type + '/' + slug)) {
      delete app.data.framioHub;
      this.apply(preloaded);
    } else {
      this.load(type, slug, 1);
    }
  }

  load(type, slug, page) {
    this.loading = true;
    app
      .request({
        method: 'GET',
        url: app.forum.attribute('apiUrl') + '/seo/hubs',
        params: { type, slug, page },
      })
      .then((res) => this.apply(res.data))
      .catch(() => {
        this.loading = false;
        this.notFound = true;
        m.redraw();
      });
  }

  apply(data) {
    this.data = data;
    this.items = data.page > 1 && this.items.length ? this.items.concat(data.items) : data.items;
    this.loading = false;
    app.setTitle(data.title);
    app.setTitleCount(0);
    m.redraw();
  }

  path(url) {
    const base = app.forum.attribute('baseUrl');
    return url.indexOf(base) === 0 ? url.substr(base.length) || '/' : url;
  }

  loadMore() {
    const d = this.data;
    this.load(d.path || ({ brand: 'marka', company: 'firma', plate: 'plaka', city: 'sehir', year: 'yil', place: 'yer', route: 'hat' }[d.type] || 'model'), d.slug, d.page + 1);
  }

  /** Yeni tasarım: Galeri'nin karşılama alanı ve fotoğraf duvarı */
  showcase(Welcome) {
    const d = this.data;
    const number = (n) => Number(n).toLocaleString('tr-TR');
    if (!d) {
      return <div className="FramioHub IndexPage">{this.notFound ? <h2 className="FramioHub-body">Sayfa bulunamadı</h2> : <LoadingIndicator />}</div>;
    }

    return (
      <div className="FramioHub IndexPage">
        <Welcome
          page={{
            slug: '@' + d.type + '/' + d.slug,
            title: d.name,
            text: number(d.photos || d.total) + ' fotoğraf, ' + number(d.total) + ' paylaşım',
            parent: { title: d.typeLabel, href: app.route('framio-seo.hubs') + '#' + d.path },
          }}
        />
        <div className="Showcase FramioHub-body">
          <header className="Home-head">
            <h2>Fotoğraflar</h2>
            {GALLERY_FILTER[d.type] ? <Link href={app.route('index', { sort: 'gallery', [GALLERY_FILTER[d.type]]: d.slug })}>Galeri'de filtrele</Link> : null}
          </header>
          <div className="Showcase-Grid">
            {this.items.map((it, i) => (
              <a
                className="Showcase-Card"
                key={it.postId}
                href={it.url}
                title={it.title}
                onclick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                  e.preventDefault();
                  this.lightbox = i;
                }}
              >
                {it.image ? <img src={it.image.replace(/([?&]w=)\d+/, '$1640')} alt={it.alt || it.title} loading="lazy" decoding="async" /> : null}
                {it.count > 1 ? (
                  <span className="Showcase-Count" title={it.count + ' fotoğraf'}>
                    <i className="icon fas fa-clone" aria-hidden="true"></i> {it.count}
                  </span>
                ) : null}
                <span className="Showcase-Caption">
                  <strong>{it.title}</strong>
                  <span>{it.author}</span>
                </span>
              </a>
            ))}
          </div>
          {d.page < d.pages ? (
            <button type="button" className="Home-more" disabled={this.loading} onclick={() => this.loadMore()}>
              {this.loading ? 'Yükleniyor…' : 'Daha fazla fotoğraf'}
            </button>
          ) : null}
          {d.related && d.related.length ? (
            <section>
              <header className="Home-head">
                <h2>{d.name} ile birlikte</h2>
              </header>
              <ul className="FramioHub-list">
                {d.related.map((r) => (
                  <li>
                    <Link href={localPath(r.url)}>
                      <span>{r.name}</span> <small>{number(r.posts)}</small>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
        {this.lightbox !== undefined && this.lightbox !== null ? (
          <HubLightbox items={this.items} index={this.lightbox} onclose={() => { this.lightbox = null; }} />
        ) : null}
      </div>
    );
  }

  view() {
    const Welcome = showcaseWelcome();
    if (Welcome) return this.showcase(Welcome);

    const d = this.data;

    if (this.notFound) {
      return <div className="FramioHubPage container"><h2>Sayfa bulunamadı</h2></div>;
    }

    return (
      <div className="FramioHubPage container">
        {!d ? (
          <LoadingIndicator />
        ) : (
          <div>
            <nav className="FramioHubPage-crumbs">
              <Link href={app.route('framio-seo.hubs')}>Araçlar</Link> › {d.typeLabel}
            </nav>
            <h1 className="FramioHubPage-title">{d.title}</h1>
            <p className="FramioHubPage-meta">{d.photos || d.total} fotoğraf</p>

            <div className="FramioHubPage-grid">
              {this.items.map((it, i) => (
                <a
                  className="FramioHubPage-card"
                  href={it.url}
                  target="_blank"
                  rel="noopener"
                  onclick={(e) => {
                    // Normal tıklama: lightbox; Ctrl/orta tık: yeni sekmede mesaj
                    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
                    e.preventDefault();
                    this.lightbox = i;
                  }}
                >
                  {it.image ? <img src={it.image} alt={it.alt || it.title} loading="lazy" /> : null}
                  <span className="FramioHubPage-cardTitle">{it.title}{it.count > 1 ? <span className="FramioHubPage-count"> · {it.count} fotoğraf</span> : null}</span>
                  <span className="FramioHubPage-cardMeta">
                    {it.discussion}
                    {it.author ? ' · ' + it.author : ''}
                  </span>
                </a>
              ))}
            </div>

            {d.page < d.pages ? (
              <div className="FramioHubPage-more">
                <Button className="Button" loading={this.loading} onclick={() => this.loadMore()}>
                  Daha fazla göster
                </Button>
              </div>
            ) : null}

            {d.related && d.related.length ? (
              <div className="FramioHubPage-related">
                <h3>İlgili</h3>
                <ul>
                  {d.related.map((r) => (
                    <li>
                      <Link href={this.path(r.url)}>{r.name}</Link> <span>({r.posts})</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
        {this.lightbox !== undefined && this.lightbox !== null ? (
          <HubLightbox items={this.items} index={this.lightbox} onclose={() => { this.lightbox = null; }} />
        ) : null}
      </div>
    );
  }
}
