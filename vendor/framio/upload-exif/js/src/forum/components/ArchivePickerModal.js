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
    folder.load().then(() => m.redraw()).catch(() => {});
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
    this.statusText = `0/${arr.length} fotoğraf indiriliyor…`;
    m.redraw();

    const files = [];
    for (let i = 0; i < arr.length; i++) {
      const it = arr[i];
      this.statusText = `${i + 1}/${arr.length} hazırlanıyor: ${it.name}…`;
      m.redraw();
      try {
        const file = it.file || (await drive.download(it.id, it.name));
        if (file) files.push(file);
      } catch (e) {}
    }

    this.downloading = false;
    this.statusText = '';
    this.hide();
    if (files.length && this.attrs.onPick) {
      this.attrs.onPick(files);
    }
  }

  content() {
    return (
      <div className="Modal-body" style="padding:0;min-height:420px;max-height:70vh;display:flex;flex-direction:column;">
        {this.statusText ? (
          <div style="padding:10px 14px;background:rgba(160,16,36,.08);color:var(--primary-color);font-size:13px;font-weight:600;">
            <i className="fas fa-spinner fa-spin" style="margin-right:6px;"></i>
            {this.statusText}
          </div>
        ) : null}
        <ArchiveBrowser
          onShareSelected={(arr) => this.handlePick(arr)}
        />
      </div>
    );
  }
}
