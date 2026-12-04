import app from 'flarum/forum/app';
import Page, { IPageAttrs } from 'flarum/common/components/Page';
import Button from 'flarum/common/components/Button';
import Link from 'flarum/common/components/Link';
import type Mithril from 'mithril';
import { ARTICLE_TYPE_LABELS, BlogApi, BlogArticle, BlogCategory, formatTurkishDate } from '../api';

export default class NewsHomePage extends Page<IPageAttrs> {
  categories: BlogCategory[] = [];
  featured: BlogArticle[] = [];
  breaking: BlogArticle[] = [];
  articles: BlogArticle[] = [];
  popular: BlogArticle[] = [];

  selectedCategory = '';
  selectedType = '';
  searchQuery = '';
  loading = true;
  loadingMore = false;
  hasMore = false;
  offset = 0;

  oninit(vnode: Mithril.Vnode<IPageAttrs, this>) {
    super.oninit(vnode);
    this.bodyClass = 'FramioBlogPage';
    this.selectedCategory = m.route.param('category') || '';

    const blogTitle = (app.forum.attribute('framioBlogTitle') as string) || 'Haberler & Blog';
    app.setTitle(blogTitle);

    this.loadInitial();
  }

  loadInitial() {
    this.loading = true;
    this.offset = 0;

    Promise.all([
      BlogApi.listCategories(),
      !this.selectedCategory ? BlogApi.listArticles({ featured: true, limit: 4 }) : Promise.resolve({ data: [], meta: { total: 0, limit: 4, offset: 0, hasMore: false } }),
      !this.selectedCategory ? BlogApi.listArticles({ breaking: true, limit: 5 }) : Promise.resolve({ data: [], meta: { total: 0, limit: 5, offset: 0, hasMore: false } }),
      BlogApi.listArticles({
        category: this.selectedCategory || undefined,
        type: this.selectedType || undefined,
        q: this.searchQuery || undefined,
        limit: 12,
        offset: 0,
      }),
      BlogApi.listArticles({ sort: 'popular', limit: 5 }),
    ])
      .then(([catsRes, featRes, breakRes, listRes, popRes]) => {
        this.categories = catsRes.data || [];
        this.featured = featRes.data || [];
        this.breaking = breakRes.data || [];
        this.articles = listRes.data || [];
        this.hasMore = !!listRes.meta?.hasMore;
        this.offset = this.articles.length;
        this.popular = popRes.data || [];
      })
      .finally(() => {
        this.loading = false;
        m.redraw();
      });
  }

  loadMore() {
    if (this.loadingMore || !this.hasMore) return;
    this.loadingMore = true;

    BlogApi.listArticles({
      category: this.selectedCategory || undefined,
      type: this.selectedType || undefined,
      q: this.searchQuery || undefined,
      limit: 12,
      offset: this.offset,
    })
      .then((res) => {
        this.articles = [...this.articles, ...(res.data || [])];
        this.hasMore = !!res.meta?.hasMore;
        this.offset = this.articles.length;
      })
      .finally(() => {
        this.loadingMore = false;
        m.redraw();
      });
  }

