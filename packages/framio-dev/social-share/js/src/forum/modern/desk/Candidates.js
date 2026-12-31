import app from 'flarum/forum/app';
import { say, whenLabel } from '../util';
import { Menu, Photo, askIntel, choose, get, icon, intelView, load, makeDraft, patch, post, wall, waiting, work, year } from './shared';

const SIGNAL = { first: 'İlk', last: 'Veda', rare: 'Nadir', transfer: 'El değiştirmiş', milestone: 'Dönüm noktası' };
const BARS = [['story', 'Hikâye', 35], ['visual', 'Görsel', 30], ['pattern', 'Kalıp', 20], ['forum', 'Forum', 10], ['fresh', 'Güncellik', 5]];

export default class Candidates {
  oninit({ attrs }) {
    this.desk = attrs.desk;
    this.target = 'showcase';
    this.era = 'all';
    this.q = '';
    this.shown = 24;
    this.slot = attrs.slot || null; // Takvimde seçilen boş saat
    this.load();
  }
  onremove() { clearTimeout(this.timer); }

  load() {
    const q = this.q.trim();
    return load(this, async (fresh) => {
      const items = await get('/candidates', q ? { limit: 100, q } : { limit: 100, target: this.target });
      if (!fresh()) return;
      this.items = items;
      if (!items.some((c) => c.id === this.sel)) this.sel = null;
    });
  }

  scan(task) {
    return work(this, 'scan', async () => {
      const r = await post('/desk/run', { task });
      say('success', `${r.scanned || 0} gönderiye bakıldı, ${r.created || 0} yeni aday bulundu.`);
      await this.load();
      this.desk.refresh();
    }, 'Tarama tamamlanamadı.');
  }

  change(c, body, text) {
    return work(this, 'c' + c.id, async () => {
      await patch('/candidates/' + c.id, body);
      if (text) say('success', text);
      if (body.status === 'dismissed') { this.items = this.items.filter((x) => x !== c); this.sel = null; } else await this.load();
      this.desk.refresh();
    });
  }

  async draft(c) {
    const body = { candidate_id: c.id, target: this.q.trim() ? (c.target === 'showcase' ? 'showcase' : 'feed') : this.target };
    if (this.slot) body.scheduled_at = this.slot.replace('T', ' ') + ':00';
    const d = await makeDraft(this, 'd' + c.id, body);
    if (!d) return;
    say('success', 'Taslak hazır. Metnine bakıp onaylayabilirsiniz.');
    this.desk.go('calendar', { draft: d.queue_id });
  }

  panel(c) {
    const b = c.score_breakdown || {};
    const firms = Array.isArray(b.firms) && b.firms.length > 1 ? b.firms.join(', ') : c.plate_firms > 1 ? `${c.plate_firms} firma` : '';
    const signs = [b.is_archive ? 'Arşiv' : 'Güncel', b.is_urban ? 'Şehir içi' : '', b.tight_crop ? 'Dar kadraj' : '', c.in_portfolio ? 'Portfolyoda' : '', ...(c.story_signals || []).map((s) => SIGNAL[s] || s)].filter(Boolean);
    const o = b.optical_score;
    const wait = this.busy && this.busy['d' + c.id];
    const busy = this.busy && this.busy['c' + c.id];
    const intel = this.intel && this.intel[c.id];
    return (
      <div className="Sy-panel">
        <a href={app.route('discussion', { id: c.discussion_id })} target="_blank" rel="noopener" title="Konuya git"><Photo src={c.images[0]} full={true} note="Fotoğraf açılamadı" /></a>
        <div className="Sy-panelBody">
          <h3>{c.title}</h3>
          <p className="is-muted">{[c.plate, c.model && !String(c.title).includes(c.model) ? c.model : ''].filter(Boolean).map(year).join(', ')}</p>
          {b.why ? <p>{b.why}</p> : null}
          <div className="Sy-bars">{BARS.filter(([k]) => b[k] != null).map(([k, n, max]) => {
            const top = Math.max(1, Number(b[k]), Number((this.desk.weights() || {})[k] || max));
            return <div><span>{n}</span><i><u style={{ width: (Math.max(0, b[k]) / top) * 100 + '%' }}></u></i><b>{Math.round(b[k])}<small>/{Math.round(top)}</small></b></div>;
          })}</div>
          {o != null ? <div className="Sy-row" title={b.optical_note || ''}><span>Netlik</span><b>{o < 50 ? 'Zayıf' : o < 80 ? 'Orta' : 'İyi'}, {o}</b></div> : null}
          {firms ? <div className="Sy-row"><span>Geçmişi</span><b>{firms}</b></div> : null}
          {b.outdated_firm && b.latest_firm ? <div className="Sy-row"><span>Şimdiki firması</span><b>{b.latest_firm}</b></div> : null}
          <div className="Sy-row"><span>Özelliği</span><b>{signs.join(', ')}</b></div>
          <button type="button" className="Sy-go is-wide" disabled={wait} onclick={() => this.draft(c)}>{wait ? 'Fotoğraf inceleniyor, metin yazılıyor' : this.slot ? `${whenLabel(this.slot)} için taslak hazırla` : 'Taslağı hazırla'}</button>
          <div className="Sy-ends">
            <button type="button" disabled={busy} onclick={() => this.change(c, { showcase_flag: !c.showcase_flag }, c.showcase_flag ? 'Vitrin işareti kaldırıldı.' : 'Vitrin adayı yapıldı.')}>{c.showcase_flag ? 'Vitrinden çıkar' : 'Vitrine al'}</button>
            <button type="button" disabled={intel && intel.wait} onclick={() => askIntel(this, c.id, { candidate_id: c.id })}>Künyeyi araştır</button>
            <button type="button" className="is-muted" disabled={busy} onclick={() => this.change(c, { status: 'dismissed' })}>Geç</button>
          </div>
          {intelView(intel)}
        </div>
      </div>
    );
  }

