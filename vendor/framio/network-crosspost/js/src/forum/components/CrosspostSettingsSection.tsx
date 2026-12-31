import Component from 'flarum/common/Component';
import app from 'flarum/forum/app';
import Switch from 'flarum/common/components/Switch';
import Select from 'flarum/common/components/Select';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import { DELAYS, delayLabel, isModern } from '../modern/util';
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

  /** Yeni tasarım: kaydet düğmesi yok, her değişiklik hemen kaydedilir */
  set(change: Partial<CrosspostSettingsSection>) {
    const user = app.session.user;
    if (!user) return;
    const before: any = {};
    Object.keys(change).forEach((k) => { before[k] = (this as any)[k]; });
    Object.assign(this, change);
    user
      .savePreferences({
        crosspostAutoEnabled: this.autoEnabled,
        crosspostAutoNodes: this.selectedNodes,
        crosspostAutoDelayHours: this.delayHours,
        crosspostAutoDraftIfUnmatched: this.draftIfUnmatched,
        crosspostPromptTargetWm: this.promptTargetWm,
      })
      .catch(() => {
        Object.assign(this, before);
        app.alerts.show({ type: 'error' }, 'Ayar kaydedilemedi. Yeniden deneyin.');
        m.redraw();
      });
  }

  whenOpen: boolean = false;

  modernView(): Mithril.Children {
    const toggle = (name: string, on: boolean, change: any, note?: string) => (
      <button type="button" className="Ag-set" role="switch" aria-checked={String(on)} onclick={() => this.set(change)}>
        <span><b>{name}</b>{note ? <small>{note}</small> : null}</span>
        <i className={'Ag-switch' + (on ? ' is-on' : '')}></i>
      </button>
    );
    const pick = (id: string) => (this.selectedNodes.includes(id) ? this.selectedNodes.filter((x) => x !== id) : [...this.selectedNodes, id]);
    return (
      <div className="Ag-settings">
        <h3>Ortak paylaşım</h3>
        <p>Burada paylaştığınız fotoğraflar, aynı kullanıcı adıyla üye olduğunuz sitelere de gider.</p>
        {toggle('Kendiliğinden aktar', this.autoEnabled, { autoEnabled: !this.autoEnabled })}
        {this.autoEnabled ? [
          <div className="Ag-set">
            <span><b>Siteler</b>{this.selectedNodes.length ? null : <small>En az birini seçin, yoksa aktarma yapılmaz.</small>}</span>
            <div className="Ag-picks">
              {this.nodes.map((n) => <button type="button" className={this.selectedNodes.includes(n.id) ? 'is-on' : ''} aria-pressed={String(this.selectedNodes.includes(n.id))} onclick={() => this.set({ selectedNodes: pick(n.id) })}>{n.name}</button>)}
            </div>
          </div>,
          <div className={'Ag-setWhen' + (this.whenOpen ? ' is-open' : '')}>
            <button type="button" className="Ag-set" aria-expanded={String(this.whenOpen)} onclick={() => { this.whenOpen = !this.whenOpen; }}>
              <span><b>Ne zaman</b><small>O zamana kadar diğer sitenin Taslaklar’ında bekler, düzenleyip vazgeçebilirsiniz.</small></span>
              <em>{delayLabel(this.delayHours)}<i className={'fas fa-chevron-' + (this.whenOpen ? 'up' : 'down')}></i></em>
            </button>
            {this.whenOpen ? (
              <div className="Ag-picks">
                {DELAYS.map(([h, name]: any) => <button type="button" className={this.delayHours === h ? 'is-on' : ''} onclick={() => this.set({ delayHours: h })}>{name}</button>)}
                <label><input type="number" min="0" max="168" aria-label="Özel süre (saat)" value={this.delayHours} onchange={(e: any) => this.set({ delayHours: Math.max(0, Math.min(168, Math.round(Number(e.target.value) || 0))) })} /> saat</label>
              </div>
            ) : null}
          </div>,
          toggle('Konusu yoksa taslak bırak', this.draftIfUnmatched, { draftIfUnmatched: !this.draftIfUnmatched }, 'Diğer sitede eşi olmayan konu, yayınlanmak yerine taslak olur.'),
          app.forum.attribute('framioCrosspostPromptTargetWmModal') !== false
            ? toggle('İmzayı yüklerken sor', this.promptTargetWm, { promptTargetWm: !this.promptTargetWm }, 'Diğer sitenin birden çok imzası varsa hangisi olacağını seçersiniz.')
            : null,
        ] : null}
      </div>
    );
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

    if (isModern()) return this.modernView();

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
