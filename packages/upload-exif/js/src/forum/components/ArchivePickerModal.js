import Modal from 'flarum/common/components/Modal';
import ArchiveBrowser from '../assistant/ArchiveBrowser';
import drive from '../assistant/drive';
import folder from '../assistant/folder';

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
    return 'FramioArchivePickerModal Modal--large';
  }

  title() {
    return 'Drive / Klasörümden Fotoğraf Seç';
  }

  async handlePick(arr) {
    if (!arr || !arr.length || this.downloading) return;
    this.downloading = true;
    this.totalCount = arr.length;
    this.currentIndex = 0;
    this.progress = 8;
    this.currentName = arr[0].name || '';
    this.statusText = `0/${arr.length} fotoğraf hazırlanıyor…`;
    m.redraw();

    const files = [];
    for (let i = 0; i < arr.length; i++) {
      const it = arr[i];
      this.currentIndex = i + 1;
      this.currentName = it.name || '';
      const basePct = Math.round((i / arr.length) * 100);
      const ceilPct = Math.round(((i + 0.88) / arr.length) * 100);
      this.progress = Math.max(this.progress, basePct + 6);
      this.statusText = `${i + 1}/${arr.length} hazırlanıyor: ${it.name}…`;
      m.redraw();

      // Dosya inerken bar akıcı şekilde ilerlesin
      if (this._tickTimer) clearInterval(this._tickTimer);
      this._tickTimer = setInterval(() => {
        if (this.progress < ceilPct) {
          this.progress = Math.min(ceilPct, this.progress + Math.max(1, Math.round((ceilPct - this.progress) * 0.18)));
          m.redraw();
        }
      }, 180);

      try {
        const file = it.file || (await drive.download(it.id, it.name));
        if (file) files.push(file);
      } catch (e) {}

      if (this._tickTimer) {
        clearInterval(this._tickTimer);
        this._tickTimer = null;
      }
      this.progress = Math.round(((i + 1) / arr.length) * 100);
      m.redraw();
    }

    this.downloading = false;
    this.statusText = '';
    this.progress = 0;
    if (files.length && this.attrs.onPick) {
      const cb = this.attrs.onPick;
      this.hide();
      setTimeout(() => cb(files), 180);
    } else {
      this.hide();
    }
  }

  content() {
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
