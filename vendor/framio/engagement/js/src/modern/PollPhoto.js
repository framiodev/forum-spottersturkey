import UploadPollImageButton from '../polls/forum/components/UploadPollImageButton';
import { icon } from './util';

/** Yeni yüklenen dosyaların adresi: anket pencereye geri açılınca elde yalnız dosya adı olur */
const urls = {};
const urlOf = (v) => (v ? urls[v] || (/^(https?:)?\//.test(v) ? v : '') : '');

/** Anket seçeneğinin / anketin fotoğrafı. Yükleme ve silme istekleri UploadPollImageButton'dadır. */
export default class PollPhoto extends UploadPollImageButton {
  success(res) {
    if (res && res.fileName) urls[res.fileName] = res.fileUrl;
    super.success(res);
  }

  remove() {
    // Pencere yeniden açıldıysa dosya adı yalnız kayıtta durur
    const saved = this.getImageUrl();
    if (!this.fileName && saved && urls[saved]) this.fileName = saved;
    super.remove();
  }

  view() {
    const url = urlOf(this.getImageUrl());
    const { label = 'Fotoğraf' } = this.attrs;
    if (this.loading) return <span className="Ek-slot is-busy">Yükleniyor</span>;
    if (!url) return <button type="button" className="Ek-slot" onclick={() => this.upload()}>{label}</button>;
    return (
      <span className="Ek-slotPhoto">
        <img src={url} alt="" />
        <button type="button" title="Fotoğrafı kaldır" aria-label="Fotoğrafı kaldır" onclick={() => this.remove()}>{icon('xmark')}</button>
      </span>
    );
  }
}
