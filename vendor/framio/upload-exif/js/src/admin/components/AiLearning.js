import app from 'flarum/admin/app';
import Component from 'flarum/common/Component';
import Switch from 'flarum/common/components/Switch';
import AiBackups from './AiBackups';

const rate = (t) => {
  const all = t.right + t.wrong + t.blank;
  return all ? { all, right: Math.round((t.right / all) * 100), wrong: Math.round((t.wrong / all) * 100), blank: Math.round((t.blank / all) * 100) } : null;
};
const total = (rows) => rows.reduce((s, t) => ({ right: s.right + t.right, wrong: s.wrong + t.wrong, blank: s.blank + t.blank }), { right: 0, wrong: 0, blank: 0 });

/** Yapay zekâ bölümü: günlük kullanım, gece öğrenmesinin açma düğmesi ve son sınama sonucu */
export default class AiLearning extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    app.request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio-media/ai-usage', errorHandler: () => {} })
      .then((r) => { this.usage = r; m.redraw(); }).catch(() => {});
  }

  usageView() {
    const u = this.usage;
    const limit = this.attrs.limit;
    const n = (v) => Number(v || 0).toLocaleString('tr-TR');
    const max = parseInt(limit(), 10) || 0;
    const used = u ? u.today : 0;
    return (
      <div className="AiLearning-usage">
        <h4>Günlük kullanım</h4>
        <p>
          {!u ? 'Yükleniyor…' : max ? `Bugün ${n(used)} / ${n(max)} soru (%${Math.round((used / max) * 100)})` : `Bugün ${n(used)} soru`}
        </p>
        <label>
          <span>Günlük soru sınırı</span>
          <input className="FormControl" type="number" min="0" placeholder="Sınır yok" value={limit() || ''} oninput={(e) => limit(e.target.value)} />
        </label>
        <p className="helpText">
          Google AI Studio'nun limit sayfasındaki günlük istek sayısını (RPD) yazın. Kullanım bu sayının %70'ine gelince gece öğrenmesi ve sınama durur,
          kalan hak üyelerin yüklemelerine ayrılır. Sayaç Türkiye saatiyle 10.00'da (yazın) ya da 11.00'de sıfırlanır.
        </p>
        {u && u.models && u.models.length ? (
          <table>
            <thead><tr><th>Bugün</th><th>Soru</th><th>Sınıra takılan</th><th>Bildirilen sınır</th></tr></thead>
            <tbody>
              {u.models.map((d) => (
                <tr key={d.project + d.provider + d.model}><th>{d.model}{d.project ? ` (${d.project})` : ''}</th><td>{n(d.requests)}</td><td>{n(d.limited)}</td><td>{d.value ? `${d.kind === 'day' ? 'günde' : 'dakikada'} ${n(d.value)} soru` : 'bildirilmedi'}</td></tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {u && u.days.length ? (
          <table>
            <thead><tr><th>Gün</th><th>Soru</th><th>Sınıra takılan</th><th>Giden birim</th><th>Gelen birim</th></tr></thead>
            <tbody>
              {u.days.map((d) => (
                <tr key={d.day}><th>{new Date(d.day + 'T12:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}</th><td>{n(d.requests)}</td><td>{n(d.limited)}</td><td>{n(d.tokens_in)}</td><td>{n(d.tokens_out)}</td></tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>
    );
  }

  view() {
    const setting = this.attrs.setting;
    let r = null;
    try { r = JSON.parse(app.data.settings['framio-upload-exif.ai_learn_report'] || 'null'); } catch (e) {}
    const trail = (r && r.trail) || [];
    const row = (label, key) => {
      const last = r[key] && rate(r[key]);
      const week = rate(total(trail.slice(-7).map((t) => t[key]).filter(Boolean)));
      const text = (x) => (x ? `%${x.right} doğru, %${x.wrong} yanlış, %${x.blank} kararsız (${x.all} fotoğraf)` : 'henüz yok');
      return <tr><th>{label}</th><td>{text(last)}</td><td>{text(week)}</td></tr>;
    };

    return (
      <section className="AiLearning">
        <AiBackups setting={this.attrs.backups} used={(this.usage && this.usage.backups) || []} tested={this.attrs.tested} />
        {this.usageView()}
        <h4>Gece öğrenmesi</h4>
        <Switch state={setting() !== '0'} onchange={(on) => setting(on ? '1' : '0')}>
          Her gece forumdan ve internetten öğrensin
        </Switch>
        <p className="helpText">
          Saat 04:15'te yeni fotoğrafları inceler, yeri belli olanları haritaya işler, yeni karıştırılan modellerin farkını öğrenir. Pazar geceleri
          künyesi belli fotoğraflarla kendini sınar. Bir gecede en çok altı soru sorar. Marka ve model listesindeki değişiklikler ile üyelerin düzeltmeleri gece beklenmeden kullanılır.
        </p>
        {r ? [
          <table>
            <thead><tr><th></th><th>Son sınama</th><th>Son yedi sınama</th></tr></thead>
            <tbody>{row('Marka ve model', 'model')}{row('İl', 'city')}</tbody>
          </table>,
          <p className="helpText">
            Son çalışma: {new Date(r.at).toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short' })}. {r.indexed} fotoğraf dizinde, {r.known.pair} model farkı ve {r.known.place} çekim yeri
            öğrenildi, {r.feedback} üye onayı kayıtlı.{r.ms ? ` Ortanca yanıt süresi ${(r.ms / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} saniye.` : ''}{r.tokens ? ` Fotoğraf başına ortalama ${r.tokens.toLocaleString('tr-TR')} birim.` : ''}
          </p>,
        ] : <p className="helpText">Henüz çalışmadı. İlk çalışmayı beklemeden başlatmak için sunucuda <code>php flarum media:ai-learn</code> komutunu çalıştırın.</p>}
      </section>
    );
  }
}
