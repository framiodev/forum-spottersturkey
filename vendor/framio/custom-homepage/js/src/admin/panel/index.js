import app from 'flarum/admin/app';
import { extend, override } from 'flarum/common/extend';
import AdminNav from 'flarum/admin/components/AdminNav';
import AdminHeader from 'flarum/admin/components/AdminHeader';
import AdminPage from 'flarum/admin/components/AdminPage';
import ExtensionPage from 'flarum/admin/components/ExtensionPage';
import isExtensionEnabled from 'flarum/admin/utils/isExtensionEnabled';
import LinkButton from 'flarum/common/components/LinkButton';
import Button from 'flarum/common/components/Button';
import Dropdown from 'flarum/common/components/Dropdown';
import Switch from 'flarum/common/components/Switch';
import Avatar from 'flarum/common/components/Avatar';
import { NAV, ABOUT, sectionsOf, ICONS, OWN_SAVE } from './sections';

const PERM = 'izinler';
const page = window.matchMedia('(min-width: 768px)');
const wide = window.matchMedia('(min-width: 992px)');
[page, wide].forEach((q) => q.addEventListener && q.addEventListener('change', () => m.redraw()));

const titleOf = (ext) => ext.extra['flarum-extension'].title || ext.id;
const tile = (icon) => <span className="Pn-tile" style={icon}>{icon && icon.name ? <i className={icon.name} aria-hidden="true"></i> : null}</span>;
const lower = (s) => String(s || '').toLocaleLowerCase('tr');

/** Açık sayfalar: paketlerde modülün kendi ayar sayfası da bir ExtensionPage'dir */
const live = new Set();
const read = (v) => (typeof v === 'function' ? v() : v);
function changed(p) {
  // Social Share ayarlarını kendi alanlarında tutar: ilk hâliyle karşılaştırılır
  const now = p.customSettings ? p.customSettings() : p.settings || {};
  if (p.customSettings && !p.pnFirstCustom) p.pnFirstCustom = now;
  const first = p.customSettings ? p.pnFirstCustom : p.pnFirst || {};
  return Object.keys(now).filter((k) => k in first && read(now[k]) !== first[k] && read(now[k]) !== app.data.settings[k]).length;
}
/** Bazı sayfaların kendi kaydetme işlevi var */
const save = (p, e) => (p.saveCustomSettings || (p.extension && OWN_SAVE.includes(p.extension.id) && p.save) || p.saveSettings).call(p, e);

/* ── Sol menü ── */

/**
 * Simge ve açık/kapalı noktası düğmenin kendi içinde çizilir. Yazının (children) yanına konmaz: çekirdek, seçili
 * satırın yazısını açılır menünün düğmesinde de kullanıyor ve aynı öğe iki yerde çizilince sayfa geçişi hata veriyor.
 */
class ExtensionLink extends LinkButton {
  getButtonContent(children) {
    return [tile(this.attrs.extensionIcon), ...[].concat(super.getButtonContent(children)), <span className="Pn-dot" title={this.attrs.enabled ? 'Açık' : 'Kapalı'}></span>];
  }
}

function installNav() {
  override(AdminNav.prototype, 'items', function (original) {
    const items = original();
    if (!wide.matches) return items;
    items.setContent('category-core', <h4 className="ExtensionListTitle">Forum</h4>);
    items.get('search').attrs.placeholder = 'Eklenti ya da bölüm ara';
    // Arama en üstte: uzun listede hep elin altında
    items.setPriority('search', 130);
    return items;
  });

  // Çekirdek her çizimde seçili eklentiye kaydırır: menüde gezinirken liste başa dönüyordu. Yalnız sayfa değişince kaydırılır.
  override(AdminNav.prototype, 'scrollToActive', function (original) {
    const at = m.route.get();
    if (this.pnAt === at) return;
    this.pnAt = at;
    original();
  });

  override(AdminNav.prototype, 'extensionItems', function (original) {
    const items = original();
    if (!wide.matches) return items;
    Object.keys(items.toObject()).forEach((k) => items.remove(k));

    const all = app.data.extensions;
    const known = NAV.flatMap(([, ids]) => ids);
    const rest = Object.keys(all).filter((id) => !known.includes(id));
    const groups = NAV.map(([name, ids]) => [name, ids.concat(name === 'Sistem' ? rest.filter((id) => id.startsWith('framio-')) : [])]);
    const flarum = rest.filter((id) => !id.startsWith('framio-'));
    const q = lower(this.query().trim());
    let n = 1000;

    const link = (id) => {
      const on = isExtensionEnabled(id);
      items.add(
        'extension-' + id,
        <ExtensionLink extensionIcon={all[id].icon} enabled={on} href={app.route('extension', { id })} className={'Pn-link' + (on ? '' : ' is-off')} title={ABOUT[id] || all[id].description}>
          {titleOf(all[id]).replace(/^Framio /, '')}
        </ExtensionLink>,
        n--
      );
    };
    const matches = (id) => !q || [titleOf(all[id]), ABOUT[id], all[id].description].some((t) => lower(t).includes(q));

    groups.forEach(([name, ids], g) => {
      const found = ids.filter((id) => all[id]).map((id) => [id, q ? (sectionsOf(id) || []).flatMap(([, list]) => list).filter(([, t]) => lower(t).includes(q)) : []]);
      const shown = found.filter(([id, sections]) => matches(id) || sections.length);
      if (!shown.length) return;
      items.add('category-g' + g, <h4 className="ExtensionListTitle">{name}</h4>, n--);
      shown.forEach(([id, sections]) => {
        link(id);
        if (isExtensionEnabled(id))
          sections.forEach(([key, t]) =>
            items.add('section-' + id + '-' + key, <LinkButton href={app.route('extension', { id, bolum: key })} active={false} className="Pn-link is-section">{t}</LinkButton>, n--)
          );
      });
    });

    const others = flarum.filter(matches);
    if (others.length) {
      items.add('category-flarum', <h4 className="ExtensionListTitle">Flarum</h4>, n--);
      others.sort((a, b) => titleOf(all[a]).localeCompare(titleOf(all[b]), 'tr')).forEach(link);
    }
    return items;
  });
}

