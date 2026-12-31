import Component, { ComponentAttrs } from 'flarum/common/Component';
import Switch from 'flarum/common/components/Switch';
import Button from 'flarum/common/components/Button';
import app from 'flarum/admin/app';
import type Mithril from 'mithril';

export interface ModuleData {
  key: string;
  name: string;
  bundle: string;
  title: string;
  description: string;
  version: string;
  icon: { name: string; backgroundColor: string; color: string };
  enabled: boolean;
  original_package?: string;
  latest_version?: string;
  has_update?: boolean;
  path: string;
}

export interface BundleData {
  id: string;
  name: string;
  title: string;
  description: string;
  version: string;
  icon: { name: string; backgroundColor: string; color: string };
  path: string;
  modules: ModuleData[];
}

export interface BundleCardAttrs extends ComponentAttrs {
  bundle: BundleData;
  onModuleToggled: (key: string, enabled: boolean) => void;
  onAddModule: (bundleId: string) => void;
  onEditMeta: (bundleId: string, module: ModuleData) => void;
}

export default class BundleCard extends Component<BundleCardAttrs> {
  toggling: Record<string, boolean> = {};

  view() {
    const { bundle } = this.attrs;
    const activeCount = bundle.modules.filter((m) => m.enabled).length;

    return (
      <div className="FramioPackageManager-bundleCard">
        {/* Başlık ve Paket Bilgisi */}
        <div className="FramioPackageManager-bundleCard-header">
          <div className="bundle-info">
            <div
              className="bundle-icon"
              style={{
                backgroundColor: bundle.icon?.backgroundColor || '#0b5c4e',
                color: bundle.icon?.color || '#fff',
              }}
            >
              <i className={bundle.icon?.name || 'fas fa-box-archive'} />
            </div>
            <div>
              <h3>
                {bundle.title}
                <span className="version">v{bundle.version}</span>
                <span style={{ fontSize: '12px', fontWeight: 'normal', color: '#64748b' }}>
                  ({activeCount}/{bundle.modules.length} modül açık)
                </span>
              </h3>
              <p>{bundle.description}</p>
            </div>
          </div>

          <div className="bundle-actions">
            <Button
              className="Button Button--primary Button--sm"
              icon="fas fa-plus"
              onclick={() => this.attrs.onAddModule(bundle.id)}
            >
              Modül ekle
            </Button>
          </div>
        </div>

        {/* Modüller Listesi */}
        <div className="FramioPackageManager-bundleCard-modules">
          {bundle.modules.length === 0 ? (
            <div className="modules-empty">Bu pakette henüz alt modül bulunmuyor.</div>
          ) : (
            bundle.modules.map((mod) => {
              const isBusy = !!this.toggling[mod.key];

              return (
                <div className="module-row" key={mod.key}>
                  <div className="module-details">
                    <div
                      className="module-icon"
                      style={{
                        backgroundColor: mod.icon?.backgroundColor || '#4D698E',
                        color: mod.icon?.color || '#fff',
                      }}
                    >
                      <i className={mod.icon?.name || 'fas fa-puzzle-piece'} />
                    </div>
                    <div>
                      <div className="title">
                        {mod.title} <span className="key">{mod.key}</span>
                      </div>
                      {mod.description && !/konsolide alt modül/.test(mod.description) ? <div style={{ fontSize: '12px', color: '#64748b' }}>{mod.description}</div> : null}
                    </div>
                  </div>

                  <div className="module-controls">
                    <span
                      className={
                        'status-tag ' +
                        (mod.enabled ? 'status-tag--active' : 'status-tag--inactive')
                      }
                    >
                      {mod.enabled ? 'Açık' : 'Kapalı'}
                    </span>

                    <Switch
                      state={mod.enabled}
                      loading={isBusy}
                      onchange={(state: boolean) => {
                        this.toggling[mod.key] = true;
                        this.attrs.onModuleToggled(mod.key, state);
                        setTimeout(() => {
                          delete this.toggling[mod.key];
                          m.redraw();
                        }, 500);
                      }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }
}
