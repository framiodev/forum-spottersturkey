import app from 'flarum/admin/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';

const TYPES = {
  company: { title: 'Firmalar', about: 'Künye ekranında Firma alanına yazarken bu adlar önerilir; yapay zekâ da okuduğu adı buradaki yazıma göre düzeltir.', one: 'Firma', example: 'Örn: Varan Turizm', kinds: [['bus', 'Otobüs ve turizm'], ['truck', 'Nakliyat ve diğer']] },
  place: { title: 'Çekim yerleri', about: 'Künye ekranında Çekim yeri alanına yazarken bu adlar önerilir; yapay zekâ ve harita da bulduğu yeri buradaki yazıma göre yazar. "Künyede yalnız il" işaretli yerlerde künyeye ilin adı girer (Çankaya için Ankara), öbürlerinde tamamı (Polatlı - Ankara).', one: 'Çekim yeri', example: 'Örn: Bucak - Burdur', kinds: [['il', 'İl'], ['ilce', 'İlçe'], ['otoyol', 'Otoyol'], ['terminal', 'Otogar ve terminal'], ['tesis', 'Dinlenme tesisi'], ['bayi', 'Bayi ve servis'], ['nokta', 'Fabrika, TIR parkı ve diğer']] },
  cityplace: { title: 'Şehir içi yerler', about: 'Şehir içi araçların künyesinde, seçilen ilin buradaki yerleri önerilir; ilçeler ve terminaller "Çekim yerleri" listesinden gelir. Adı "Yer - İl" biçiminde yazın, künyeye de böyle girer.', one: 'Şehir içi yer', example: 'Örn: Sıhhiye - Ankara', kinds: [['semt', 'Semt'], ['istasyon', 'İstasyon ve durak'], ['iskele', 'İskele'], ['meydan', 'Meydan ve cadde'], ['garaj', 'Garaj ve aktarma']] },
};
const PAGE = 60;
const fold = (s) =>
  String(s || '').toLocaleLowerCase('tr-TR').replace(/[ıçğöşüâîû]/g, (c) => 'icgosuaiu'['ıçğöşüâîû'.indexOf(c)]).trim();

