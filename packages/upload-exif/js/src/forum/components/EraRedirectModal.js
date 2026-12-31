import Modal from 'flarum/common/components/Modal';
import Button from 'flarum/common/components/Button';
import app from 'flarum/forum/app';
import { isModernView } from '../utils/modernView';

/**
 * Güncel bir başlığa arşiv yılına ait EXIF tarihli fotoğraf seçildiğinde açılan yönlendirme penceresi.
 * Kullanıcıya önce doğru Arşiv başlığını seçtirir, ardından klasik yükleme akışını (imza → künye)
 * seçilen başlıkta kesintisiz devam ettirir. Kesin engelleme yapmaz; kullanıcı isterse mevcut
 * başlıkta da devam edebilir.
 */
export default class EraRedirectModal extends Modal {
  oninit(vnode) {
    super.oninit(vnode);
    this.data = this.attrs.data || {};
    this.archiveInfo = this.attrs.archiveInfo || {};
    this.alternatives = Array.isArray(this.data.alternatives) ? this.data.alternatives : [];
    this.searchResults = null;
    this.searchQuery = '';
    this.searching = false;
    this.searchTimer = null;
    this.switching = false;

    // Önerilen başlık varsa varsayılan olarak seçili gelsin
    const initial = this.data.suggested || this.alternatives[0] || null;
    this.selectedId = initial ? initial.id : null;
    this.selectedItem = initial;
  }

  onremove(vnode) {
    super.onremove(vnode);
    if (this.searchTimer) clearTimeout(this.searchTimer);
  }

  className() {
    return 'FramioEraModal Modal--medium';
  }

  title() {
    if (isModernView()) return `Bu fotoğraf ${this.data.photo_year || this.archiveInfo.oldestYear} yılından`;
    return (
      <span>
        <i className="fas fa-archive" style={{ marginRight: '8px' }} aria-hidden="true"></i>
        Arşiv Fotoğrafı Algılandı
      </span>
    );
  }

  onSearchInput(value) {
    this.searchQuery = value;
    if (this.searchTimer) clearTimeout(this.searchTimer);

    const q = value.trim();
    if (!q) {
      this.searchResults = null;
      this.searching = false;
      m.redraw();
      return;
    }

    this.searching = true;
    m.redraw();

    this.searchTimer = setTimeout(() => {
      let apiUrl = app.forum.attribute('apiUrl');
      if (window.location.protocol === 'https:' && apiUrl.startsWith('http:')) {
        apiUrl = apiUrl.replace(/^http:/, 'https:');
      }
      app
        .request({
          method: 'GET',
          url: apiUrl + '/framio-media/check-era',
          params: { q },
        })
        .then((res) => {
          if (this.searchQuery.trim() !== q) return;
          this.searchResults = Array.isArray(res && res.results) ? res.results : [];
          this.searching = false;
          m.redraw();
        })
        .catch(() => {
          this.searching = false;
          m.redraw();
        });
    }, 280);
  }

  selectItem(item) {
    this.selectedId = item.id;
    this.selectedItem = item;
    m.redraw();
  }

  handleConfirmArchive() {
    if (!this.selectedItem || this.switching) return;
    this.switching = true;
    m.redraw();

    const target = this.selectedItem;
    const cb = this.attrs.onSelectArchive;
    this.hide();
    if (typeof cb === 'function') {
      cb(target);
    }
  }

  handleContinueCurrent() {
    if (this.switching) return;
    const cb = this.attrs.onContinueCurrent;
    this.hide();
    if (typeof cb === 'function') {
      cb();
    }
  }

