import ExtensionPage from 'flarum/admin/components/ExtensionPage';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import app from 'flarum/admin/app';
import type Mithril from 'mithril';

import BundleCard, { BundleData, ModuleData } from './BundleCard';
import IsolatedCard, { IsolatedData } from './IsolatedCard';
import DiscoverCard, { DiscoverItem } from './DiscoverCard';
import InstallModal from '../modals/InstallModal';
import CreateBundleModal from '../modals/CreateBundleModal';
import EditModuleMetaModal from '../modals/EditModuleMetaModal';

export default class PackageManagerPage extends ExtensionPage {
  loading: boolean = true;
  activeTab: 'bundles' | 'isolated' | 'discover' = 'bundles';

  bundles: BundleData[] = [];
  isolated: IsolatedData[] = [];

  // Packagist Arama
  searchQuery: string = '';
  searching: boolean = false;
  searchResults: DiscoverItem[] = [];
  searchTotal: number = 0;


  oninit(vnode: Mithril.VnodeDOM) {
    super.oninit(vnode);
    this.loadOverview();
  }

  loadOverview() {
    this.loading = true;
    m.redraw();

    app
      .request({
        method: 'GET',
        url: app.forum.attribute('apiUrl') + '/framio/package-manager/overview',
      })
      .then((data: any) => {
        this.bundles = data.bundles || [];
        this.isolated = data.isolated || [];
        this.loading = false;
        m.redraw();
      })
      .catch((err) => {
        this.loading = false;
        app.alerts.show({ type: 'error' }, 'Paket bilgileri yüklenemedi: ' + (err.message || ''));
        m.redraw();
      });
  }

  handleToggleModule(key: string, enabled: boolean) {
    app
      .request({
        method: 'POST',
        url: app.forum.attribute('apiUrl') + '/framio/package-manager/toggle',
        body: { key, enabled },
      })
      .then(() => {
        for (const bundle of this.bundles) {
          const mod = bundle.modules.find((m) => m.key === key);
          if (mod) {
            mod.enabled = enabled;
            break;
          }
        }
        app.alerts.show(
          { type: 'success' },
          `Modül durumu güncellendi: ${enabled ? 'Aktif' : 'Pasif'}`
        );
        m.redraw();
      })
      .catch(() => {
        app.alerts.show({ type: 'error' }, 'Ayar güncellenirken hata oluştu.');
      });
  }

  handleEditMeta(bundleId: string, module: ModuleData) {
    app.modal.show(EditModuleMetaModal, {
      bundleId,
      moduleKey: module.key,
      moduleTitle: module.title,
      currentPackage: module.original_package,
      currentVersion: module.version,
      onsaved: () => this.loadOverview(),
    });
  }

  handleSearchPackagist() {
    this.searching = true;
    m.redraw();

    app
      .request({
        method: 'GET',
        url: app.forum.attribute('apiUrl') + '/framio/package-manager/search',
        params: { q: this.searchQuery },
      })
      .then((data: any) => {
        this.searchResults = data.results || [];
        this.searchTotal = data.total || 0;
        this.searching = false;
        m.redraw();
      })
      .catch(() => {
        this.searching = false;
        app.alerts.show({ type: 'error' }, 'Packagist araması yapılamadı.');
        m.redraw();
      });
  }

  openInstallModal(pkgName?: string, targetBundleId?: string) {
    app.modal.show(InstallModal, {
      package: pkgName,
      bundles: this.bundles.map((b) => ({ id: b.id, name: b.name, title: b.title })),
      oninstalled: () => this.loadOverview(),
    });
  }

  openCreateBundleModal() {
    app.modal.show(CreateBundleModal, {
      onsubmit: async (data: any) => {
        const res: any = await app.request({
          method: 'POST',
          url: app.forum.attribute('apiUrl') + '/framio/package-manager/create-bundle',
          body: data,
        });
        app.alerts.show({ type: 'success' }, res.message || 'Paket oluşturuldu!');
        this.loadOverview();
      },
    });
  }

