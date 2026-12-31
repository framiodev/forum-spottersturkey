import app from 'flarum/forum/app';
import { say } from '../util';
import { Menu, Photo, askIntel, dayKey, get, hour, icon, intelView, load, makeDraft, outside, parse, post, waiting, work, year } from './shared';

const TYPES = {
  danisman: ['fas fa-compass', 'Büyüme önerisi'], cekim_gorevi: ['fas fa-camera', 'Çekim görevi'], gunun_onerisi: ['fas fa-sun', 'Günün önerisi'],
  seri: ['fas fa-layer-group', 'Seri fikri'], takip: ['fas fa-comments', 'Takip gönderisi'], vitrine_tasi: ['fas fa-arrow-up', 'Vitrine taşı'],
  format: ['fas fa-film', 'Biçim önerisi'], profil: ['fas fa-user-check', 'Profil'], dusuk: ['fas fa-chart-line', 'Beklenenin altında kaldı'],
  isbirligi: ['fas fa-handshake', 'İş birliği'], gundem: ['fas fa-bolt', 'Gündem'],
};
const STATE = { draft: 'Onayınızı bekliyor', pending: 'Planlandı', success: 'Yayınlandı', failed: 'Paylaşılamadı' };
/** Başlığın başındaki tür adı satırda zaten yazıyor */
const lean = (t) => String(t || '').replace(/^(Beklenenin altında|İş birliği fırsatı|Çekim görevi|Günün önerisi)\s*:\s*/i, '');

export default class Today {
  oninit({ attrs }) { this.desk = attrs.desk; this.load(); }

  load() {
    return load(this, async (fresh) => {
      const [recs, cal, inbox] = await Promise.all([get('/desk/recommendations'), get('/desk/calendar'), get('/desk/inbox', { status: 'new' })]);
      let hero = recs.find((r) => r.type === 'gunun_onerisi' && r.payload && r.payload.candidate_id);
      let top = null;
      if (!hero) top = (await get('/candidates', { limit: 1 }))[0] || null;
      if (fresh()) Object.assign(this, { recs, items: cal.items, accounts: cal.accounts, inbox, hero, top });
    });
  }

  ask(path, body, done) {
    return work(this, 'ask', async () => { const r = await post(path, body); say('success', done(r)); await this.load(); this.desk.refresh(); }, 'Öneri alınamadı.');
  }

  close(r, status) { return work(this, 'rec' + r.id, async () => { await post('/desk/recommendations', { id: r.id, status }); this.recs = this.recs.filter((x) => x !== r); if (this.hero === r) this.hero = null; this.desk.refresh(); }); }

  async draft(r, body) {
    const d = await makeDraft(this, 'draft' + r.id, body);
    if (!d) return;
    if (r.payload) await post('/desk/recommendations', { id: r.id, status: 'done' }).catch(() => {});
    say('success', 'Taslak hazır. Metnine bakıp onaylayabilirsiniz.');
    this.desk.go('calendar', { draft: d.queue_id });
  }

  heroView() {
    const r = this.hero;
    const c = this.top;
    if (!r && !c) {
      return (
        <div className="Sy-day is-empty"><div>
          <h3>Bugün için öneri yok</h3>
          <p>Forumdaki fotoğrafları tarayınca paylaşmaya değer olanlar burada görünür.</p>
          <div className="Sy-inline"><button type="button" className="Sy-go" onclick={() => this.desk.go('candidates')}>Adaylara git</button></div>
        </div></div>
      );
    }
    const p = r ? r.payload : {};
    const key = r || c;
    const photo = r ? p.image : (c.images || [])[0];
    const at = parse(p.scheduled_at);
    const acc = this.desk.account(p.target || (c && c.target));
    const wait = this.busy && this.busy['draft' + key.id];
    return (
      <div className="Sy-day">
        <div className="Sy-dayPhoto">{photo ? <Photo src={photo} full={true} note="Fotoğraf açılamadı" /> : icon('fas fa-sun')}</div>
        <div>
          <h3>{r ? lean(r.title) : c.company || c.title}</h3>
          <p className="is-muted">{r ? p.plate : [c.model, c.plate].filter(Boolean).map((v) => year(v)).join(', ')}</p>
          <p>{r ? r.body : (c.score_breakdown && c.score_breakdown.why) || 'Adaylar arasında en yüksek puanı bu fotoğraf aldı.'}</p>
          {at || acc ? <p className="Sy-dayWhen">{[at ? `${dayKey(at) === dayKey(new Date()) ? 'Bugün' : at.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })} ${hour(at)}` : '', acc ? '@' + acc.name : ''].filter(Boolean).join(', ')}</p> : null}
          <div className="Sy-inline">
            <button type="button" className="Sy-go" disabled={wait} onclick={() => this.draft(key, r ? { candidate_id: p.candidate_id, target: p.target, scheduled_at: p.scheduled_at } : { candidate_id: c.id, target: c.target === 'showcase' ? 'showcase' : 'feed' })}>{wait ? 'Metin yazılıyor' : 'Taslağı hazırla'}</button>
            {r ? <button type="button" className="Sy-soft" disabled={wait} onclick={() => this.close(r, 'dismissed')}>Geç</button> : <button type="button" className="Sy-soft" onclick={() => this.desk.go('candidates')}>Adaylara bak</button>}
          </div>
        </div>
      </div>
    );
  }

