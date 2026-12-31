import app from 'flarum/forum/app';
import ShareModal from '../../components/ShareModal';
import { errorText, isPast, say } from '../util';
import { DAYS, MONTHS, Photo, dayKey, get, hour, icon, isoDay, load, nf, parse, pickMenu, plusDays, post, toInput, waiting, work } from './shared';

const STATE = { draft: 'Onay bekliyor', pending: 'Planlandı', success: 'Yayınlandı', failed: 'Paylaşılamadı' };
const NET = { instagram: 'Instagram', facebook: 'Facebook', threads: 'Threads', instagram_story: 'Instagram hikâyesi', facebook_story: 'Facebook hikâyesi', story: 'Hikâye' };

/** Aynı fotoğrafın küçük ve imzalı kopyaları bir kez görünür */
const photos = (i) => {
  const seen = new Set();
  return [].concat(i.images || []).map((u) => (typeof u === 'string' ? u : u && u.url)).filter(Boolean).filter((u) => {
    let name = u.split('?')[0].split('/').pop();
    try { name = decodeURIComponent(name); } catch (e) {}
    const key = name.toLowerCase().replace(/^thumb_/, '').replace(/(_thumb|_wm|_preview|-1024|-1920)(?=\.\w+$)/, '');
    return seen.has(key) ? false : seen.add(key);
  });
};
const headline = (i) => String(i._msg || i.message || '').split('\n').find((l) => l.trim()) || 'Metinsiz';
const monday = (d) => plusDays(d, 1 - isoDay(d));

export default class Calendar {
  oninit({ attrs }) {
    this.desk = attrs.desk;
    this.week = monday(new Date());
    this.acc = '';
    this.sel = attrs.draft || attrs.item || null;
    this.load(true);
  }

  load(jump) {
    const from = dayKey(this.week < monday(new Date()) ? this.week : plusDays(new Date(), -7));
    return load(this, async (fresh) => {
      const d = await get('/desk/calendar', { from });
      if (!fresh()) return;
      // Yazılmış ama onaylanmamış değişiklikler yenilemede kaybolmasın
      const old = new Map((this.items || []).map((i) => [i.id, i]));
      this.accounts = d.accounts || [];
      this.items = (d.items || []).map((i) => { const o = old.get(i.id) || {}; return { ...i, _msg: o._msg, _at: o._at, _acc: o._acc }; });
      const s = this.items.find((i) => i.id === this.sel);
      if (jump && s && s.status !== 'draft' && s.scheduled_at) this.week = monday(parse(s.scheduled_at));
    });
  }

  move(n) { this.week = n ? plusDays(this.week, n * 7) : monday(new Date()); this.load(); }
  name(ig) { const a = this.accounts.find((x) => String(x.ig_id) === String(ig)); return a ? '@' + a.name : ''; }

  approve(i, force) {
    const at = i._at === undefined ? toInput(i.scheduled_at) : i._at;
    return work(this, 'i' + i.id, async () => {
      const body = { message: i._msg === undefined ? i.message : i._msg, scheduled_at: at ? at.replace('T', ' ') + ':00' : null, ig_id: i._acc || i.ig_id };
      if (force) body.story_exception = true;
      try { await post(`/drafts/${i.id}/approve`, body); }
      catch (e) {
        const why = errorText(e, '');
        if (e.status === 409 && !force && /plaka/i.test(why) && confirm(why + '\n\nYine de planlansın mı?')) await post(`/drafts/${i.id}/approve`, { ...body, story_exception: true });
        else throw e;
      }
      const d = parse(at);
      say('success', d ? `${d.getDate()} ${MONTHS[d.getMonth()]} ${hour(d)} için planlandı.` : 'Planlandı.');
      delete i._msg;
      this.sel = null;
      await this.load();
      this.desk.refresh();
    }, 'Taslak planlanamadı.');
  }

  reject(i) {
    if (!confirm('Taslak silinecek, fotoğraf adaylara geri dönecek. Devam edilsin mi?')) return;
    work(this, 'i' + i.id, async () => { await post(`/drafts/${i.id}/approve`, { action: 'reject' }); this.sel = null; await this.load(); this.desk.refresh(); }, 'Taslak silinemedi.');
  }

