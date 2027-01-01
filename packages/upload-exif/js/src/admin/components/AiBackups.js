import Component from 'flarum/common/Component';
import Button from 'flarum/common/components/Button';

const USES = {
  all: 'Genel yedek',
  vehicle: 'Marka ve model',
  place: 'Çekim yeri',
  test: 'Sınama ve gece öğrenmesi',
};

/** Yapay zekâ bölümü: sırayla devreye giren ya da tek bir işe ayrılan Gemini projeleri */
export default class AiBackups extends Component {
  rows() {
    try {
      const r = JSON.parse(this.attrs.setting() || '[]');
      return Array.isArray(r) ? r : [];
    } catch (e) {
      return [];
    }
  }

  view() {
    const rows = this.rows();
    const save = (next) => this.attrs.setting(JSON.stringify(next));
    const update = (i, patch) => save(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
    const move = (i, d) => {
      const next = rows.slice();
      [next[i], next[i + d]] = [next[i + d], next[i]];
      save(next);
    };
    const note = (r, i) => {
      if (!r.key) return 'Anahtar girilmedi';
      if (rows.findIndex((x) => x.key === r.key) !== i) return 'Bu anahtar yukarıda da var, kullanılmaz';
      const t = (this.attrs.tested || []).find((x) => x.i === i);
      const u = this.attrs.used.find((x) => x.i === i);
      return [u ? `Bugün ${u.today} / ${u.limit} soru` : null, t ? (t.ok ? 'Çalışıyor' : 'Yanıt vermedi: ' + t.message) : null].filter(Boolean).join(', ');
    };

    return (
      <div className="AiBackups">
        <h4>Yedek projeler</h4>
        <p className="helpText">
          Genel yedekler, yukarıdaki Gemini projesinin hakkı dolunca ya da model yanıt veremeyince sırayla devreye girer; hak yenilenince ilk projeye dönülür. Bir işe ayrılan
          proje yalnız o işte ve önce kullanılır, dolunca ilk projeye geçilir. Sınamaya ayrılan proje varsa sınama ve gece öğrenmesi yalnız onu kullanır. Modeller yukarıdaki listeden alınır.
        </p>
        {rows.length ? (
          <ol>
            {rows.map((r, i) => (
              <li key={i} className={r.enabled === false ? 'off' : ''}>
                <input type="checkbox" title="Etkin" aria-label="Etkin" checked={r.enabled !== false} onchange={(e) => update(i, { enabled: e.target.checked })} />
                <input className="FormControl" placeholder={'Yedek ' + (i + 1)} aria-label="Proje adı" value={r.name || ''} onchange={(e) => update(i, { name: e.target.value.trim() })} />
                <input className="FormControl" type="password" autocomplete="off" placeholder="Gemini anahtarı" aria-label="Gemini anahtarı" value={r.key || ''} onchange={(e) => update(i, { key: e.target.value.trim() })} />
                <select className="FormControl" aria-label="Görevi" value={r.use || 'all'} onchange={(e) => update(i, { use: e.target.value })}>
                  {Object.keys(USES).map((k) => <option value={k}>{USES[k]}</option>)}
                </select>
                <input className="FormControl" type="number" min="0" placeholder="100" title="Günlük soru sınırı" aria-label="Günlük soru sınırı" value={r.limit ?? ''} onchange={(e) => update(i, { limit: e.target.value })} />
                <div>
                  <Button className="Button Button--icon" icon="fas fa-arrow-up" aria-label="Yukarı al" disabled={i === 0} onclick={() => move(i, -1)} />
                  <Button className="Button Button--icon" icon="fas fa-arrow-down" aria-label="Aşağı al" disabled={i === rows.length - 1} onclick={() => move(i, 1)} />
                  <Button className="Button Button--icon" icon="fas fa-trash" aria-label="Kaldır" onclick={() => save(rows.filter((x, k) => k !== i))} />
                </div>
                <small>{note(r, i)}</small>
              </li>
            ))}
          </ol>
        ) : null}
        <Button className="Button" icon="fas fa-plus" onclick={() => save(rows.concat([{ name: '', key: '', use: 'all', limit: '100', enabled: true }]))}>
          Yedek proje ekle
        </Button>
      </div>
    );
  }
}