  row(r) {
    const [ic, name] = TYPES[r.type] || ['fas fa-lightbulb', 'Öneri'];
    const p = r.payload || {};
    const wait = this.busy && this.busy['draft' + r.id];
    const intel = this.intel && this.intel[r.id];
    return (
      <div className="Sy-todo" key={r.id}>
        <div className="Sy-todoPhoto">{p.image ? <Photo src={p.image} /> : icon(ic)}</div>
        <div className="Sy-todoText">
          <h4>{name}</h4>
          <p><b>{lean(r.title)}</b></p>
          <p className="is-muted">{r.body}</p>
          <div className="Sy-inline">
            {p.candidate_id && (r.type === 'vitrine_tasi' || r.type === 'gunun_onerisi') ? <button type="button" className="Sy-link" disabled={wait} onclick={() => this.draft(r, r.type === 'vitrine_tasi' ? { candidate_id: p.candidate_id, target: 'showcase', promotion: true } : { candidate_id: p.candidate_id, target: p.target, scheduled_at: p.scheduled_at })}>{wait ? 'Metin yazılıyor' : r.type === 'vitrine_tasi' ? 'Vitrin taslağı hazırla' : 'Taslağı hazırla'}</button> : null}
            {outside(p.permalink, 'Gönderiyi aç')}
            {outside(p.reference, 'Kaynağı aç')}
            {p.discussion_id ? <a className="Sy-link" href={app.route('discussion', { id: p.discussion_id })} target="_blank" rel="noopener">Konuya git</a> : null}
            {p.candidate_id ? <button type="button" className="Sy-link" disabled={intel && intel.wait} onclick={() => askIntel(this, r.id, { candidate_id: p.candidate_id, plate: p.plate || null, company: p.company || null, model: p.model || null, title: r.title })}>Künyeyi araştır</button> : null}
          </div>
          {intelView(intel)}
        </div>
        <div className="Sy-todoEnd"><button type="button" onclick={() => this.close(r, 'done')}>Yapıldı</button><button type="button" className="is-muted" onclick={() => this.close(r, 'dismissed')}>Geç</button></div>
      </div>
    );
  }

  view() {
    if (this.state !== 'ok') return waiting(this, () => this.load());
    const now = dayKey(new Date());
    const today = this.items.filter((i) => i.scheduled_at && String(i.scheduled_at).slice(0, 10) === now);
    const rank = { soru: 0, marka: 1, bilgi: 2, diger: 3 };
    const asks = this.inbox.filter((i) => i.kind === 'comment' && i.category !== 'spam').sort((a, b) => (rank[a.category] ?? 4) - (rank[b.category] ?? 4)).slice(0, 4);
    const recs = this.recs.filter((r) => r !== this.hero);
    const asking = this.busy && this.busy.ask;
    return (
      <div className="Sy-two">
        <div>
          <div className="Sy-sec"><h2>{this.hero || !this.top ? 'Günün önerisi' : 'Öne çıkan aday'}</h2></div>
          {this.heroView()}
          <div className="Sy-sec is-next"><h2>Yapılacaklar</h2>
            <Menu className="Sy-link is-end" right={true} disabled={asking} label={asking ? 'Hazırlanıyor' : 'Yeni öneri iste'} items={[
              ['Hesabı büyütme önerileri', () => this.ask('/desk/advise', {}, (r) => `${(r || []).length} yeni öneri geldi.`)],
              ['Sektör gündemi ve çekim fikirleri', () => this.ask('/desk/trends', {}, (r) => `${(r || []).length} gündem maddesi bulundu.`)],
              ['İstatistiklerden önerileri yenile', () => this.ask('/desk/run', { task: 'actions' }, () => 'Öneriler yenilendi.')],
            ]} />
          </div>
          {recs.length ? m.fragment({}, recs.map((r) => this.row(r))) : <p className="Sy-note">Bekleyen iş yok. Yeni istatistikler geldikçe öneriler burada görünür.</p>}
        </div>
        <aside>
          <div className="Sy-sec"><h2>Bugün yayında</h2><button type="button" className="Sy-link is-end" onclick={() => this.desk.go('calendar')}>Takvim</button></div>
          {today.length ? today.map((i) => {
            const img = [].concat(i.images || []).map((u) => (typeof u === 'string' ? u : u && u.url)).filter(Boolean)[0];
            return (
              <button type="button" className="Sy-line" onclick={() => this.desk.go('calendar', { item: i.id })}>
                <b>{hour(parse(i.scheduled_at))}</b><Photo src={img} />
                <span><b>{String(i.message || 'Hikâye').split('\n')[0]}</b><small className={i.status === 'draft' || i.status === 'failed' ? 'is-red' : ''}>{STATE[i.status] || i.status}</small></span>
              </button>
            );
          }) : <p className="Sy-note">Bugün için planlanmış bir paylaşım yok.</p>}
          <div className="Sy-sec is-next"><h2>Cevap bekleyenler</h2><button type="button" className="Sy-link is-end" onclick={() => this.desk.go('inbox')}>Tümü</button></div>
          {asks.length ? asks.map((i) => (
            <button type="button" className="Sy-ask" onclick={() => this.desk.go('inbox', { message: i.id })}>
              <span className="Sy-face">{(i.username || '?')[0].toLocaleUpperCase('tr-TR')}</span><span><b>{i.username || 'Instagram üyesi'}</b><span>{i.text}</span></span>
            </button>
          )) : <p className="Sy-note">Cevap bekleyen yorum yok.</p>}
        </aside>
      </div>
    );
  }
}
