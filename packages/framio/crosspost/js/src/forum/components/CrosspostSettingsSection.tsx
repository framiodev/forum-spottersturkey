import Component from 'flarum/common/Component';
import app from 'flarum/forum/app';
import Switch from 'flarum/common/components/Switch';
import Select from 'flarum/common/components/Select';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import type Mithril from 'mithril';

interface NodeItem {
  id: string;
  name: string;
  url: string;
}

const DELAY_OPTIONS: Record<string, string> = {
  '0': 'Hemen paylaş',
  '6': '6 saat sonra',
  '12': '12 saat sonra',
  '24': '24 saat (1 gün) sonra',
  '48': '48 saat (2 gün) sonra',
  '72': '72 saat (3 gün) sonra',
  '120': '5 gün sonra',
  '168': '1 hafta (7 gün) sonra',
};

export default class CrosspostSettingsSection extends Component {
  loading: boolean = true;
  saving: boolean = false;
  nodes: NodeItem[] = [];
  canCrosspost: boolean = false;

  autoEnabled: boolean = false;
  selectedNodes: string[] = [];
  delayHours: number = 24;
  draftIfUnmatched: boolean = true;
  promptTargetWm: boolean = true;

  oninit(vnode: Mithril.Vnode) {
    super.oninit(vnode);

    const user = app.session.user;
    if (user) {
      const prefs = (user.preferences && user.preferences()) || {};
      this.autoEnabled = Boolean(prefs.crosspostAutoEnabled);
      this.selectedNodes = Array.isArray(prefs.crosspostAutoNodes)
        ? prefs.crosspostAutoNodes.map(String)
        : [];
      const savedDelay = Number(prefs.crosspostAutoDelayHours);
      this.delayHours = Number.isFinite(savedDelay) ? Math.max(0, Math.min(168, savedDelay)) : 24;
      this.draftIfUnmatched = prefs.crosspostAutoDraftIfUnmatched !== undefined
        ? Boolean(prefs.crosspostAutoDraftIfUnmatched)
        : true;
      this.promptTargetWm = prefs.crosspostPromptTargetWm !== undefined
        ? Boolean(prefs.crosspostPromptTargetWm)
        : true;
    }

    app
      .request<{ nodes: NodeItem[]; can_crosspost: boolean }>({
        method: 'GET',
        url: app.forum.attribute('apiUrl') + '/framio/crosspost/nodes',
      })
      .then((res) => {
        this.nodes = (res && res.nodes) || [];
        this.canCrosspost = Boolean(res && res.can_crosspost);
        this.loading = false;
        m.redraw();
      })
      .catch(() => {
        this.loading = false;
        m.redraw();
      });
  }

  toggleNode(nodeId: string) {
    if (this.selectedNodes.includes(nodeId)) {
      this.selectedNodes = this.selectedNodes.filter((id) => id !== nodeId);
    } else {
      this.selectedNodes = [...this.selectedNodes, nodeId];
    }
  }

  savePreferences() {
    const user = app.session.user;
    if (!user) return;

    this.saving = true;
    m.redraw();

    const clampedDelay = Math.max(0, Math.min(168, Math.round(Number(this.delayHours) || 0)));
    this.delayHours = clampedDelay;

    user
      .savePreferences({
        crosspostAutoEnabled: this.autoEnabled,
        crosspostAutoNodes: this.selectedNodes,
        crosspostAutoDelayHours: clampedDelay,
        crosspostAutoDraftIfUnmatched: this.draftIfUnmatched,
        crosspostPromptTargetWm: this.promptTargetWm,
      })
      .then(() => {
        this.saving = false;
        app.alerts.show({ type: 'success' }, 'Otonom ortak paylaşım tercihleriniz kaydedildi.');
        m.redraw();
      })
      .catch(() => {
        this.saving = false;
        app.alerts.show({ type: 'error' }, 'Tercihler kaydedilirken bir hata oluştu.');
        m.redraw();
      });
  }

