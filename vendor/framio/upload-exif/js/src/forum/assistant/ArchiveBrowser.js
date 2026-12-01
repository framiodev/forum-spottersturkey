import app from 'flarum/forum/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import drive from './drive';
import folder from './folder';
import { parseArchivePath, localStamp } from './planner';
import { searchIndex } from './findex';

const api = (path) => app.forum.attribute('apiUrl') + path;

/**
 * Framio Asistan Klasör & Fotoğraf Gezgini:
 * Bağlı Google Drive ve yerel klasörlerin içinde gezinme, önizleme ızgarası,
 * çoklu fotoğraf seçimi ve tek tıkla "Paylaş" / "İçeriği Planla" akışı.
 */
export default class ArchiveBrowser extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.crumbs = []; // [{ kind: 'drive'|'local', id, name, handle, path }]
    this.dirs = [];
    this.images = [];
    this.loading = false;
    this.error = '';
    this.selected = new Map(); // key -> { kind, id, name, path, file, thumb }
    this.showPlan = false;
    this.planDate = this.defaultDateTime();
    this.planIntervalMin = 60; // birden fazla fotoğraf varsa aralarındaki dakika
    this.planning = false;
    this.planStatus = '';
    this.objectUrls = [];
    this.searchQuery = '';
    this.searching = false;
    this.searchTimer = null;
  }

  async runSearch(q) {
    const term = String(q || '').trim();
    this.searchQuery = term;
    if (!term) {
      this.searching = false;
      if (this.crumbs.length) this.openNode(this.crumbs[this.crumbs.length - 1], this.crumbs.length - 1);
      else {
        this.dirs = [];
        this.images = [];
        m.redraw();
      }
      return;
    }
    this.searching = true;
    this.loading = true;
    this.error = '';
    this.dirs = [];
    this.images = [];
    m.redraw();

    try {
      const seenKeys = new Set();
      // 1) Google Drive'da doğrudan dosya ve klasör adı araması
      if (drive.roots().length) {
        const safe = term.replace(/'/g, "\\'");
        const res = await (
          await drive.request(
            'https://www.googleapis.com/drive/v3/files?' +
              new URLSearchParams({
                q: `name contains '${safe}' and trashed=false`,
                fields: 'files(id,name,mimeType,thumbnailLink,parents)',
                pageSize: '80',
              })
          )
        ).json();
        for (const f of res.files || []) {
          if (f.mimeType === 'application/vnd.google-apps.folder') {
            this.dirs.push({ kind: 'drive', id: f.id, name: f.name, path: f.name });
          } else if (String(f.mimeType || '').startsWith('image/')) {
            const key = 'drive|' + f.id;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            this.images.push({ key, kind: 'drive', id: f.id, name: f.name, path: f.name, thumb: f.thumbnailLink || '' });
          }
        }
      }
      // 2) Yerel hızlı arama indeksi (findex)
      const localHits = await searchIndex({ query: term, limit: 40 });
      for (const h of localHits) {
        const key = (h.source || 'local') + '|' + (h.id || h.path || h.name);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        if (h.source === 'drive' && h.id) {
          this.images.push({ key, kind: 'drive', id: h.id, name: h.name, path: h.path || h.name, thumb: '' });
        }
      }
    } catch (e) {
      this.error = (e && e.message) || 'Arama sırasında hata oluştu.';
    }
    this.loading = false;
    m.redraw();
  }

  onremove() {
    this.objectUrls.forEach((u) => URL.revokeObjectURL(u));
    this.objectUrls = [];
  }

  defaultDateTime() {
    const d = new Date(Date.now() + 3600 * 1000);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`;
  }

  async openNode(node, crumbIndex = -1) {
    this.loading = true;
    this.error = '';
    this.dirs = [];
    this.images = [];
    if (crumbIndex >= 0) this.crumbs = this.crumbs.slice(0, crumbIndex + 1);
    else this.crumbs.push(node);
    m.redraw();

    try {
      if (node.kind === 'drive') {
        const q = `'${node.id}' in parents and trashed=false`;
        const res = await (
          await drive.request(
            'https://www.googleapis.com/drive/v3/files?' +
              new URLSearchParams({
                q,
                fields: 'files(id,name,mimeType,thumbnailLink,modifiedTime)',
                pageSize: '200',
                orderBy: 'folder,name',
              })
          )
        ).json();
        const files = res.files || [];
        files.forEach((f) => {
          const fullPath = node.path + '/' + f.name;
          if (f.mimeType === 'application/vnd.google-apps.folder') {
            this.dirs.push({ kind: 'drive', id: f.id, name: f.name, path: fullPath });
          } else if (String(f.mimeType || '').startsWith('image/')) {
            this.images.push({
              key: 'drive|' + f.id,
              kind: 'drive',
              id: f.id,
              name: f.name,
              path: fullPath,
              thumb: f.thumbnailLink || '',
            });
          }
        });
      } else if (node.kind === 'local' && node.handle) {
        const perm = await node.handle.queryPermission({ mode: 'read' });
        if (perm !== 'granted') {
          const req = await node.handle.requestPermission({ mode: 'read' });
          if (req !== 'granted') throw new Error('Klasöre okuma izni verilmedi.');
        }
        for await (const entry of node.handle.values()) {
          if (entry.name.startsWith('.')) continue;
          const fullPath = node.path + '/' + entry.name;
          if (entry.kind === 'directory') {
            this.dirs.push({ kind: 'local', name: entry.name, handle: entry, path: fullPath });
          } else if (/\.(jpe?g|png|webp)$/i.test(entry.name)) {
            const file = await entry.getFile();
            const url = URL.createObjectURL(file);
            this.objectUrls.push(url);
            this.images.push({
              key: 'local|' + fullPath,
              kind: 'local',
              name: entry.name,
              path: fullPath,
              file,
              thumb: url,
            });
          }
        }
        this.dirs.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
        this.images.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
      }
    } catch (e) {
      this.error = (e && e.message) || 'Klasör içeriği okunamadı.';
    }
    this.loading = false;
    m.redraw();
  }

  toggleSelect(img) {
    if (this.selected.has(img.key)) this.selected.delete(img.key);
    else this.selected.set(img.key, img);
    m.redraw();
  }

  async scheduleSelected() {
    const items = Array.from(this.selected.values());
    if (!items.length || this.planning) return;
    this.planning = true;
    this.planStatus = `0/${items.length} fotoğraf hazırlanıyor…`;
    m.redraw();

    const start = new Date(this.planDate);
    const interval = Math.max(5, Number(this.planIntervalMin) || 60);
    const wm = (app.session.user && app.session.user.preferences() && app.session.user.preferences().framio_assistant_watermark) || 'none';
    const theme = app.forum.attribute('framio-upload-exif.kunye_theme') || 'classic';
    const planPayload = [];

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      this.planStatus = `${i + 1}/${items.length} yükleniyor: ${it.name}…`;
      m.redraw();
      try {
        const file = it.file || (await drive.download(it.id, it.name));
        const parsed = parseArchivePath(it.path, it.name) || {};
        const routeRes = await app.request({
          method: 'POST',
          url: api('/framio-assistant/route'),
          body: {
            plate: parsed.plate || '',
            brand: parsed.brand || '',
            model: parsed.model || '',
            company: parsed.company || '',
            year: parsed.year ? Number(parsed.year) : null,
            hint: it.path,
          },
        });
        const topic = (routeRes && routeRes.suggestions && routeRes.suggestions[0]) || null;
        if (!topic) continue;

        const bbcode = await this.attrs.onUpload(file, wm);
        const lines = [];
        const l1 = [parsed.company, parsed.plate].filter(Boolean).join(' | ');
        const l2 = [parsed.brand, parsed.model].filter(Boolean).join(' ');
        const yy = parsed.year ? "'" + String(parsed.year).slice(-2) : '';
        const l3 = [parsed.location, yy].filter(Boolean).join(' / ');
        [l1, l2, l3].forEach((l) => l && lines.push(`- **${l}**`));
        const kunye = lines.length ? `[framio-kunye theme="${theme}"]\n${lines.join('\n')}\n[/framio-kunye]` : '';

        const pubDate = new Date(start.getTime() + i * interval * 60000);
        planPayload.push({
          discussion_id: topic.discussion_id,
          content: [bbcode, kunye].filter(Boolean).join('\n\n'),
          label: `${it.name} → ${topic.title}`,
          publish_at: localStamp(pubDate),
        });
      } catch (e) {}
    }

    if (planPayload.length) {
      try {
        const res = await app.request({
          method: 'POST',
          url: api('/framio-assistant/schedule'),
          body: { items: planPayload },
        });
        this.planStatus = `${res.count || planPayload.length} fotoğraf başarıyla planlandı!`;
        this.selected.clear();
        this.showPlan = false;
      } catch (e) {
        this.planStatus = 'Plan kaydedilemedi.';
      }
    } else {
      this.planStatus = 'Uygun başlık bulunamadığı için plan oluşturulamadı.';
    }
    this.planning = false;
    m.redraw();
  }

  view() {
    const driveRoots = drive.roots();
    const localRoots = (folder.list || []).filter((f) => f.enabled !== false);
    const selCount = this.selected.size;

    return (
      <div className="FramioAssistant-browser">
        <div className="FramioAssistant-crumbs" style="justify-content:space-between;">
          <div style="display:flex;align-items:center;flex-wrap:wrap;gap:2px;">
            <button
              type="button"
              className="FramioAssistant-crumb"
              onclick={() => {
                this.crumbs = [];
                this.dirs = [];
                this.images = [];
                this.searchQuery = '';
                this.searching = false;
                this.error = '';
                m.redraw();
              }}
            >
              <i className="fas fa-hdd"></i> Kaynaklar
            </button>
            {this.crumbs.map((c, idx) => (
              <span>
                <i className="fas fa-chevron-right" style="opacity:.4;margin:0 4px;font-size:10px;"></i>
                <button
                  type="button"
                  className="FramioAssistant-crumb"
                  onclick={() => {
                    this.searchQuery = '';
                    this.searching = false;
                    this.openNode(c, idx);
                  }}
                >
                  {c.name}
                </button>
              </span>
            ))}
          </div>
          <div style="display:flex;align-items:center;gap:6px;min-width:200px;">
            <input
              type="search"
              className="FormControl"
              style="padding:5px 10px;font-size:12.5px;border-radius:99px;height:30px;"
              placeholder="Dosya, plaka veya klasör ara…"
              value={this.searchQuery}
              oninput={(e) => {
                const v = e.target.value;
                this.searchQuery = v;
                clearTimeout(this.searchTimer);
                this.searchTimer = setTimeout(() => this.runSearch(v), 350);
              }}
              onkeydown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  clearTimeout(this.searchTimer);
                  this.runSearch(this.searchQuery);
                }
              }}
            />
          </div>
        </div>

        {selCount > 0 ? (
          <div className="FramioAssistant-selBar">
            <span>
              <strong>{selCount}</strong> fotoğraf seçildi
            </span>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <Button
                className="Button Button--primary"
                onclick={() => {
                  const arr = Array.from(this.selected.values());
                  this.selected.clear();
                  if (this.attrs.onShareSelected) this.attrs.onShareSelected(arr);
                }}
              >
                <i className="fas fa-share"></i> Paylaş ({selCount})
              </Button>
              <Button className="Button" onclick={() => (this.showPlan = !this.showPlan)}>
                <i className="far fa-calendar-alt"></i> İçeriği Planla ({selCount})
              </Button>
              <Button
                className="Button"
                onclick={() => {
                  this.selected.clear();
                  this.showPlan = false;
                  m.redraw();
                }}
              >
                Temizle
              </Button>
            </div>
          </div>
        ) : null}

        {this.showPlan && selCount > 0 ? (
          <div className="FramioAssistant-planBox">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <label style="font-size:12px;">
                Başlangıç:
                <input
                  type="datetime-local"
                  className="FormControl"
                  style="width:auto;display:inline-block;margin-left:6px;"
                  value={this.planDate}
                  oninput={(e) => (this.planDate = e.target.value)}
                />
              </label>
              {selCount > 1 ? (
                <label style="font-size:12px;">
                  Aralık (dk):
                  <input
                    type="number"
                    min="5"
                    max="1440"
                    className="FormControl"
                    style="width:74px;display:inline-block;margin-left:6px;"
                    value={this.planIntervalMin}
                    oninput={(e) => (this.planIntervalMin = e.target.value)}
                  />
                </label>
              ) : null}
              <Button className="Button Button--primary" loading={this.planning} onclick={() => this.scheduleSelected()}>
                Planı Kaydet
              </Button>
            </div>
          </div>
        ) : null}

        {this.planStatus ? <div style="padding:6px 12px;font-size:12px;color:var(--primary-color);">{this.planStatus}</div> : null}
        {this.error ? <div style="padding:10px 14px;color:#d93025;font-size:13px;">{this.error}</div> : null}

        <div className="FramioAssistant-browserBody">
          {this.loading ? (
            <div style="padding:24px;text-align:center;opacity:.7;">
              <i className="fas fa-spinner fa-spin"></i> {this.searching ? 'Aranıyor…' : 'Klasör okunuyor…'}
            </div>
          ) : !this.crumbs.length && !this.searching ? (
            <div className="FramioAssistant-dirList">
              {driveRoots.map((d) => (
                <button
                  type="button"
                  className="FramioAssistant-dirItem"
                  onclick={() => this.openNode({ kind: 'drive', id: d.id, name: d.name, path: d.name })}
                >
                  <i className="fab fa-google-drive"></i>
                  <span>{d.name}</span>
                </button>
              ))}
              {localRoots.map((f) => (
                <button
                  type="button"
                  className="FramioAssistant-dirItem"
                  onclick={() => this.openNode({ kind: 'local', name: f.name, handle: f.handle, path: f.name })}
                >
                  <i className="fas fa-folder"></i>
                  <span>{f.name}</span>
                </button>
              ))}
              {!driveRoots.length && !localRoots.length ? (
                <div style="padding:20px;opacity:.7;font-size:13px;">Henüz bağlı klasör yok. Üstteki "Kaynak ekle" butonundan Google Drive veya yerel klasör bağlayabilirsiniz.</div>
              ) : null}
            </div>
          ) : (
            <div>
              {this.dirs.length ? (
                <div className="FramioAssistant-dirList">
                  {this.dirs.map((d) => (
                    <button type="button" className="FramioAssistant-dirItem" onclick={() => this.openNode(d)}>
                      <i className="fas fa-folder" style="color:#f2b632;"></i>
                      <span>{d.name}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              {this.images.length ? (
                <div>
                  <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 4px 4px;font-size:12px;opacity:.75;">
                    <span>{this.images.length} fotoğraf</span>
                    <button
                      type="button"
                      className="Button Button--link"
                      style="padding:0;font-size:12px;"
                      onclick={() => {
                        this.images.forEach((img) => this.selected.set(img.key, img));
                        m.redraw();
                      }}
                    >
                      Bu klasördekilerin tümünü seç
                    </button>
                  </div>
                  <div className="FramioAssistant-imgGrid">
                    {this.images.map((img) => {
                      const isSel = this.selected.has(img.key);
                      return (
                        <div className={'FramioAssistant-imgCard' + (isSel ? ' is-sel' : '')} onclick={() => this.toggleSelect(img)} title={img.name}>
                          {img.thumb ? <img src={img.thumb} alt={img.name} loading="lazy" /> : <i className="far fa-image"></i>}
                          <span className="FramioAssistant-imgCheck">
                            <i className={isSel ? 'fas fa-check-circle' : 'far fa-circle'}></i>
                          </span>
                          <span className="FramioAssistant-imgName">{img.name}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : !this.dirs.length ? (
                <div style="padding:20px;opacity:.65;font-size:13px;">Bu klasör boş.</div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    );
  }
}