  content() {
    let totalModules = 0;
    let activeModules = 0;
    for (const b of this.bundles) {
      totalModules += b.modules.length;
      activeModules += b.modules.filter((m) => m.enabled).length;
    }

    return (
      <div className="FramioPackageManager">
        {/* Üst Başlık & Eylemler */}
        <div className="FramioPackageManager-header">
          <div className="container">
            <div>
              <h2>
                <i className="fas fa-cubes" /> Framio Paket & Modül Yöneticisi
              </h2>
              <p>Paketlerin içindeki modülleri tek yerden açın ya da kapatın, yeni eklenti kurun.</p>

              <div className="FramioPackageManager-stats">
                <span className="badge badge--primary">
                  <i className="fas fa-box-archive" /> {this.bundles.length} paket
                </span>
                <span className="badge badge--success">
                  <i className="fas fa-power-off" /> {activeModules} / {totalModules} modül açık
                </span>
                <span className="badge">
                  <i className="fas fa-shield-alt" /> {this.isolated.length} tek eklenti
                </span>
              </div>
            </div>

            <div className="FramioPackageManager-headerActions">
              <Button
                className="Button Button--primary"
                icon="fas fa-download"
                onclick={() => this.openInstallModal()}
              >
                Eklenti kur
              </Button>

              <Button
                className="Button Button--default"
                icon="fas fa-folder-plus"
                onclick={() => this.openCreateBundleModal()}
              >
                Yeni paket
              </Button>
            </div>
          </div>
        </div>

        {/* Sekmeler */}
        <div className="container">
          <div className="FramioPackageManager-nav">
            <button
              className={this.activeTab === 'bundles' ? 'active' : ''}
              onclick={() => (this.activeTab = 'bundles')}
            >
              <i className="fas fa-layer-group" /> Paketler ({this.bundles.length})
            </button>
            <button
              className={this.activeTab === 'isolated' ? 'active' : ''}
              onclick={() => (this.activeTab = 'isolated')}
            >
              <i className="fas fa-shield-alt" /> Tek eklentiler ({this.isolated.length})
            </button>
            <button
              className={this.activeTab === 'discover' ? 'active' : ''}
              onclick={() => {
                this.activeTab = 'discover';
                if (this.searchResults.length === 0) {
                  this.handleSearchPackagist();
                }
              }}
            >
              <i className="fas fa-compass" /> Eklenti ara
            </button>
          </div>

          {/* İçerik */}
          {this.loading ? (
            <LoadingIndicator />
          ) : (
            <div>
              {/* TAB 1: KONSOLİDE PAKETLER */}
              {this.activeTab === 'bundles' && (
                <div className="FramioPackageManager-grid">
                  {this.bundles.length === 0 ? (
                    <div className="FramioPackageManager-empty">Henüz paket yok.</div>
                  ) : (
                    this.bundles.map((bundle) => (
                      <BundleCard
                        bundle={bundle}
                        onModuleToggled={(key, state) => this.handleToggleModule(key, state)}
                        onAddModule={(bId) => this.openInstallModal(undefined, bId)}
                        onEditMeta={(bId, mod) => this.handleEditMeta(bId, mod)}
                      />
                    ))
                  )}
                </div>
              )}

              {/* TAB 2: İZOLE PAKETLER */}
              {this.activeTab === 'isolated' && (
                <div className="FramioPackageManager-isolatedGrid">
                  {this.isolated.length === 0 ? (
                    <div style={{ color: '#94a3b8', fontStyle: 'italic', gridColumn: '1/-1' }}>
                      Henüz tek başına kurulmuş eklenti yok.
                    </div>
                  ) : (
                    this.isolated.map((item) => <IsolatedCard item={item} />)
                  )}
                </div>
              )}

              {/* TAB 3: KEŞFET & PACKAGIST ARAMA */}
              {this.activeTab === 'discover' && (
                <div>
                  <div className="FramioPackageManager-searchBar">
                    <input
                      placeholder="Packagist'te Flarum eklentisi ara (örn: subscriptions, upload, polls)..."
                      value={this.searchQuery}
                      oninput={(e: InputEvent) => (this.searchQuery = (e.target as HTMLInputElement).value)}
                      onkeydown={(e: KeyboardEvent) => {
                        if (e.key === 'Enter') this.handleSearchPackagist();
                      }}
                    />
                    <Button
                      className="Button Button--primary"
                      icon={this.searching ? 'fas fa-spinner fa-spin' : 'fas fa-search'}
                      loading={this.searching}
                      onclick={() => this.handleSearchPackagist()}
                    >
                      Ara
                    </Button>
                  </div>

                  {this.searching ? (
                    <LoadingIndicator />
                  ) : (
                    <div className="FramioPackageManager-discoverGrid">
                      {this.searchResults.map((item) => (
                        <DiscoverCard
                          item={item}
                          onInstall={(pkgName) => this.openInstallModal(pkgName)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
}
