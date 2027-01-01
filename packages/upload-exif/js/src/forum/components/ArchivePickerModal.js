import app from 'flarum/forum/app';
import Modal from 'flarum/common/components/Modal';
import ArchiveBrowser from '../assistant/ArchiveBrowser';
import ArchivePick from './ArchivePick';
import drive from '../assistant/drive';
import folder from '../assistant/folder';
import { prefetchAi } from './AttributeModal';
import { isModernView } from '../utils/modernView';

/** Kullanıcının bağlı bir Google Drive veya yerel klasörü var mı? */
export function hasArchiveSources() {
  try {
    if (drive.roots && drive.roots().length > 0) return true;
    if (folder.list && folder.list.some((f) => f.enabled !== false)) return true;
  } catch (e) {}
  return false;
}

/**
 * Bağlı Google Drive veya yerel klasörlerden fotoğraf seçip
 * Composer'a / Header Hızlı Paylaşım aracına File[] olarak aktaran modal.
 */
export default class ArchivePickerModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    this.modern = isModernView();
    this.downloading = false;
    this.statusText = '';
    this.progress = 0;
    this.currentIndex = 0;
    this.totalCount = 0;
    this.currentName = '';
    this._tickTimer = null;
    folder.load().then(() => m.redraw()).catch(() => {});
  }

  onremove(vnode) {
    if (this._tickTimer) {
      clearInterval(this._tickTimer);
      this._tickTimer = null;
    }
    super.onremove(vnode);
  }

  className() {
    return 'FramioArchivePickerModal Modal--large' + (this.modern ? ' PhotoPick ArchivePick' : '');
  }

  title() {
    return this.modern ? 'Drive ve klasörlerim' : 'Drive / Klasörümden Fotoğraf Seç';
  }

  /** plan: ileri tarihe planlanıyorsa seçilen zaman */
  async handlePick(arr, plan = null) {
    if (!arr || !arr.length || this.downloading) return;
    this.downloading = true;
    this.totalCount = arr.length;
    this.currentIndex = 0;
    this.progress = 8;
    this.currentName = arr[0].name || '';
    this.statusText = `0/${arr.length} fotoğraf hazırlanıyor…`;
    m.redraw();

    // Tüm seçili fotoğrafları paralel indir (tek fotoğraf hızında)
    let doneCount = 0;
    const ceilPct = 90;
    if (this._tickTimer) clearInterval(this._tickTimer);
    this._tickTimer = setInterval(() => {
      if (this.progress < ceilPct) {
        this.progress = Math.min(ceilPct, this.progress + Math.max(1, Math.round((ceilPct - this.progress) * 0.2)));
        m.redraw();
      }
    }, 150);

    const results = await Promise.all(
      arr.map(async (it, idx) => {
        try {
          const file = it.file || (await drive.download(it.id, it.name));
          if (idx === 0 && file) prefetchAi(file);
          doneCount++;
          this.currentIndex = doneCount;
          this.currentName = it.name || '';
          this.progress = Math.max(this.progress, Math.round((doneCount / arr.length) * 100));
          m.redraw();
          return file || null;
        } catch (e) {
          doneCount++;
          this.currentIndex = doneCount;
          m.redraw();
          return null;
        }
      })
    );

    if (this._tickTimer) {
      clearInterval(this._tickTimer);
      this._tickTimer = null;
    }

    const files = results.filter(Boolean);
    this.downloading = false;
    this.statusText = '';
    this.progress = 0;

    if (files.length && this.attrs.onPick) {
      // this.hide() çağırmadan doğrudan onPick çağrılır; app.modal.show(WatermarkModal)
      // mevcut modalı anında ve çakışmasız (hidden.bs.modal yarışması olmadan) değiştirir.
      this.attrs.onPick(files, plan);
    } else {
      this.hide();
      app.alerts.show({ type: 'error' }, 'Seçilen fotoğraf Drive üzerinden indirilemedi. Lütfen tekrar deneyin.');
    }
  }

  content() {
    if (this.modern) {
      return (
        <div className="Modal-body">
          <ArchivePick
            single={this.attrs.single}
            adding
            onPlan={this.attrs.canPlan && app.composer.canPlan && app.composer.canPlan() ? (arr, at) => this.handlePick(arr, at) : null}
            progress={this.downloading ? { done: this.currentIndex, total: this.totalCount } : null}
            onShareSelected={(arr) => this.handlePick(arr)}
          />
        </div>
      );
    }
    return (
      <div className="Modal-body" style="padding:0;min-height:420px;max-height:70vh;display:flex;flex-direction:column;">
        {this.downloading ? (
          <div
            className="FramioArchivePicker-progressWrap"
            style="padding:12px 16px;background:color-mix(in srgb, var(--primary-color, #9b1c1c) 8%, var(--body-bg, #fff));border-bottom:1px solid color-mix(in srgb, var(--primary-color, #9b1c1c) 18%, transparent);"
          >
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;font-size:13px;">
              <div style="display:flex;align-items:center;gap:8px;min-width:0;color:var(--heading-color, #111827);font-weight:600;">
                <i className="fas fa-circle-notch fa-spin" style="color:var(--primary-color, #9b1c1c);flex-shrink:0;"></i>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                  {this.currentName ? `${this.currentName} hazırlanıyor…` : this.statusText}
                </span>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;font-variant-numeric:tabular-nums;">
                <span style="font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:color-mix(in srgb, var(--primary-color, #9b1c1c) 14%, transparent);color:var(--primary-color, #9b1c1c);">
                  {this.currentIndex}/{this.totalCount}
                </span>
                <span style="font-size:12px;font-weight:700;color:var(--primary-color, #9b1c1c);min-width:34px;text-align:right;">
                  %{this.progress}
                </span>
              </div>
            </div>
            <div style="width:100%;height:6px;border-radius:999px;background:color-mix(in srgb, var(--primary-color, #9b1c1c) 16%, transparent);overflow:hidden;">
              <div
                style={`height:100%;width:${this.progress}%;border-radius:999px;background:linear-gradient(90deg, var(--primary-color, #9b1c1c), color-mix(in srgb, var(--primary-color, #9b1c1c) 72%, #fff));transition:width .22s ease;`}
              ></div>
            </div>
          </div>
        ) : null}
        <ArchiveBrowser
          onShareSelected={(arr) => this.handlePick(arr)}
        />
      </div>
    );
  }
}
