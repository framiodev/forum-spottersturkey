import app from 'flarum/forum/app';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import ArchiveBrowser from '../assistant/ArchiveBrowser';
import drive from '../assistant/drive';
import folder from '../assistant/folder';

/** Drive küçük görselleri 220px gelir; karelere yetecek boyu istenir */
const thumb = (src) => String(src || '').replace(/=s\d+(-[a-z]+)?$/, '=s600');

/**
 * Drive ve klasör seçicinin yeni tasarımı ("Fotoğraflarım" ile aynı dil).
 * Klasör okuma, arama ve "sitede var" denetimi ArchiveBrowser'dan gelir.
 *
 * attrs: single (yalnız bir fotoğraf seçilir), adding (seçilenler yazılan gönderiye eklenir), onShareSelected(seçilenler), progress ({ done, total } | null)
 * Ayrıca: onUpload (verilirse ileri tarihe planlanabilir; konu ve künye kendiliğinden), onPlan(seçilenler, zaman) (künye ve konu sonra girilir), onSources (kaynak ayarlarını açar)
 */
export default class ArchivePick extends ArchiveBrowser {
  goHome() {
    this.stopSearch();
    this.crumbs = [];
    this.dirs = [];
    this.images = [];
    this.error = '';
  }

  stopSearch() {
    clearTimeout(this.searchTimer);
    this.searchQuery = '';
    this.searching = false;
  }

  open(node, index = -1) {
    this.stopSearch();
    // Kaynaktan başlanınca yol baştan kurulur (son klasör o sırada geri yükleniyor olabilir)
    if (node.root && index < 0) this.crumbs = [];
    this.openNode(node, index);
  }