/** Künyede yazarken önerilen adlar (Upload & EXIF → Firmalar, Çekim yerleri). attrs.type: company | place | cityplace */
export default class NamesManager extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.type = this.attrs.type;
    this.data = null;
    this.filter = '';
    this.query = '';
    this.shown = PAGE;
    this.edit = null;
    this.draft = { name: '', note: '', kind: TYPES[this.type].kinds[0][0] };
    this.load();
  }

  url() {
    return app.forum.attribute('apiUrl') + '/framio-media/names';
  }

  load() {
    return app.request({ method: 'GET', url: this.url(), params: { type: this.type, manage: 1 } }).then((res) => {
      this.data = res;
      m.redraw();
    });
  }

  /** @return {Promise<boolean>} */
  send(body, message) {
    this.busy = true;
    return app
      .request({ method: 'POST', url: this.url(), body: { type: this.type, ...body }, errorHandler: (e) => app.alerts.show({ type: 'error' }, (e.response && e.response.error) || 'İşlem yapılamadı, yeniden deneyin.') })
      .then((res) => this.load().then(() => {
        app.alerts.show({ type: 'success' }, typeof message === 'function' ? message(res) : message);
        return true;
      }))
      .catch(() => false)
      .finally(() => {
        this.busy = false;
        m.redraw();
      });
  }

  add(name, kind, note = '') {
    return this.send({ action: 'save', name, kind, note }, `${name} listeye eklendi.`);
  }

  row(item) {
    const t = TYPES[this.type];
    if (this.edit && this.edit.id === item.id) {
      const e = this.edit;
      return (
        <li key={item.id} className="is-edit">
          <form onsubmit={(ev) => { ev.preventDefault(); this.send({ action: 'save', ...e }, 'Değişiklik kaydedildi.').then((ok) => { if (ok) this.edit = null; }); }}>
            <input className="FormControl" aria-label="Ad" value={e.name} oninput={(ev) => (e.name = ev.target.value)} />
            <input className="FormControl" aria-label="Açıklama" placeholder="Açıklama" value={e.note || ''} oninput={(ev) => (e.note = ev.target.value)} />
            <select className="FormControl" aria-label="Tür" value={e.kind} onchange={(ev) => (e.kind = ev.target.value)}>
              {t.kinds.map(([k, label]) => <option value={k}>{label}</option>)}
            </select>
            <Button className="Button Button--primary" type="submit" loading={this.busy}>Kaydet</Button>
            <Button className="Button" type="button" onclick={() => (this.edit = null)}>Vazgeç</Button>
          </form>
        </li>
      );
    }
    const action = (icon, label, onclick) => <button type="button" title={label} aria-label={`${item.name}: ${label}`} disabled={this.busy} onclick={onclick}><i className={'fas fa-' + icon}></i></button>;
    return (
      <li key={item.id} className={item.hidden ? 'is-hidden' : ''}>
        <strong>{item.name}{item.note ? <small>{item.note}</small> : null}{item.short ? <small>Künyede {item.name.split(' - ').pop()}</small> : null}</strong>
        <span>{item.hidden ? 'Önerilmiyor' : (t.kinds.find(([k]) => k === item.kind) || ['', ''])[1]}</span>
        <span>{item.count ? `${item.count} gönderi` : ''}</span>
        <div>
          {action('pen', 'Düzenle', () => (this.edit = { ...item }))}
          {this.type === 'place' && item.name.includes(' - ')
            ? action(item.short ? 'compress' : 'expand', item.short ? 'Künyede tamamını yaz' : 'Künyede yalnız ili yaz', () => this.send({ action: 'save', ...item, short: !item.short }, item.short ? `Künyeye artık "${item.name}" yazılacak.` : `Künyeye artık yalnız "${item.name.split(' - ').pop()}" yazılacak.`))
            : null}
          {action(item.hidden ? 'eye' : 'eye-slash', item.hidden ? 'Yeniden öner' : 'Önerme', () => this.send({ action: 'save', ...item, hidden: !item.hidden }, item.hidden ? `${item.name} yeniden öneriliyor.` : `${item.name} artık önerilmiyor.`))}
          {action('trash', 'Sil', () => { if (window.confirm(`"${item.name}" listeden silinsin mi? Gönderiler değişmez.`)) this.send({ action: 'delete', id: item.id }, `${item.name} silindi.`); })}
        </div>
      </li>
    );
  }

  view() {
    const t = TYPES[this.type];
    const data = this.data;
    const q = fold(this.query);
    const items = data ? data.items.filter((i) => (this.filter === 'hidden' ? i.hidden : this.filter === 'short' ? i.short : !this.filter || i.kind === this.filter) && (!q || fold(i.name + ' ' + (i.note || '')).includes(q))) : [];
    const unlisted = data ? data.unlisted.filter((i) => !q || fold(i.name).includes(q)) : [];
    const tab = (on, label, onclick) => <button type="button" className={on ? 'is-on' : ''} aria-pressed={String(on)} onclick={onclick}>{label}</button>;
    const pick = (key) => () => {
      this.filter = key;
      this.shown = PAGE;
    };

    return (
      <div className="NamesManager">
        <h3>{t.title}</h3>
        <p className="helpText">{t.about} Üyeler listede olmayan bir ad da yazabilir; paylaşılan yeni adlar kendiliğinden önerilere girer.</p>

        <form className="NamesManager-add" onsubmit={(e) => {
          e.preventDefault();
          const d = this.draft;
          if (d.name.trim()) this.add(d.name.trim(), d.kind, d.note).then((ok) => { if (ok) { d.name = ''; d.note = ''; } });
        }}>
          <input className="FormControl" aria-label={t.one} placeholder={t.example} value={this.draft.name} oninput={(e) => (this.draft.name = e.target.value)} />
          <input className="FormControl" aria-label="Açıklama" placeholder="Açıklama (isteğe bağlı)" value={this.draft.note} oninput={(e) => (this.draft.note = e.target.value)} />
          <select className="FormControl" aria-label="Tür" value={this.draft.kind} onchange={(e) => (this.draft.kind = e.target.value)}>
            {t.kinds.map(([k, label]) => <option value={k}>{label}</option>)}
          </select>
          <Button className="Button Button--primary" type="submit" icon="fas fa-plus" loading={this.busy}>Ekle</Button>
        </form>

        {!data ? <LoadingIndicator /> : [
          <div className="NamesManager-bar">
            <input className="FormControl" type="search" aria-label="Listede ara" placeholder="Listede ara" value={this.query} oninput={(e) => { this.query = e.target.value; this.shown = PAGE; }} />
            <div className="NamesManager-filter">
              {tab(!this.filter, `Hepsi ${data.items.length}`, pick(''))}
              {t.kinds.map(([k, label]) => tab(this.filter === k, `${label} ${data.items.filter((i) => i.kind === k).length}`, pick(k)))}
              {this.type === 'place' ? tab(this.filter === 'short', `Künyede yalnız il ${data.items.filter((i) => i.short).length}`, pick('short')) : null}
              {data.items.some((i) => i.hidden) ? tab(this.filter === 'hidden', 'Önerilmeyenler', pick('hidden')) : null}
            </div>
          </div>,
          items.length ? <ul className="NamesManager-list">{items.slice(0, this.shown).map((i) => this.row(i))}</ul> : <p className="helpText">Bu aramayla eşleşen kayıt yok.</p>,
          items.length > this.shown ? <Button className="Button" onclick={() => (this.shown += PAGE * 3)}>Daha fazla göster ({items.length - this.shown})</Button> : null,

          unlisted.length ? (
            <section className="NamesManager-new">
              <h4>Forumda yazılmış, listede olmayanlar</h4>
              <p className="helpText">Bunlar da öneriliyor. Doğru yazılmış olanları listeye alın; yanlış yazımları "Önerme" ile gizleyin.</p>
              <ul className="NamesManager-list">
                {unlisted.slice(0, this.shown).map((i) => (
                  <li key={'u' + i.name}>
                    <strong>{i.name}</strong>
                    <span></span>
                    <span>{i.count} gönderi</span>
                    <div>
                      <button type="button" title="Listeye ekle" aria-label={`${i.name}: listeye ekle`} disabled={this.busy} onclick={() => this.add(i.name, this.type === 'company' ? 'bus' : 'nokta')}><i className="fas fa-plus"></i></button>
                      <button type="button" title="Önerme" aria-label={`${i.name}: önerme`} disabled={this.busy} onclick={() => this.send({ action: 'save', name: i.name, kind: this.type === 'company' ? 'bus' : 'nokta', hidden: true }, `${i.name} artık önerilmiyor.`)}><i className="fas fa-eye-slash"></i></button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null,

          <p className="helpText NamesManager-seed">
            Sildiğiniz hazır kayıtları geri getirmek için{' '}
            <button type="button" disabled={this.busy} onclick={() => this.send({ action: 'seed' }, (r) => (r.added ? `${r.added} kayıt eklendi.` : 'Hazır listedeki bütün kayıtlar zaten var.'))}>hazır listeyi yeniden yükleyin</button>. Kendi eklediklerinize dokunulmaz.
          </p>,
        ]}
      </div>
    );
  }
}
