import app from 'flarum/forum/app';

/** Üyenin ekipmanı: Hakkında sekmesindeki liste ve "Profilini düzenle" içindeki düzenleme */
const GROUPS = [
  ['bodies', 'Gövdeler', 'Gövde ekle', 'Canon EOS R6 Mark II'],
  ['lenses', 'Objektifler', 'Objektif ekle', 'Canon RF 24-105mm f/4L IS USM'],
  ['drones', 'Drone', 'Drone ekle', 'DJI Mini 4 Pro'],
  ['others', 'Diğer', 'Ekle', 'Tripod, çanta, filtre'],
];

export const canEditGear = (user) => !!app.session.user && (app.session.user === user || !!user.canEdit());

/** attrs: user, onedit (düzenleyebilene) */
export const GearList = {
  view({ attrs: { user, onedit } }) {
    const gear = user.attribute('gear') || {};
    const rows = GROUPS.filter(([key]) => (gear[key] || []).length);
    if (!rows.length && !onedit) return null;
    const own = app.session.user === user;
    return (
      <section className="Pf-gear">
        <header><h2>{own ? 'Güncel ekipmanınız' : 'Güncel ekipmanı'}</h2>{onedit ? <button type="button" onclick={onedit}>{rows.length ? 'Düzenle' : 'Ekipman ekle'}</button> : null}</header>
        {rows.length ? <dl>{rows.map(([key, name]) => <div><dt>{name}</dt><dd>{gear[key].map((x) => <span>{x}</span>)}</dd></div>)}</dl> : <p>{own ? 'Kullandığınız gövde ve objektifleri ekleyin, profilinize bakanlar görsün.' : 'Henüz ekipman eklenmemiş.'}</p>}
      </section>
    );
  },
};

/** Düzenlenen kopya: { bodies: [...], ... } */
export const copyGear = (user) => Object.fromEntries(GROUPS.map(([key]) => [key, [...((user.attribute('gear') || {})[key] || [])]]));
export const packGear = (gear) => Object.fromEntries(GROUPS.map(([key]) => [key, gear[key].map((x) => x.trim()).filter(Boolean)]).filter(([, list]) => list.length));
export const gearCount = (gear) => Object.values(packGear(gear)).reduce((n, list) => n + list.length, 0);

/** attrs: user, gear (copyGear) */
export class GearEditor {
  oninit({ attrs: { user } }) {
    this.found = {};
    app
      .request({ method: 'GET', url: `${app.forum.attribute('apiUrl')}/framio/gear/${user.id()}`, errorHandler: () => {} })
      .then((res) => { this.found = res.data; m.redraw(); })
      .catch(() => {});
  }

  view({ attrs: { gear } }) {
    const same = (a, b) => a.trim().toLocaleLowerCase('tr') === b.toLocaleLowerCase('tr');
    return (
      <div className="Sh-body Pf-fields Pf-gearEdit">
        {GROUPS.map(([key, name, add, sample]) => {
          const list = gear[key];
          const found = (this.found[key] || []).filter((x) => !list.some((y) => same(y, x))).slice(0, 5);
          return (
            <div className="Pf-field"><span>{name}</span>
              {list.map((x, i) => (
                <div className="Pf-link">
                  <input type="text" maxlength="80" placeholder={sample} aria-label={`${name}, ${i + 1}. satır`} value={x}
                    oncreate={(v) => { if (this.fresh === key && i === list.length - 1) { this.fresh = null; v.dom.focus(); } }}
                    oninput={(e) => (list[i] = e.target.value)}
                    onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (list[i].trim()) { list.push(''); this.fresh = key; } } }} />
                  <button type="button" aria-label={`${x || 'Boş satır'}: sil`} title="Sil" onclick={() => list.splice(i, 1)}><i className="fas fa-xmark" aria-hidden="true"></i></button>
                </div>
              ))}
              <button type="button" className="Sh-link" onclick={() => { list.push(''); this.fresh = key; }}>{add}</button>
              {found.length ? <div className="Pf-found"><small>Fotoğraflarınızda var, dokununca eklenir</small>{found.map((x) => <button type="button" aria-label={`${x} ekle`} onclick={() => { const empty = list.findIndex((y) => !y.trim()); empty < 0 ? list.push(x) : (list[empty] = x); }}>{x}</button>)}</div> : null}
            </div>
          );
        })}
      </div>
    );
  }
}
