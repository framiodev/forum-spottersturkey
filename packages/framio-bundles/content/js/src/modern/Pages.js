import app from 'flarum/forum/app';
import DiscussionList from 'flarum/forum/components/DiscussionList';
import Link from 'flarum/common/components/Link';

/** Metin sayfaları, etiketler ve taslaklar (yeni tasarım). Ortak başlık custom-homepage'dedir. */
export const isModern = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());
const kit = () => window.FramioShowcase;
const num = (n) => Number(n || 0).toLocaleString('tr-TR');

/* ── Metin sayfası ── */

const pages = { list: null };
function loadPages() {
  if (pages.list) return;
  pages.list = [];
  app.store.find('pages', undefined, undefined, { errorHandler: () => {} }).then((list) => { pages.list = list; m.redraw(); }).catch(() => {});
}
const hrefOf = (page) => app.route('page', { id: page.slug() ? `${page.id()}-${page.slug()}` : page.id() });
/** Birlikte duran sayfalar: adresinin başı aynı olanlar (fotograf-kullanim-izni, fotograf-kullanim-kosullari) */
const family = (page) => (page.slug() || '').split('-').slice(0, 2).join('-');

/** İçindekiler: yazının ikinci düzey başlıkları */
function headings(dom) {
  return [...dom.querySelectorAll('h2')].map((el) => ({ el, text: el.textContent.trim() })).filter((x) => x.text);
}

export function textPage(p) {
  const { Band } = kit();
  const page = p.page;
  if (!page) return <div className="Tp-page"><Band title="" tabs={null} /><main><p className="Tp-none">Sayfa geliyor</p></main></div>;
  loadPages();
  const near = pages.list.filter((x) => x.contentHtml && family(x) === family(page) && !(x.isHidden && x.isHidden())).sort((a, b) => Number(a.id()) - Number(b.id()));
  const edited = page.updatedAt() || page.createdAt() || null;
  const about = family(page) === 'fotograf-kullanim';
  const contact = 'framio-dev-social-newsletter' in flarum.extensions;
  const toc = p.toc || [];
  return (
    <div className="Tp-page Yp-text">
      <Band
        title={page.title()}
        tabs={near.length > 1 ? near.map((x) => <Link href={hrefOf(x)} className={x === page ? 'is-on' : ''} aria-current={x === page ? 'page' : undefined}>{x.title()}</Link>) : null}
        end={edited ? <span>Son güncelleme {edited.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} {edited.getFullYear()}</span> : null}
      />
      <main className={toc.length > 1 || (about && contact) ? '' : 'is-single'}>
        {[<article key={page.id()} className={page.isHtml() ? 'Pages--isHtml' : 'Post-body'} oncreate={(v) => { p.toc = headings(v.dom); m.redraw(); }}>{p.content()}</article>]}
        {toc.length > 1 || (about && contact) ? (
          <aside>
            {toc.length > 1 ? <section><h3>Bu sayfada</h3>{toc.map((x) => <button type="button" onclick={() => window.scrollTo({ top: x.el.getBoundingClientRect().top + window.scrollY - 90, behavior: 'smooth' })}>{x.text}</button>)}</section> : null}
            {about && contact ? <section><h3>İzin istemek için</h3><p>İletişim bilginizi bırakın, size ulaşalım. Fotoğrafın mesaj bağlantısını, nerede ve ne süreyle kullanacağınızı hazır tutun.</p><button type="button" className="is-main" onclick={() => window.dispatchEvent(new CustomEvent('framio:contact'))}>Bize ulaş</button></section> : null}
          </aside>
        ) : null}
      </main>
    </div>
  );
}

/* ── Etiketler (hashtag) ── */

const SORTS = [['popular', 'En çok kullanılan'], ['recent', 'Son kullanılan'], ['alphabetical', 'Ada göre']];

export function hashtagsPage(p) {
  const { Band } = kit();
  return (
    <div className="Tp-page">
      <Band
        title="Etiketler"
        tabs={SORTS.map(([key, name]) => <button type="button" className={p.sort === key ? 'is-on' : ''} aria-pressed={String(p.sort === key)} onclick={() => { if (p.sort !== key) { p.sort = key; p.load(); } }}>{name}</button>)}
        side={<label className="Tp-search"><i className="fas fa-search" aria-hidden="true"></i><input type="search" placeholder="Etiket ara" value={p.query} oninput={(e) => { p.query = e.target.value.trim(); p.load(); }} /></label>}
      />
      <main>
        <div className="Yp-tags">{p.hashtags.map((h) => <Link href={app.route('hashtag', { name: h.nameKey() })}><b>#{h.name()}</b><small>{num(h.postCount())} mesaj</small></Link>)}</div>
        {!p.hashtags.length ? <p className="Tp-none">{p.loading ? 'Etiketler geliyor' : p.query ? 'Bu adla etiket yok.' : 'Henüz etiket yok. Mesajınızda bir sözcüğün önüne # koyunca burada görünür.'}</p> : null}
      </main>
    </div>
  );
}

export function hashtagPage(p) {
  const { Band } = kit();
  const h = p.hashtag;
  return (
    <div className="Tp-page">
      <Band title={'#' + (h ? h.name() : p.name)} tabs={<span className="is-on">Konular{h ? ` (${num(h.discussionCount())})` : ''}</span>} end={<Link href={app.route('hashtags')}>Bütün etiketler</Link>} />
      <main>{p.list.isLoading() ? <p className="Tp-none">Konular geliyor</p> : p.list.isEmpty() ? <p className="Tp-none">Bu etiketle konu yok.</p> : <div className="Ek-savedTopics"><DiscussionList state={p.list} /></div>}</main>
    </div>
  );
}

/* ── Taslaklar: liste DraftsList'in kendisi, başlık sayfanın ── */

export function draftsPage(list) {
  const { Band } = kit();
  return (
    <div className="Tp-page Yp-drafts">
      <Band title="Taslaklar" tabs={null} />
      <main>{list}</main>
    </div>
  );
}