  open(i, urls) {
    work(this, 'open', async () => {
      const p = i.post_id ? await app.store.find('posts', i.post_id).catch(() => null) : null;
      app.modal.show(ShareModal, { post: p, images: urls, initialMessage: i._msg === undefined ? i.message : i._msg, initialIgId: i._acc || i.ig_id, initialSchedule: i._at === undefined ? toInput(i.scheduled_at) : i._at, canGoBack: false });
    });
  }

  panel(i) {
    const urls = photos(i);
    const main = Math.min(i._photo || 0, urls.length - 1);
    const draft = i.status === 'draft';
    const busy = this.busy && this.busy['i' + i.id];
    const at = i._at === undefined ? toInput(i.scheduled_at) : i._at;
    const msg = i._msg === undefined ? i.message : i._msg;
    const d = parse(i.scheduled_at);
    return (
      <div className="Sy-panel" key={i.id}>
        <Photo src={urls[main]} full={true} note="Fotoğraf açılamadı" />
        {urls.length > 1 ? <div className="Sy-strip">{urls.map((u, x) => <button type="button" className={x === main ? 'is-on' : ''} aria-label={`${x + 1}. fotoğraf`} onclick={() => (i._photo = x)}><Photo src={u} /></button>)}</div> : null}
        <div className="Sy-panelBody">
          {draft ? [
            <textarea className="Sy-write" aria-label="Gönderi metni" value={msg} disabled={busy} oncreate={({ dom }) => grow(dom)} oninput={(e) => { i._msg = e.target.value; grow(e.target); }}></textarea>,
            <p className={'Sy-count' + (Array.from(msg || '').length > 2200 ? ' is-red' : '')}>{nf(Array.from(msg || '').length)} / 2.200</p>,
            <div className="Sy-row"><span>Hesap</span>{pickMenu(this.accounts.map((a) => [String(a.ig_id), '@' + a.name]), String(i._acc || i.ig_id), (k) => (i._acc = k), { right: true })}</div>,
            <label className="Sy-row"><span>Ne zaman</span><input type="datetime-local" value={at} oninput={(e) => (i._at = e.target.value)} /></label>,
            <button type="button" className="Sy-go is-wide" disabled={busy || !String(msg || '').trim() || isPast(at) || Array.from(msg || '').length > 2200} onclick={() => this.approve(i)}>{busy ? 'Planlanıyor' : isPast(at) ? 'Seçtiğiniz saat geçti' : 'Onayla ve planla'}</button>,
            <div className="Sy-ends"><button type="button" onclick={() => this.open(i, urls)}>Paylaşma ekranında aç</button><button type="button" className="is-red" disabled={busy} onclick={() => this.reject(i)}>Reddet</button></div>,
          ] : [
            <p className="Sy-said">{i.message || 'Metinsiz paylaşım'}</p>,
            <div className="Sy-row"><span>Durum</span><b className={i.status === 'failed' ? 'is-red' : ''}>{STATE[i.status] || i.status}</b></div>,
            this.name(i.ig_id) ? <div className="Sy-row"><span>Hesap</span><b>{this.name(i.ig_id)}</b></div> : null,
            NET[i.platform] ? <div className="Sy-row"><span>Nerede</span><b>{NET[i.platform]}</b></div> : null,
            d ? <div className="Sy-row"><span>Ne zaman</span><b>{d.getDate()} {MONTHS[d.getMonth()]} {hour(d)}</b></div> : null,
          ]}
        </div>
      </div>
    );
  }

