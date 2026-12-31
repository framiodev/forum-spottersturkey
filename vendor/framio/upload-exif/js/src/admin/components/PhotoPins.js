import app from 'flarum/admin/app';
import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';

const FIRST = 24;

/** Upload & EXIF → Pin onayı: arka planından tanınan ama kesinleşmeyen çekim yerleri. Fotoğrafa basınca seçimden çıkar. */
export default class PhotoPins extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    this.off = new Set();
    this.open = new Set();
    this.names = {};
    this.load();
  }

  url() {
    return app.forum.attribute('apiUrl') + '/framio-media/pins';
  }

  load() {
    return app.request({ method: 'GET', url: this.url() }).then((r) => {
      this.data = r;
      m.redraw();
    });
  }

  send(group, approve) {
    const ids = group.items.filter((i) => !this.off.has(i.id)).map((i) => i.id);
    if (!ids.length) return;
    this.busy = group.place;
    const name = (this.names[group.place] || group.place).trim();
    app
      .request({ method: 'POST', url: this.url(), body: { ids, approve, place: approve && name !== group.place ? name : null } })
      .then((r) => {
        if (r.changed) app.alerts.show({ type: 'success' }, approve ? `${r.changed} fotoğraf onaylandı.` : `${r.changed} öneri kaldırıldı.`);
        if (r.skipped) app.alerts.show({ type: 'error' }, `${name} haritada bulunamadı. Adı "Yer - İl" biçiminde yazıp yeniden deneyin.`);
        return this.load();
      })
      .finally(() => {
        this.busy = null;
        m.redraw();
      });
  }

  group(g) {
    const all = this.open.has(g.place);
    const chosen = g.items.filter((i) => !this.off.has(i.id)).length;
    return (
      <section className="PhotoPins-group" key={g.place}>
        <div className="PhotoPins-head">
          <input className="FormControl" aria-label="Çekim yeri" value={this.names[g.place] ?? g.place} oninput={(e) => (this.names[g.place] = e.target.value)} />
          <span>{chosen} / {g.items.length} seçili</span>
          <Button className="Button Button--primary" loading={this.busy === g.place} disabled={!chosen} onclick={() => this.send(g, true)}>Onayla</Button>
          <Button className="Button" disabled={!chosen || this.busy === g.place} onclick={() => this.send(g, false)}>Burası değil</Button>
        </div>
        <ul>
          {g.items.slice(0, all ? undefined : FIRST).map((i) => (
            <li key={i.id}>
              <button type="button" className={this.off.has(i.id) ? 'is-off' : ''} aria-pressed={String(!this.off.has(i.id))} title={i.reason}
                onclick={() => (this.off.has(i.id) ? this.off.delete(i.id) : this.off.add(i.id))}>
                <img src={i.image} alt="" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
        {g.items.length > FIRST && !all ? <Button className="Button Button--text" onclick={() => this.open.add(g.place)}>Tümünü göster ({g.items.length})</Button> : null}
      </section>
    );
  }

  view() {
    const d = this.data;
    return (
      <div className="PhotoPins">
        <h3>Pin onayı</h3>
        <p className="helpText">
          Arka planı en az iki fotoğrafla aynı yeri gösterenler kendiliğinden haritaya işlenir. Kesinleşmeyenler burada onayınızı bekler. O yere ait olmayan
          fotoğrafın üstüne basıp seçimden çıkarın, sonra onaylayın. Onayladıklarınız sistemin o yeri tanımasını da sağlar;
          forumun önceki yükleyicisiyle eklenmiş eski fotoğraflar haritada görünmez, yalnız bunun için kullanılır.
        </p>
        {!d ? <LoadingIndicator /> : d.groups.length ? d.groups.map((g) => this.group(g)) : <p className="helpText">Onay bekleyen fotoğraf yok. Şimdiye kadar {d.done} fotoğrafın yeri belli.</p>}
      </div>
    );
  }
}
