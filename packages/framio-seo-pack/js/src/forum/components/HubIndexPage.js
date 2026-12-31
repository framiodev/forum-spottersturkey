import app from 'flarum/forum/app';
import Page from 'flarum/common/components/Page';
import Link from 'flarum/common/components/Link';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import showcaseWelcome, { localPath } from '../utils/showcase';

const fold = (text) => text.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f\s]/g, '').replace(/ı/g, 'i');

/** /arac — marka, model, firma, plaka, şehir ve yıl derlemelerinin dizini. */
export default class HubIndexPage extends Page {
  oninit(vnode) {
    super.oninit(vnode);

    this.groups = app.data.framioHubIndex || null;
    delete app.data.framioHubIndex;

    app.setTitle('Araçlar');
    app.setTitleCount(0);

    if (!this.groups) {
      app
        .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/seo/hubs' })
        .then((res) => {
          this.groups = res.data;
          m.redraw();
        })
        .catch(() => {
          this.groups = [];
          m.redraw();
        });
    }
  }

  path(url) {
    const base = app.forum.attribute('baseUrl');
    return url.indexOf(base) === 0 ? url.substr(base.length) || '/' : url;
  }

  /** Dizin türlerin ilk 60'ıyla gelir; açılan sekmenin tamamı ilk seçildiğinde istenir */
  complete(group) {
    if (group.complete || group.items.length < 60) return;
    group.complete = true;
    app
      .request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/seo/hubs', params: { type: group.path } })
      .then((res) => {
        group.items = res.data[0].items;
      })
      .catch(() => (group.complete = false))
      .finally(() => m.redraw());
  }

  /** Yeni tasarım: tür sekmeleri ve anında süzülen liste. Açık sekme adreste kalır: /arac#firma */
  showcase(Welcome) {
    const groups = (this.groups || []).filter((g) => g.items && g.items.length);
    const group = groups.find((g) => g.path === (this.tab || window.location.hash.slice(1))) || groups[0];
    if (group) this.complete(group);
    const query = fold(this.query || '');
    const items = group ? (query ? group.items.filter((it) => fold(it.name).includes(query)) : group.items) : [];

    return (
      <div className="FramioHub IndexPage">
        <Welcome
          page={{
            title: 'Araç arşivi',
            text: 'Marka, model, firma, plaka, şehir ve yıla göre bütün fotoğraflar.',
            parent: { title: app.forum.attribute('framioExploreTitle') || 'Keşfet', href: app.route('framio.explore') },
            start: 6,
          }}
        />
        <div className="Showcase FramioHub-body">
          {!group ? (
            <LoadingIndicator />
          ) : (
            [
              <header className="Home-head FramioHub-head">
                <div className="Home-asideHead">
                  {groups.map((g) => (
                    <button
                      type="button"
                      className={g === group ? 'is-active' : ''}
                      aria-pressed={g === group ? 'true' : 'false'}
                      onclick={() => {
                        this.tab = g.path;
                        this.query = '';
                        window.history.replaceState(window.history.state, '', '#' + g.path);
                      }}
                    >
                      {g.label.split(' / ')[0]}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  placeholder={group.label.split(' / ')[0] + ' ara'}
                  aria-label={group.label + ' ara'}
                  value={this.query || ''}
                  oninput={(e) => (this.query = e.target.value)}
                />
              </header>,
              items.length ? (
                <ul className="FramioHub-list">
                  {items.map((it) => (
                    <li key={it.slug}>
                      <Link href={localPath(it.url)}>
                        <span>{it.name}</span> <small>{Number(it.posts).toLocaleString('tr-TR')}</small>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="Showcase-Empty">“{this.query}” ile eşleşen kayıt yok.</p>
              ),
            ]
          )}
        </div>
      </div>
    );
  }

  view() {
    const Welcome = showcaseWelcome();
    if (Welcome) return this.showcase(Welcome);

    return (
      <div className="FramioHubPage container">
        <h1 className="FramioHubPage-title">Marka, model, firma, plaka, şehir ve yıla göre araç fotoğrafları</h1>
        {!this.groups ? (
          <LoadingIndicator />
        ) : (
          this.groups
            .filter((g) => g.items && g.items.length)
            .map((g) => (
              <section className="FramioHubPage-group" id={g.path}>
                <h2>{g.label}</h2>
                <ul className="FramioHubPage-tags">
                  {g.items.map((it) => (
                    <li>
                      <Link href={this.path(it.url)}>{it.name}</Link> <span>{it.posts}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ))
        )}
      </div>
    );
  }
}