  view() {
    const search = this.q.trim();
    const all = (this.items || []).filter((c) => { const old = !!(c.score_breakdown && c.score_breakdown.is_archive); return this.era === 'all' || (this.era === 'archive') === old; });
    const list = all.slice(0, this.shown);
    const sel = all.find((c) => c.id === this.sel) || all[0];
    const scanning = this.busy && this.busy.scan;
    return (
      <div>
        <div className="Sy-filter">
          {search ? <span className="is-muted">Bütün adaylarda aranıyor</span> : choose([['showcase', 'Vitrin'], ['feed', 'Yayın']], this.target, (k) => { this.target = k; this.shown = 24; this.sel = null; this.load(); }, 'Hesap')}
          <u></u>
          {choose([['all', 'Tümü'], ['fresh', 'Güncel'], ['archive', 'Arşiv']], this.era, (k) => { this.era = k; this.shown = 24; }, 'Dönem')}
          <u></u>
          <label className="Sy-search">{icon('fas fa-search')}<input type="search" placeholder="Firma, plaka ya da model ara" value={this.q} oninput={(e) => { this.q = e.target.value; clearTimeout(this.timer); this.timer = setTimeout(() => this.load(), 400); }} /></label>
          <Menu className="Sy-link is-end" right={true} disabled={scanning} label={scanning ? 'Taranıyor' : 'Fotoğrafları tara'} items={[['Son 30 gün', () => this.scan('scan')], ['Bütün arşiv', () => this.scan('scan_all')]]} />
        </div>
        {this.slot ? <p className="Sy-slot">{whenLabel(this.slot)} için bir fotoğraf seçin. <button type="button" className="Sy-link" onclick={() => (this.slot = null)}>Vazgeç</button></p> : null}
        {this.state !== 'ok' ? waiting(this, () => this.load()) : !all.length ? (
          <p className="Sy-note">{search ? 'Bu aramayla aday bulunamadı.' : this.era !== 'all' ? 'Bu dönemden aday yok.' : 'Henüz aday yok. Fotoğrafları tarayınca paylaşmaya değer olanlar burada dizilir.'}</p>
        ) : (
          <div className="Sy-two">
            <div className="Sy-wall">
              {wall(list, (c) => c.images[0], (c) => (
                <button type="button" className={'Sy-pic' + (c === sel ? ' is-on' : '')} aria-pressed={String(c === sel)} onclick={() => (this.sel = c.id)}>
                  <Photo src={c.images[0]} note="Fotoğraf açılamadı" />
                  <span><span><b>{c.company || c.title}</b><small>{c.company ? c.model || c.plate : c.plate}</small></span><em title="Puan">{Math.round(c.score)}</em></span>
                </button>
              ))}
              {all.length > this.shown ? <button type="button" className="Sy-soft" onclick={() => (this.shown += 24)}>Daha fazla göster</button> : null}
            </div>
            <aside className="is-sticky">{sel ? this.panel(sel) : null}</aside>
          </div>
        )}
      </div>
    );
  }
}