  view() {
    const blogTitle = (app.forum.attribute('framioBlogTitle') as string) || 'Haberler & Blog';
    const blogDesc = (app.forum.attribute('framioBlogDescription') as string) || '';
    const defaultImg = (app.forum.attribute('framioBlogDefaultImage') as string) || '';
    const canWrite = !!app.forum.attribute('canWriteBlog');
    const activeCat = this.categories.find((c) => c.slug === this.selectedCategory);

    return (
      <div className="FramioBlog-page">
        {/* Top Masthead */}
        <header className="FramioBlog-masthead">
          <div className="container">
            <div className="FramioBlog-mastheadInner">
              <div>
                <h1 className="FramioBlog-mastheadTitle">
                  {activeCat ? activeCat.name : blogTitle}
                </h1>
                <p className="FramioBlog-mastheadDesc">
                  {activeCat?.description || blogDesc}
                </p>
              </div>
              <div className="FramioBlog-mastheadActions">
                {canWrite && (
                  <Link href="/blog/compose" className="Button Button--primary">
                    <i className="fas fa-pen-nib" /> Yeni Yazı Yaz
                  </Link>
                )}
                <a href="/blog/rss.xml" target="_blank" rel="noopener noreferrer" className="Button">
                  <i className="fas fa-rss" /> RSS
                </a>
              </div>
            </div>

            {/* Category Bar */}
            <nav className="FramioBlog-catBar">
              <Link href="/blog" className={`FramioBlog-catPill ${!this.selectedCategory ? 'is-active' : ''}`}>
                Tümü
              </Link>
              {this.categories.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/blog/category/${cat.slug}`}
                  className={`FramioBlog-catPill ${this.selectedCategory === cat.slug ? 'is-active' : ''}`}
                  style={this.selectedCategory === cat.slug ? { backgroundColor: cat.color, borderColor: cat.color } : undefined}
                >
                  {cat.icon && <i className={cat.icon} />} {cat.name}
                  {typeof cat.articleCount === 'number' && <span className="FramioBlog-catCount">{cat.articleCount}</span>}
                </Link>
              ))}
            </nav>
          </div>
        </header>

        <div className="container FramioBlog-container">
          {/* Breaking News Strip */}
          {!this.selectedCategory && this.breaking.length > 0 && (
            <div className="FramioBlog-breaking">
              <span className="FramioBlog-breakingLabel">
                <i className="fas fa-bolt" /> SON DAKİKA
              </span>
              <div className="FramioBlog-breakingList">
                {this.breaking.map((item) => (
                  <Link key={item.id} href={`/blog/${item.slug}`} className="FramioBlog-breakingItem">
                    {item.title}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Featured Hero Grid */}
          {!this.selectedCategory && this.featured.length > 0 && (
            <section className="FramioBlog-heroGrid">
              {this.featured.map((art, idx) => (
                <Link
                  key={art.id}
                  href={`/blog/${art.slug}`}
                  className={`FramioBlog-heroCard ${idx === 0 ? 'FramioBlog-heroCard--main' : ''}`}
                  style={{
                    backgroundImage: `url(${art.featuredImage || defaultImg})`,
                  }}
                >
                  <div className="FramioBlog-heroOverlay">
                    <div className="FramioBlog-heroMeta">
                      {art.category && (
                        <span className="FramioBlog-catBadge" style={{ backgroundColor: art.category.color }}>
                          {art.category.name}
                        </span>
                      )}
                      <span className="FramioBlog-typeBadge">
                        {ARTICLE_TYPE_LABELS[art.articleType] || art.articleType}
                      </span>
                    </div>
                    <h2 className="FramioBlog-heroTitle">{art.title}</h2>
                    {idx === 0 && art.summary && <p className="FramioBlog-heroSummary">{art.summary}</p>}
                    <div className="FramioBlog-heroFooter">
                      <span>{art.author?.displayName}</span>
                      <span>•</span>
                      <span>{art.readingTimeMinutes} dk okuma</span>
                    </div>
                  </div>
                </Link>
              ))}
            </section>
          )}

          {/* Filter & Search Bar */}
          <div className="FramioBlog-toolbar">
            <div className="FramioBlog-typeTabs">
              <button
                type="button"
                className={`FramioBlog-typeTab ${this.selectedType === '' ? 'is-active' : ''}`}
                onclick={() => {
                  this.selectedType = '';
                  this.loadInitial();
                }}
              >
                Tümü
              </button>
              {Object.entries(ARTICLE_TYPE_LABELS).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`FramioBlog-typeTab ${this.selectedType === key ? 'is-active' : ''}`}
                  onclick={() => {
                    this.selectedType = key;
                    this.loadInitial();
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <form
              className="FramioBlog-search"
              onsubmit={(e: Event) => {
                e.preventDefault();
                this.loadInitial();
              }}
            >
              <input
                type="search"
                className="FormControl"
                placeholder="Haber veya makale ara..."
                value={this.searchQuery}
                oninput={(e: InputEvent) => {
                  this.searchQuery = (e.target as HTMLInputElement).value;
                }}
              />
              <Button type="submit" className="Button">
                <i className="fas fa-search" />
              </Button>
            </form>
          </div>

          {/* Main + Sidebar */}
          <div className="FramioBlog-layout">
            <main className="FramioBlog-main">
              {this.loading ? (
                <div className="FramioBlog-loading">Yazılar yükleniyor...</div>
              ) : this.articles.length === 0 ? (
                <div className="FramioBlog-emptyState">
                  <i className="far fa-newspaper" />
                  <p>Bu kriterlerde henüz yayınlanmış bir içerik bulunmuyor.</p>
                </div>
              ) : (
                <div className="FramioBlog-cardGrid">
                  {this.articles.map((art) => (
                    <article className="FramioBlog-card" key={art.id}>
                      <Link href={`/blog/${art.slug}`} className="FramioBlog-cardThumb">
                        {art.featuredImage || defaultImg ? (
                          <img src={art.featuredImage || defaultImg} alt={art.featuredImageAlt || art.title} loading="lazy" />
                        ) : (
                          <div className="FramioBlog-cardThumbPlaceholder">
                            <i className="far fa-newspaper" />
                          </div>
                        )}
                        {art.category && (
                          <span className="FramioBlog-catBadge FramioBlog-catBadge--float" style={{ backgroundColor: art.category.color }}>
                            {art.category.name}
                          </span>
                        )}
                      </Link>
                      <div className="FramioBlog-cardBody">
                        <div className="FramioBlog-cardMeta">
                          <span>{ARTICLE_TYPE_LABELS[art.articleType] || art.articleType}</span>
                          <span>•</span>
                          <span>{art.readingTimeMinutes} dk</span>
                          <span>•</span>
                          <span>{formatTurkishDate(art.publishedAt || art.createdAt)}</span>
                        </div>
                        <h3 className="FramioBlog-cardTitle">
                          <Link href={`/blog/${art.slug}`}>{art.title}</Link>
                        </h3>
                        {art.summary && <p className="FramioBlog-cardSummary">{art.summary}</p>}
                        <div className="FramioBlog-cardAuthor">
                          <span>{art.author?.displayName || 'Editör'}</span>
                          <span>
                            <i className="far fa-eye" /> {art.viewsCount}
                          </span>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {this.hasMore && (
                <div className="FramioBlog-loadMore">
                  <Button className="Button Button--primary" loading={this.loadingMore} onclick={() => this.loadMore()}>
                    Daha Fazla Yazı Yükle
                  </Button>
                </div>
              )}
            </main>

            <aside className="FramioBlog-sidebar">
              <div className="FramioBlog-widget">
                <h4 className="FramioBlog-widgetTitle">
                  <i className="fas fa-fire" /> Çok Okunanlar
                </h4>
                <ol className="FramioBlog-popularList">
                  {this.popular.map((p) => (
                    <li key={p.id}>
                      <Link href={`/blog/${p.slug}`}>
                        <span className="FramioBlog-popularTitle">{p.title}</span>
                        <span className="FramioBlog-popularMeta">
                          <i className="far fa-eye" /> {p.viewsCount} • {p.readingTimeMinutes} dk
                        </span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>
            </aside>
          </div>
        </div>
      </div>
    );
  }
}
