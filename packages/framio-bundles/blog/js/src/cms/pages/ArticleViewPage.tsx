import app from 'flarum/forum/app';
import Page, { IPageAttrs } from 'flarum/common/components/Page';
import Link from 'flarum/common/components/Link';
import type Mithril from 'mithril';
import { ARTICLE_TYPE_LABELS, BlogApi, BlogArticle, STATUS_LABELS, formatTurkishDate } from '../api';
import CommentsSection from '../components/CommentsSection';

export default class ArticleViewPage extends Page<IPageAttrs> {
  article: BlogArticle | null = null;
  related: BlogArticle[] = [];
  loading = true;
  notFound = false;
  copied = false;

  oninit(vnode: Mithril.Vnode<IPageAttrs, this>) {
    super.oninit(vnode);
    this.bodyClass = 'FramioBlogArticlePage';
    const slug = m.route.param('slug');
    this.loadArticle(slug);
  }

  loadArticle(slug: string) {
    this.loading = true;
    this.notFound = false;

    BlogApi.getArticle(slug)
      .then((res) => {
        this.article = res.data;
        this.related = res.related || [];
        if (this.article) {
          app.setTitle(this.article.metaTitle || this.article.title);
        }
      })
      .catch(() => {
        this.notFound = true;
      })
      .finally(() => {
        this.loading = false;
        m.redraw();
      });
  }

  copyLink() {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href).then(() => {
        this.copied = true;
        m.redraw();
        setTimeout(() => {
          this.copied = false;
          m.redraw();
        }, 2000);
      });
    }
  }

  view() {
    if (this.loading) {
      return (
        <div className="container FramioBlog-container">
          <div className="FramioBlog-loading">Makale yükleniyor...</div>
        </div>
      );
    }

    if (this.notFound || !this.article) {
      return (
        <div className="container FramioBlog-container">
          <div className="FramioBlog-emptyState">
            <i className="far fa-frown" />
            <h2>Makale Bulunamadı</h2>
            <p>Aradığınız içerik kaldırılmış veya henüz yayınlanmamış olabilir.</p>
            <Link href="/blog" className="Button Button--primary">
              Blog Anasayfasına Dön
            </Link>
          </div>
        </div>
      );
    }

    const art = this.article;
    const currentUserId = app.session.user ? Number(app.session.user.id()) : 0;
    const canEdit =
      !!app.forum.attribute('canApproveBlog') ||
      (!!app.forum.attribute('canWriteBlog') && currentUserId > 0 && art.authorId === currentUserId);
    const shareUrl = encodeURIComponent(window.location.href);
    const shareTitle = encodeURIComponent(art.title);

    return (
      <div className="FramioBlog-articlePage">
        <div className="container FramioBlog-articleContainer">
          {/* Breadcrumb */}
          <nav className="FramioBlog-breadcrumb">
            <Link href="/blog">Blog</Link>
            {art.category && (
              <>
                <span>/</span>
                <Link href={`/blog/category/${art.category.slug}`}>{art.category.name}</Link>
              </>
            )}
          </nav>

          {/* Status Banner for Non-Published */}
          {art.status !== 'published' && (
            <div className="FramioBlog-statusBanner">
              <i className="fas fa-info-circle" /> Bu yazı şu anda <strong>{STATUS_LABELS[art.status] || art.status}</strong> durumundadır ve herkese açık değildir.
            </div>
          )}

          {/* Article Header */}
          <header className="FramioBlog-articleHeader">
            <div className="FramioBlog-articleBadges">
              {art.category && (
                <Link
                  href={`/blog/category/${art.category.slug}`}
                  className="FramioBlog-catBadge"
                  style={{ backgroundColor: art.category.color }}
                >
                  {art.category.name}
                </Link>
              )}
              <span className="FramioBlog-typeBadge">
                {ARTICLE_TYPE_LABELS[art.articleType] || art.articleType}
              </span>
              {canEdit && (
                <Link href={`/blog/${art.slug}/edit`} className="Button Button--small FramioBlog-editBtn">
                  <i className="fas fa-edit" /> Düzenle
                </Link>
              )}
            </div>

            <h1 className="FramioBlog-articleTitle">{art.title}</h1>
            {art.subtitle && <p className="FramioBlog-articleSubtitle">{art.subtitle}</p>}

            <div className="FramioBlog-articleByline">
              <div className="FramioBlog-bylineAuthor">
                {art.author?.avatarUrl ? (
                  <img src={art.author.avatarUrl} alt={art.author.displayName} className="FramioBlog-avatarMd" />
                ) : (
                  <span className="FramioBlog-avatarFallback">{(art.author?.displayName || 'E')[0].toUpperCase()}</span>
                )}
                <div>
                  <strong>{art.author?.displayName || 'Editör'}</strong>
                  <div className="FramioBlog-bylineMeta">
                    <span>{formatTurkishDate(art.publishedAt || art.createdAt)}</span>
                    <span>•</span>
                    <span>{art.readingTimeMinutes} dk okuma</span>
                    <span>•</span>
                    <span>
                      <i className="far fa-eye" /> {art.viewsCount} okunma
                    </span>
                  </div>
                </div>
              </div>

              <div className="FramioBlog-shareBar">
                <a
                  href={`https://twitter.com/intent/tweet?text=${shareTitle}&url=${shareUrl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="Button Button--icon"
                  title="X / Twitter'da Paylaş"
                >
                  <i className="fab fa-twitter" />
                </a>
                <a
                  href={`https://wa.me/?text=${shareTitle}%20${shareUrl}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="Button Button--icon"
                  title="WhatsApp'ta Paylaş"
                >
                  <i className="fab fa-whatsapp" />
                </a>
                <button type="button" className="Button Button--icon" onclick={() => this.copyLink()} title="Bağlantıyı Kopyala">
                  <i className={this.copied ? 'fas fa-check' : 'fas fa-link'} />
                </button>
              </div>
            </div>
          </header>

          {/* Featured Image */}
          {art.featuredImage && (
            <figure className="FramioBlog-coverFigure">
              <img src={art.featuredImage} alt={art.featuredImageAlt || art.title} />
              {art.featuredImageCaption && <figcaption>{art.featuredImageCaption}</figcaption>}
            </figure>
          )}

          {/* Article Body */}
          <div className="FramioBlog-prose">{m.trust(art.contentHtml || '')}</div>

          {/* Tags */}
          {art.tags && art.tags.length > 0 && (
            <div className="FramioBlog-tagList">
              <i className="fas fa-tags" />
              {art.tags.map((t) => (
                <span key={t.id} className="FramioBlog-tagChip">
                  #{t.name}
                </span>
              ))}
            </div>
          )}

          {/* Related Articles */}
          {this.related.length > 0 && (
            <section className="FramioBlog-related">
              <h3 className="FramioBlog-sectionHeading">İlgili Yazılar</h3>
              <div className="FramioBlog-relatedGrid">
                {this.related.map((r) => (
                  <Link key={r.id} href={`/blog/${r.slug}`} className="FramioBlog-relatedCard">
                    {r.featuredImage && <img src={r.featuredImage} alt={r.title} loading="lazy" />}
                    <div className="FramioBlog-relatedBody">
                      <h4>{r.title}</h4>
                      <span>{r.readingTimeMinutes} dk okuma</span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Independent Comments */}
          <CommentsSection articleId={art.id} allowComments={art.allowComments} />
        </div>
      </div>
    );
  }
}