/* ── Eklenti sayfası ── */

/** Sayfanın bölümleri: [[grup, [{ key, name, tab }]]]; paketlerde kapalı modüller sonda toplanır */
function groupsOf(p) {
  const map = sectionsOf(p.extension.id);
  const bundle = typeof p.toggleModule === 'function';
  if (!map && !bundle) return null;

  if (!bundle) return map.map(([g, list]) => [g, list.map(([key, name]) => ({ key, name }))]);

  const tabs = p.tabs();
  const off = [];
  const used = [];
  const groups = (map || []).map(([g, list]) => [
    g,
    list
      .map(([key, name]) => {
        const tab = tabs.find((t) => t.key === key);
        // Ayarı olmayan modüller paketin kendi listesinde yok: burada yalnız açılıp kapatılır
        return { key, name, tab: tab || { key, title: name }, bare: !tab };
      })
      .filter((s) => {
        used.push(s.key);
        if (p.isModuleEnabled(s.tab)) return true;
        off.push(s);
        return false;
      }),
  ]);
  const extra = tabs.filter((t) => !used.includes(t.key)).map((tab) => ({ key: tab.key, name: tab.title, tab }));
  return [...groups, ['Diğer', extra], ['Kapalı', off]].filter(([, list]) => list.length);
}

/** Bölümü sayfanın kendi seçicisiyle açar: bazı sayfalar verisini seçim anında yükler */
function openSection(p, key, groups) {
  const embedded = [...live].filter((x) => x !== p);
  if (key !== p.activeTab && embedded.some(changed) && !confirm('Kaydetmediğiniz değişiklikler silinecek. Devam edilsin mi?')) return;

  p.pnPerm = key === PERM;
  if (!p.pnPerm && key !== p.activeTab) {
    const root = p.element;
    const select = root && [...root.querySelectorAll('.CHS-TabBar select, .FramioSettings-tabs select, .Framio-Tab-Buttons select')].find((s) => [...s.options].some((o) => o.value === key));
    const buttons = root ? [...root.querySelectorAll('.CrosspostAdmin-tabs button, .DirectMessengerSettingsPage-tabs button')] : [];
    const at = groups.flatMap(([, list]) => list).findIndex((s) => s.key === key);
    if (select) {
      select.value = key;
      select.dispatchEvent(new Event('change'));
    } else if (buttons[at]) buttons[at].click();
    p.activeTab = key;
  }
  // Yenileyince aynı bölüm açılsın; yönlendirici çalışmaz, yazılanlar kaybolmaz
  const url = new URL(window.location.href);
  url.hash = '#' + app.route('extension', { id: p.extension.id, bolum: key }).replace(/^#/, '');
  window.history.replaceState(window.history.state, '', url);
  const top = root(p);
  if (top && top.getBoundingClientRect().top < 0) window.scrollTo(0, 0);
  m.redraw();
}
const root = (p) => p.element && p.element.querySelector('.Pn-body');

const clearCache = () => app.request({ method: 'DELETE', url: app.forum.attribute('apiUrl') + '/cache' }).then(() => window.location.reload());
const cacheButton = () => (
  <button type="button" className="Pn-button" onclick={clearCache}>
    <i className="fas fa-sync-alt" aria-hidden="true"></i> Önbelleği temizle
  </button>
);

/** Sayfaların kendi ana başlığı kartın başlığıyla aynıysa ikinci kez görünmez */
const hideRepeated = (name) => ({ dom }) => {
  dom.querySelectorAll('.Pn-same').forEach((h) => h.classList.remove('Pn-same'));
  const first = [...dom.querySelectorAll('.Pn-cardBody h2, .Pn-cardBody h3, .Pn-cardBody h4')].find((h) => h.offsetHeight);
  if (first && lower(first.textContent.replace(/\(.*\)/, '').trim()) === lower(name)) first.classList.add('Pn-same');
};

function saveBar(p) {
  const pages = [p, ...[...live].filter((x) => x !== p)].filter(changed);
  const n = pages.reduce((sum, x) => sum + changed(x), 0);
  if (!n) return null;
  const busy = pages.some((x) => x.loading || x.isSaving);
  return (
    <div className="Pn-save" role="region" aria-label="Kaydedilmemiş değişiklikler">
      <b>{n} değişiklik kaydedilmedi</b>
      <button type="button" className="Pn-drop" disabled={busy} onclick={() => window.location.reload()}>Vazgeç</button>
      <button type="button" className="Pn-go" disabled={busy} onclick={(e) => pages.forEach((x) => save(x, e))}>{busy ? 'Kaydediliyor' : 'Kaydet'}</button>
    </div>
  );
}

function installPage() {
  extend(AdminPage.prototype, 'oninit', function () {
    live.add(this);
  });
  extend(AdminPage.prototype, 'onremove', function () {
    live.delete(this);
  });

  // Kaydedilmemiş değişiklik sayımı: varsayılan değerle ilk açılan ayar değişiklik sayılmaz
  extend(AdminPage.prototype, 'setting', function (stream, key) {
    this.pnFirst = this.pnFirst || {};
    if (!(key in this.pnFirst)) this.pnFirst[key] = stream();
  });
  extend(AdminPage.prototype, 'onsaved', function () {
    Object.keys(this.pnFirst || {}).forEach((k) => (this.pnFirst[k] = read(this.settings[k])));
  });

  // Kaydet düğmesi alttaki çubukta
  override(AdminPage.prototype, 'submitButton', function (original) {
    return page.matches ? null : original();
  });

  extend(ExtensionPage.prototype, 'oncreate', function () {
    const key = m.route.param('bolum');
    if (!page.matches || !key || !this.isEnabled() || !this.element.querySelector('.Pn-body')) return;
    const groups = groupsOf(this);
    if (groups && (key === PERM || groups.some(([, list]) => list.some((s) => s.key === key)))) openSection(this, key, groups);
  });

  override(ExtensionPage.prototype, 'header', function (original) {
    if (!page.matches) return original();
    const ext = this.extension;
    const on = this.isEnabled();
    const active = typeof this.toggleModule === 'function' && on && (this.tabs().find((t) => t.key === this.activeTab) || null);
    const update = active && this.updateInfo[active.key];

    return (
      <header className="Pn-head">
        {tile(ext.icon)}
        <div className="Pn-headText">
          <h1>{titleOf(ext)}</h1>
          <p>{ABOUT[ext.id] || ext.description}</p>
        </div>
        {cacheButton()}
        <Switch state={this.changingState ? !on : on} loading={this.changingState} onchange={this.toggle.bind(this, ext.id)}>
          {on ? 'Eklenti açık' : 'Eklenti kapalı'}
        </Switch>
        <Dropdown className="Pn-more" buttonClassName="Button Button--icon" menuClassName="Dropdown-menu--right" icon="fas fa-ellipsis-h" label="Diğer işlemler" accessibleToggleLabel="Diğer işlemler">
          {active ? (
            update && update.has_update ? (
              <Button icon="fas fa-bolt" onclick={() => this.handleUpdateModule(active, update.latest_version)}>{update.latest_version} sürümüne güncelle</Button>
            ) : (
              <Button icon="fas fa-cloud-arrow-down" onclick={() => this.handleCheckUpdate(active)}>Güncelleme denetle</Button>
            )
          ) : null}
          {this.infoItems().toArray().map((x) => <div className="Pn-info">{x}</div>)}
          {this.topItems().toArray().map((x) => <div className="Pn-info">{x}</div>)}
        </Dropdown>
      </header>
    );
  });

  // Flarum'un kendi sayfaları (gösterge paneli, temel ayarlar, izinler, kullanıcılar…) aynı çerçevede
  override(AdminHeader.prototype, 'view', function (original, vnode) {
    if (!page.matches) return original(vnode);
    return (
      <header className={'Pn-head ' + (this.attrs.className || '')}>
        {tile({ name: this.attrs.icon, backgroundColor: 'var(--pn-core)' })}
        <div className="Pn-headText">
          <h1>{vnode.children}</h1>
          <p>{this.attrs.description}</p>
        </div>
        {cacheButton()}
      </header>
    );
  });

  override(AdminPage.prototype, 'view', function (original, vnode) {
    if (!page.matches) return original(vnode);
    return (
      <div className={'AdminPage Pn-page ' + (this.headerInfo().className || '')}>
        {this.header(vnode)}
        <div className="Pn-body is-single is-core">
          <div className="Pn-content">
            <div className="container">{this.content(vnode)}</div>
          </div>
          {saveBar(this)}
        </div>
      </div>
    );
  });

  // Kullanıcı listesinde üyenin fotoğrafı
  extend('flarum/admin/components/UserListPage', 'columns', (columns) => {
    if (!page.matches || !columns.has('username')) return;
    const column = columns.get('username');
    const content = column.content;
    column.content = (user) => <span className="Pn-user"><Avatar user={user} /> {content(user)}</span>;
  });

  override(ExtensionPage.prototype, 'body', function (original, vnode) {
    if (!page.matches || !this.isEnabled()) return original(vnode);

    const id = this.extension.id;
    const hasPerm = app.registry.extensionHasPermissions(id);
    const groups = groupsOf(this);
    if (!groups) {
      return (
        <div className={'Pn-body is-single' + (hasPerm ? '' : ' no-perm')}>
          <div className="Pn-content">{original(vnode)}</div>
          {saveBar(this)}
        </div>
      );
    }

    const bundle = typeof this.toggleModule === 'function';
    const list = groups.flatMap(([, l]) => l);
    if (bundle && !list.some((s) => s.key === this.activeTab)) this.activeTab = list[0] && list[0].key;
    const key = this.pnPerm ? PERM : this.activeTab;
    const current = list.find((s) => s.key === key);
    const name = key === PERM ? 'İzinler' : current ? current.name : '';
    // Paketlerin izinleri modüllerin altında; sayfanın kendi izin bölümü varsa ona eklenir
    const own = list.some((s) => s.key === 'permissions');
    const permHere = key === PERM || key === 'permissions';
    const item = (s, off) => (
      <button type="button" className={(s.key === key ? 'is-on' : '') + (off ? ' is-off' : '')} aria-current={s.key === key ? 'true' : undefined} onclick={() => openSection(this, s.key, groups)}>
        <i className={'fas fa-' + (ICONS[id + ':' + s.key] || ICONS[s.key] || 'cog')} aria-hidden="true"></i>
        {s.name}
      </button>
    );

    return (
      <div className={'Pn-body' + (bundle ? ' is-bundle' : '') + (permHere ? ' is-perm' : '') + (key === PERM ? ' only-perm' : '')}>
        <nav className="Pn-sections" aria-label="Bölümler">
          {groups.map(([g, l]) => (
            <div>
              <h2>{g}</h2>
              {l.map((s) => item(s, g === 'Kapalı'))}
            </div>
          ))}
          {hasPerm && !bundle && !own ? <div><h2>Yetki</h2>{item({ key: PERM, name: 'İzinler' })}</div> : null}
        </nav>
        {/* Site Tasarımı'nın kendi kartları var; öbür sayfalar tek kartta */}
        {id === 'framio-custom-homepage' && key !== PERM ? (
          <div className="Pn-content is-cards">{original(vnode)}</div>
        ) : (
          <div className="Pn-content" oncreate={hideRepeated(name)} onupdate={hideRepeated(name)}>
            <div className="Pn-card">
              <div className="Pn-module">
                <h2>{name}</h2>
                {bundle && current ? (
                  <Switch state={this.isModuleEnabled(current.tab)} loading={!!this.toggling[current.key]} onchange={(v) => this.toggleModule(current.tab, v)}>
                    {this.isModuleEnabled(current.tab) ? 'Açık' : 'Kapalı'}
                  </Switch>
                ) : null}
              </div>
              <div className="Pn-cardBody">
                {bundle && current && !this.pendingReload && !this.isModuleEnabled(current.tab) ? (
                  <p className="Pn-bare">Bu özellik kapalı. Yukarıdaki anahtarla açabilirsiniz.</p>
                ) : current && current.bare ? (
                  <p className="Pn-bare">Bu özelliğin ayarı yok. Yukarıdaki anahtarla açıp kapatabilirsiniz.</p>
                ) : (
                  original(vnode)
                )}
              </div>
            </div>
          </div>
        )}
        {saveBar(this)}
      </div>
    );
  });
}

export default function installPanel() {
  installNav();
  installPage();
}