  day(d) {
    const k = dayKey(d);
    const items = this.items.filter((i) => i.scheduled_at && String(i.scheduled_at).slice(0, 10) === k && (!this.acc || String(i.ig_id) === this.acc));
    // Takipçilerin en etkin olduğu, henüz boş saatler
    const free = [];
    this.desk.accounts().filter((a) => (this.acc ? String(a.ig_id) === this.acc : a.role)).forEach((a) => (a.best_slots || []).forEach((s) => {
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), s.hour);
      if (s.day !== isoDay(d) || t <= new Date() || items.some((i) => Math.abs(parse(i.scheduled_at) - t) < 2 * 3600000) || free.some((f) => f.h === s.hour)) return;
      free.push({ h: s.hour, at: `${k}T${String(s.hour).padStart(2, '0')}:00` });
    }));
    return (
      <div className={k === dayKey(new Date()) ? 'is-today' : ''}>
        <p><b>{d.getDate()}</b>{DAYS[isoDay(d)]}</p>
        {items.map((i) => (
          <button type="button" className={`Sy-event is-${i.status}${i.id === this.sel ? ' is-on' : ''}`} title={headline(i)} onclick={() => (this.sel = i.id)}>
            <Photo src={photos(i)[0]} /><b>{hour(parse(i.scheduled_at))}</b><span>{/story/.test(i.platform || '') && i.status === 'pending' ? 'Hikâye' : STATE[i.status] || i.status}</span>
          </button>
        ))}
        {free.slice(0, 2).map((f) => <button type="button" className="Sy-free" title="Bu saat için aday seçin" onclick={() => this.desk.go('candidates', { slot: f.at })}><b>{String(f.h).padStart(2, '0')}.00</b>En iyi saat, boş</button>)}
      </div>
    );
  }

  view() {
    if (this.state !== 'ok') return waiting(this, () => this.load(true));
    const drafts = this.items.filter((i) => i.status === 'draft');
    const sel = this.items.find((i) => i.id === this.sel) || drafts[0] || null;
    const end = plusDays(this.week, 6);
    const now = dayKey(this.week) === dayKey(monday(new Date()));
    const span = this.week.getMonth() === end.getMonth() ? `${this.week.getDate()}-${end.getDate()} ${MONTHS[end.getMonth()]}` : `${this.week.getDate()} ${MONTHS[this.week.getMonth()]}, ${end.getDate()} ${MONTHS[end.getMonth()]}`;
    return (
      <div className={'Sy-two' + (sel ? '' : ' is-one')}>
        <div>
          <div className="Sy-sec"><h2>Onayınızı bekleyenler</h2></div>
          {drafts.length ? (
            <div className="Sy-drafts">{drafts.map((i) => {
              const d = parse(i._at || i.scheduled_at);
              return (
                <button type="button" className={'Sy-pic' + (i === sel ? ' is-on' : '')} aria-pressed={String(i === sel)} onclick={() => (this.sel = i.id)}>
                  <Photo src={photos(i)[0]} note="Fotoğraf açılamadı" /><span><span><b>{headline(i)}</b><small>{d ? `${d.getDate()} ${MONTHS[d.getMonth()]} ${hour(d)}` : 'Saati seçilmedi'}</small></span></span>
                </button>
              );
            })}</div>
          ) : <p className="Sy-note">Bekleyen taslak yok. <button type="button" className="Sy-link" onclick={() => this.desk.go('candidates')}>Adaylardan</button> bir fotoğraf seçip hazırlayabilirsiniz.</p>}
          <div className="Sy-sec is-next"><h2>{span}</h2>
            {pickMenu([['', 'Bütün hesaplar'], ...this.accounts.map((a) => [String(a.ig_id), '@' + a.name])], this.acc, (k) => (this.acc = k), { className: 'is-muted' })}
            <span className="is-end Sy-weeks">
              <button type="button" aria-label="Önceki hafta" onclick={() => this.move(-1)}>{icon('fas fa-chevron-left')}</button>
              <button type="button" className="Sy-link" disabled={now} onclick={() => this.move(0)}>Bu hafta</button>
              <button type="button" aria-label="Sonraki hafta" onclick={() => this.move(1)}>{icon('fas fa-chevron-right')}</button>
            </span>
          </div>
          <div className="Sy-week">{[0, 1, 2, 3, 4, 5, 6].map((n) => this.day(plusDays(this.week, n)))}</div>
        </div>
        {sel ? <aside className="is-sticky">{m.fragment({ key: 'p' + sel.id }, [this.panel(sel)])}</aside> : null}
      </div>
    );
  }
}

export const grow = (t) => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 420) + 'px'; };