  content() {
    const photoYear = this.data.photo_year || this.archiveInfo.oldestYear;
    const minCurrentYear = this.data.min_current_year || new Date().getFullYear() - 1;
    const currentYear = this.data.current_year || new Date().getFullYear();
    const currentTitle = (this.data.current_discussion && this.data.current_discussion.title) || 'Bu başlık';
    const archiveCount = this.archiveInfo.archiveCount || 1;
    const totalCount = this.archiveInfo.totalCount || 1;

    const list = this.searchResults !== null ? this.searchResults : this.alternatives;

    return (
      <div className="Modal-body FramioEraModal-body">
        {isModernView() ? (
          <div className="FramioEraModal-notice">
            <p className="FramioEraModal-noticeText">
              “{currentTitle}” yalnız {minCurrentYear}-{currentYear} fotoğrafları için{totalCount > 1 ? `; seçtiğiniz ${totalCount} fotoğrafın ${archiveCount} tanesi daha eski` : ''}.
              Uygun arşiv konusunu seçin, fotoğrafı eklemeye orada devam edersiniz.
            </p>
          </div>
        ) : (
        <div className="FramioEraModal-notice">
          <div className="FramioEraModal-noticeIcon">
            <i className="fas fa-calendar-alt" aria-hidden="true"></i>
          </div>
          <div className="FramioEraModal-noticeText">
            <p>
              {totalCount > 1
                ? `Seçtiğiniz fotoğraflardan ${archiveCount} tanesi EXIF bilgisine göre `
                : 'Seçtiğiniz fotoğraf EXIF bilgisine göre '}
              <strong>{photoYear}</strong> yılına ait görünüyor.
            </p>
            <p className="FramioEraModal-subtext">
              Şu an bulunduğunuz <strong>“{currentTitle}”</strong> güncel bir başlıktır ({minCurrentYear}–{currentYear}).
              Aşağıdan doğru <strong>Arşiv</strong> başlığını seçip klasik yüklemeye oradan devam edebilirsiniz.
            </p>
          </div>
        </div>
        )}

        <div className="FramioEraModal-searchWrap">
          <i className="fas fa-search FramioEraModal-searchIcon" aria-hidden="true"></i>
          <input
            type="text"
            className="FormControl FramioEraModal-search"
            placeholder={isModernView() ? 'Başka bir arşiv konusu ara' : 'Başka bir arşiv başlığı arayın...'}
            value={this.searchQuery}
            oninput={(e) => this.onSearchInput(e.target.value)}
          />
          {this.searchQuery ? (
            <button
              type="button"
              className="FramioEraModal-searchClear"
              aria-label="Aramayı temizle"
              onclick={() => this.onSearchInput('')}
            >
              <i className="fas fa-times" aria-hidden="true"></i>
            </button>
          ) : null}
        </div>

        <div className="FramioEraModal-list" role="listbox" aria-label="Arşiv başlıkları">
          {this.searching ? (
            <div className="FramioEraModal-empty">
              <i className="fas fa-spinner fa-spin" aria-hidden="true"></i> Arşiv başlıkları aranıyor...
            </div>
          ) : list.length === 0 ? (
            <div className="FramioEraModal-empty">
              Uygun arşiv başlığı bulunamadı. Farklı bir kelimeyle arayabilir veya mevcut başlıkta devam edebilirsiniz.
            </div>
          ) : (
            list.map((item) => {
              const isSelected = this.selectedId === item.id;
              return (
                <button
                  type="button"
                  key={item.id}
                  role="option"
                  aria-selected={isSelected ? 'true' : 'false'}
                  className={'FramioEraModal-item' + (isSelected ? ' is-selected' : '')}
                  onclick={() => this.selectItem(item)}
                >
                  <span className="FramioEraModal-radio" aria-hidden="true">
                    <i className={isSelected ? 'fas fa-check-circle' : 'far fa-circle'}></i>
                  </span>
                  <span className="FramioEraModal-itemMain">
                    <span className="FramioEraModal-itemTitle">
                      {item.title}
                      {item.recommended ? <span className="FramioEraModal-badge">Önerilen</span> : null}
                    </span>
                    {item.tags && item.tags.length ? (
                      <span className="FramioEraModal-itemTags">{item.tags.join(' · ')}</span>
                    ) : null}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="FramioEraModal-actions">
          <Button
            className="Button Button--primary"
            icon="fas fa-arrow-right"
            disabled={!this.selectedItem || this.switching}
            loading={this.switching}
            onclick={() => this.handleConfirmArchive()}
          >
            {isModernView() ? 'Seçtiğim arşiv konusunda paylaş' : 'Seçili Arşiv Başlığına Geç ve Devam Et'}
          </Button>
          <Button
            className="Button"
            disabled={this.switching}
            onclick={() => this.handleContinueCurrent()}
          >
            {isModernView() ? 'Bu konuda devam et' : 'Yine de Bu Başlıkta Devam Et'}
          </Button>
        </div>
      </div>
    );
  }
}