  type(value) {
    this.searchQuery = value;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.runSearch(value), 350);
  }

  add(at = null) {
    const picked = Array.from(this.selected.values());
    const known = picked.filter((it) => this.isSeen(it.name));
    if (known.length) {
      const names = known.slice(0, 5).map((it) => it.name).join('\n') + (known.length > 5 ? `\nve ${known.length - 5} fotoğraf daha` : '');
      if (!window.confirm(`Bu fotoğraflar sitede zaten var:\n\n${names}\n\nYine de eklensin mi?`)) return;
    }
    if (at) this.attrs.onPlan(picked, at);
    else this.attrs.onShareSelected(picked);
  }

  toggleSelect(img) {
    if (this.attrs.single && !this.selected.has(img.key)) this.selected.clear();
    super.toggleSelect(img);
  }

  path() {
    if (this.searching) return <div className="ArchivePick-path"><b>“{this.searchQuery.trim()}” için sonuçlar</b></div>;
    if (!this.crumbs.length) return null;
    const last = this.crumbs.length - 1;
    // Derine inildikçe yol uzamaz: son iki klasör görünür, üsttekiler noktalı menüdedir
    const from = this.crumbs.length > 2 ? last - 1 : 0;
    const close = () => { this.crumbMenuOpen = false; };
    return (
      <nav className="ArchivePick-path" aria-label="Klasör yolu">
        {from ? (
          <span className="ArchivePick-more FramioAssistant-crumbOverflow">
            <button type="button" title="Üst klasörler" aria-label="Üst klasörler" aria-expanded={String(!!this.crumbMenuOpen)} onclick={() => { this.crumbMenuOpen = !this.crumbMenuOpen; }}><i className="fas fa-ellipsis-h"></i></button>
            {this.crumbMenuOpen ? (
              <span className="ArchivePick-menu">
                <button type="button" onclick={() => { close(); this.goHome(); }}>Kaynaklar</button>
                {this.crumbs.slice(0, from).map((c, i) => <button type="button" title={c.name} onclick={() => { close(); this.open(c, i); }}>{c.name}</button>)}
              </span>
            ) : null}
          </span>
        ) : <button type="button" onclick={() => this.goHome()}>Kaynaklar</button>}
        {this.crumbs.map((c, i) => i < from ? null : [
          <i className="fas fa-chevron-right" aria-hidden="true"></i>,
          i === last ? <b>{c.name}</b> : <button type="button" onclick={() => this.open(c, i)}>{c.name}</button>,
        ])}
      </nav>
    );
  }

  folders(list) {
    if (!list.length) return null;
    return (
      <div className="ArchivePick-folders">
        {list.map((d) => (
          <button type="button" title={d.name} onclick={() => this.open(d)}>
            <i className={d.root && d.kind === 'drive' ? 'fab fa-google-drive' : 'fas fa-folder'}></i>
            <span>{d.name}</span>
          </button>
        ))}
      </div>
    );
  }

  photos() {
    if (!this.images.length) return null;
    const order = Array.from(this.selected.keys());
    const all = this.images.every((img) => this.selected.has(img.key));
    return [
      <div className="ArchivePick-count">
        <span>{this.images.length} fotoğraf</span>
        {this.attrs.single ? null : (
          <button type="button" onclick={() => this.images.forEach((img) => (all ? this.selected.delete(img.key) : this.selected.set(img.key, img)))}>
            {all ? 'Seçimi kaldır' : 'Tümünü seç'}
          </button>
        )}
      </div>,
      <div className="PhotoPick-grid">
        {this.images.map((img) => {
          const at = order.indexOf(img.key);
          return (
            <div key={img.key} className={'PhotoPick-item' + (at >= 0 ? ' is-on' : '')}>
              <button type="button" className="PhotoPick-photo" aria-pressed={String(at >= 0)} aria-label={img.name} onclick={() => this.toggleSelect(img)}>
                {img.thumb ? <img src={thumb(img.thumb)} alt="" loading="lazy" referrerpolicy="no-referrer" /> : <i className="far fa-image"></i>}
                <b>{at < 0 ? null : this.attrs.single ? <i className="fas fa-check"></i> : at + 1}</b>
              </button>
              <div className="ArchivePick-name" title={img.name}><span>{img.name}</span>{this.isSeen(img.name) ? <em>Sitede var</em> : null}</div>
            </div>
          );
        })}
      </div>,
    ];
  }

  body() {
    if (this.loading) return <LoadingIndicator />;
    const home = !this.crumbs.length && !this.searching;
    if (home) {
      const roots = [
        ...drive.roots().map((d) => ({ kind: 'drive', id: d.id, name: d.name, path: d.name, root: true })),
        ...(folder.list || []).filter((f) => f.enabled !== false).map((f) => ({ kind: 'local', name: f.name, handle: f.handle, path: f.name, root: true })),
      ];
      return roots.length ? this.folders(roots) : (
        <p className="PhotoPick-empty">
          Bağlı klasörün yok.{' '}
          {this.attrs.onSources ? <button type="button" className="Assist-link" onclick={this.attrs.onSources}>Klasör bağla</button> : 'Google Drive’ı ya da bilgisayarınızdaki bir klasörü asistanın kaynaklarından bağlayabilirsiniz.'}
        </p>
      );
    }
    if (this.error) return <p className="PhotoPick-empty">{this.error}</p>;
    if (!this.dirs.length && !this.images.length) return <p className="PhotoPick-empty">{this.searching ? 'Bu aramaya uyan dosya ya da klasör yok.' : 'Bu klasörde fotoğraf yok.'}</p>;
    return [this.folders(this.dirs), this.photos()];
  }

  bar() {
    const picked = Array.from(this.selected.values());
    const n = picked.length;
    if (!n) return this.planStatus ? <div className="PhotoPick-bar"><span role="status">{this.planStatus}</span><button type="button" onclick={() => { this.planStatus = ''; }}>Tamam</button></div> : null;
    if (this.showPlan) return this.planBar(n);
    const { progress } = this.attrs;
    const known = picked.filter((it) => this.isSeen(it.name)).length;
    return (
      <div className="PhotoPick-bar">
        {picked.slice(-4).map((img) => (img.thumb ? <img src={thumb(img.thumb)} alt="" referrerpolicy="no-referrer" /> : null))}
        <span role="status">
          {progress ? `${progress.done}/${progress.total} fotoğraf hazırlanıyor` : `${n} fotoğraf seçildi`}
          {!progress && known ? <small>{known === n && n === 1 ? 'Sitede zaten var' : `${known} tanesi sitede zaten var`}</small> : null}
        </span>
        {progress ? null : <button type="button" onclick={() => this.selected.clear()}>Temizle</button>}
        {!progress && (this.attrs.onUpload || this.attrs.onPlan) ? <button type="button" onclick={() => { this.showPlan = true; this.planStatus = ''; }}>İleri tarihe planla</button> : null}
        <Button className="Button Button--primary" disabled={!!progress} onclick={() => this.add()}>{progress ? 'Hazırlanıyor' : this.attrs.onUpload && !this.attrs.adding ? 'Şimdi paylaş' : this.attrs.single ? 'Bu fotoğrafı kullan' : n > 1 ? `${n} fotoğrafı ekle` : 'Fotoğrafı ekle'}</Button>
        {progress ? <i className="ArchivePick-progress" style={{ width: (progress.done / progress.total) * 100 + '%' }}></i> : null}
      </div>
    );
  }

  /** Seçilenleri ileri tarihe planlama: başlangıç ve fotoğraflar arası süre */
  planBar(n) {
    if (this.attrs.onPlan) return this.planStep(n);
    return (
      <div className="PhotoPick-bar ArchivePick-plan">
        {this.planning ? <span role="status">{this.planStatus}</span> : [
          <label>İlk paylaşım<input type="datetime-local" value={this.planDate} oninput={(e) => { this.planDate = e.target.value; }} /></label>,
          n > 1 ? <label>Aralık, dakika<input type="number" min="5" max="1440" value={this.planIntervalMin} oninput={(e) => { this.planIntervalMin = e.target.value; }} /></label> : null,
          this.planStatus ? <span role="status">{this.planStatus}</span> : null,
          <button type="button" onclick={() => { this.showPlan = false; this.planStatus = ''; }}>Vazgeç</button>,
        ]}
        <Button className="Button Button--primary" disabled={this.planning || !this.planDate} onclick={() => this.scheduleSelected()}>{this.planning ? 'Planlanıyor' : n > 1 ? `${n} fotoğrafı planla` : 'Fotoğrafı planla'}</Button>
      </div>
    );
  }

  /** Yalnız zaman sorulur; imza, künye ve konu bundan sonraki pencerelerde girilir */
  planStep(n) {
    const { progress } = this.attrs;
    const at = new Date(this.planDate);
    const past = at.getTime() <= Date.now();
    return (
      <div className="PhotoPick-bar ArchivePick-plan">
        {progress ? <span role="status">{`${progress.done}/${progress.total} fotoğraf hazırlanıyor`}</span> : [
          <label>Yayın zamanı<input type="datetime-local" value={this.planDate} oninput={(e) => { this.planDate = e.target.value; }} /></label>,
          past ? <span role="status">Bu zaman geçmiş</span> : null,
          <button type="button" onclick={() => { this.showPlan = false; }}>Vazgeç</button>,
        ]}
        <Button className="Button Button--primary" disabled={!!progress || past || isNaN(at.getTime())} onclick={() => this.add(at)}>{progress ? 'Hazırlanıyor' : n > 1 ? `${n} fotoğrafla devam et` : 'Devam et'}</Button>
        {progress ? <i className="ArchivePick-progress" style={{ width: (progress.done / progress.total) * 100 + '%' }}></i> : null}
      </div>
    );
  }

  view() {
    return (
      <div className={'ArchivePick-browser' + (this.attrs.progress ? ' is-busy' : '')}>
        <label className="PhotoPick-search">
          <i className="fas fa-search"></i>
          <input
            type="text"
            value={this.searchQuery}
            placeholder="Drive’da plaka, dosya ya da klasör ara"
            oninput={(e) => this.type(e.target.value)}
            onkeydown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              clearTimeout(this.searchTimer);
              this.runSearch(this.searchQuery);
            }}
          />
        </label>
        {this.path()}
        {this.body()}
        {this.bar()}
      </div>
    );
  }
}
