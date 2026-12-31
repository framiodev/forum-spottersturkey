import app from 'flarum/forum/app';
import { say } from '../util';
import { get, load, pickMenu, post, waiting, work } from './shared';

export default class Settings {
  oninit({ attrs }) { this.desk = attrs.desk; this.load(); }
  load() { return load(this, async (fresh) => { const s = await get('/desk/settings'); if (fresh()) { this.s = s; this.was = JSON.stringify(s); } }); }

  save() {
    const { accounts, ...body } = this.s;
    return work(this, 'save', async () => { this.s = await post('/desk/settings', body); this.was = JSON.stringify(this.s); this.desk.refresh(); say('success', 'Ayarlar kaydedildi.'); }, 'Ayarlar kaydedilemedi.');
  }

  view() {
    if (this.state !== 'ok') return waiting(this, () => this.load());
    const { s } = this;
    const admin = app.session.user.isAdmin();
    const saving = this.busy && this.busy.save;
    let bad = false;
    if (String(s.planner_weights || '').trim()) try { const w = JSON.parse(s.planner_weights); bad = !w || typeof w !== 'object' || Array.isArray(w); } catch (e) { bad = true; }
    const list = [['', 'Seçilmedi'], ...(s.accounts || []).map((a) => [String(a.ig_id), '@' + a.name])];
    const pick = (k, name, help) => <div className="Sy-set"><div><b>{name}</b><p className="is-muted">{help}</p></div>{admin ? pickMenu(list, String(s[k] || ''), (v) => (s[k] = v), { right: true }) : <span>{(list.find(([v]) => v === String(s[k] || '')) || list[0])[1]}</span>}</div>;
    const field = (k, name, help, more) => <label className={'Sy-set' + (more ? ' is-tall' : '')}><div><b>{name}</b><p className="is-muted">{help}</p></div>{m(more ? 'textarea' : 'input', { rows: more ? 4 : undefined, type: more ? undefined : 'text', value: s[k] || '', disabled: !admin, oninput: (e) => (s[k] = e.target.value) })}</label>;
    return (
      <div className="Sy-settings">
        <div className="Sy-sec"><h2>Ayarlar</h2></div>
        {admin ? null : <p className="Sy-note is-small">Ayarları yalnız yöneticiler değiştirebilir.</p>}
        {pick('planner_showcase_ig_id', 'Vitrin hesabı', 'En iyi fotoğrafların paylaşıldığı hesap')}
        {pick('planner_feed_ig_id', 'Yayın hesabı', 'Günlük içeriklerin ve haberlerin paylaşıldığı hesap')}
        {field('planner_users', 'Bu sayfayı kullanabilenler', 'Kullanıcı adlarını virgülle ayırın. Yöneticiler her zaman girebilir.')}
        {field('planner_report_emails', 'Raporun gideceği adresler', 'Boş bırakırsanız haftalık rapor yalnız bu sayfada görünür.')}
        {field('planner_brand_accounts', 'Firma ve marka hesapları', 'Bu hesaplardan gelen yorum ve etiketler iş birliği fırsatı sayılır.', true)}
        {field('planner_weights', 'Puan ağırlıkları', 'Her ay kendiliğinden güncellenir. Boş bırakırsanız varsayılan kullanılır.', true)}
        {bad ? <p className="is-red">Puan ağırlıkları okunamıyor. {'{"story": 35, "visual": 30}'} gibi yazın ya da boş bırakın.</p> : null}
        {admin ? <button type="button" className="Sy-go" disabled={saving || bad || JSON.stringify(s) === this.was} onclick={() => this.save()}>{saving ? 'Kaydediliyor' : 'Kaydet'}</button> : null}
      </div>
    );
  }
}