  view(): Mithril.Children {
    if (this.loading) {
      return <LoadingIndicator size="small" />;
    }

    if (!this.canCrosspost || !this.nodes.length) {
      return null;
    }

    const presetValue = Object.prototype.hasOwnProperty.call(DELAY_OPTIONS, String(this.delayHours))
      ? String(this.delayHours)
      : 'custom';

    return (
      <div className="CrosspostSettingsSection">
        <p className="helpText" style={{ marginBottom: '12px' }}>
          Bu forumda paylaşım yaptığınızda, <strong>aynı kullanıcı adına</strong> sahip üyeliğinizin bulunduğu
          diğer ağ forumlarına gönderiniz seçtiğiniz süre sonunda otomatik olarak aktarılır.
        </p>

        <div className="Form-group">
          <Switch
            state={this.autoEnabled}
            onchange={(val: boolean) => {
              this.autoEnabled = val;
            }}
          >
            Otonom Ortak Paylaşımı Etkinleştir
          </Switch>
        </div>

        {this.autoEnabled && (
          <div style={{ paddingLeft: '12px', borderLeft: '3px solid var(--primary-color)', marginBottom: '14px' }}>
            <div className="Form-group">
              <label style={{ fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                Hedef Forumlar
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {this.nodes.map((node) => (
                  <label key={node.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={this.selectedNodes.includes(node.id)}
                      onchange={() => this.toggleNode(node.id)}
                    />
                    <span>{node.name}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="Form-group">
              <label style={{ fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                Paylaşım Gecikme Süresi (En fazla 1 hafta / 168 saat)
              </label>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <Select
                  options={{ ...DELAY_OPTIONS, custom: 'Özel süre (saat)' }}
                  value={presetValue}
                  onchange={(val: string) => {
                    if (val !== 'custom') {
                      this.delayHours = Number(val);
                    }
                  }}
                />
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <input
                    type="number"
                    className="FormControl"
                    style={{ width: '90px' }}
                    min={0}
                    max={168}
                    value={this.delayHours}
                    oninput={(e: InputEvent) => {
                      const v = parseInt((e.target as HTMLInputElement).value, 10);
                      this.delayHours = Number.isFinite(v) ? Math.max(0, Math.min(168, v)) : 0;
                    }}
                  />
                  <span className="helpText" style={{ margin: 0 }}>saat</span>
                </div>
              </div>
              <p className="helpText" style={{ marginTop: '6px' }}>
                Planlanan gönderiler diğer forumun <strong>Taslaklar</strong> menüsünde görünür; süre dolmadan düzenleyebilir veya iptal edebilirsiniz.
              </p>
            </div>

            <div className="Form-group">
              <Switch
                state={this.draftIfUnmatched}
                onchange={(val: boolean) => {
                  this.draftIfUnmatched = val;
                }}
              >
                Tartışma diğer sitede eşleşmemişse paylaşmak yerine Taslak olarak gönder
              </Switch>
            </div>

            {app.forum.attribute('framioCrosspostPromptTargetWmModal') !== false && (
              <div className="Form-group">
                <Switch
                  state={this.promptTargetWm}
                  onchange={(val: boolean) => {
                    this.promptTargetWm = val;
                  }}
                >
                  Hedef sitede birden fazla imza varsa yükleme sırasında hedef imza seçimini aç
                </Switch>
                <p className="helpText" style={{ marginTop: '4px' }}>
                  Hedef sitede tek imza varsa (ör. Ulaşım Arşiv) ek pencere açılmaz; birden fazla imza varsa (ör. Spotters Turkey) yüklerken imza seçimi sunulur.
                </p>
              </div>
            )}
          </div>
        )}

        <Button
          className="Button Button--primary"
          loading={this.saving}
          disabled={this.saving}
          onclick={() => this.savePreferences()}
        >
          Tercihleri Kaydet
        </Button>
      </div>
    );
  }
}
