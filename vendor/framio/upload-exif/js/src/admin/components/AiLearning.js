import app from 'flarum/admin/app';
import Component from 'flarum/common/Component';
import Switch from 'flarum/common/components/Switch';

const rate = (t) => {
  const all = t.right + t.wrong + t.blank;
  return all ? { all, right: Math.round((t.right / all) * 100), wrong: Math.round((t.wrong / all) * 100), blank: Math.round((t.blank / all) * 100) } : null;
};
const total = (rows) => rows.reduce((s, t) => ({ right: s.right + t.right, wrong: s.wrong + t.wrong, blank: s.blank + t.blank }), { right: 0, wrong: 0, blank: 0 });

/** Yapay zekâ bölümü: gece öğrenmesinin açma düğmesi ve son sınama sonucu */
export default class AiLearning extends Component {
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
            öğrenildi, {r.feedback} üye onayı kayıtlı.{r.ms ? ` Ortanca yanıt süresi ${(r.ms / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} saniye.` : ''}
          </p>,
        ] : <p className="helpText">Henüz çalışmadı. İlk çalışmayı beklemeden başlatmak için sunucuda <code>php flarum media:ai-learn</code> komutunu çalıştırın.</p>}
      </section>
    );
  }
}
