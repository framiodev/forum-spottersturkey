import app from 'flarum/forum/app';

/** "Yeni tasarım" açık mı (768px ve üstü)? Kapalıyken ve telefonda özgün pencereler çalışır. */
export const isModern = () => !!(window.FramioShowcase && window.FramioShowcase.isShowcase());

export const say = (type, text) => app.alerts.show({ type }, text);
export const errorText = (e, fallback) => (e && e.response && (e.response.error || e.response.message)) || (e && !e.response && e.message) || fallback;

/** Zemini eklentilerin genel düğme kurallarına takılmayan sade düğme */
export const Btn = {
  view: ({ attrs, children }) => {
    const { on, class: extra, ...rest } = attrs;
    return <button type="button" {...rest} className={[attrs.className, on ? 'is-on' : ''].filter(Boolean).join(' ')}>{children}</button>;
  },
};

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

const at = (addDays, h, mi) => {
  const d = new Date();
  d.setDate(d.getDate() + addDays);
  d.setHours(h, mi, 0, 0);
  return d;
};

export const isPast = (v) => !!v && new Date(v).getTime() <= Date.now();

/** '2026-12-30T20:00' → 'Bu akşam 20.00' */
export function whenLabel(v) {
  if (!v) return 'Şimdi';
  const d = new Date(v);
  if (isNaN(d)) return 'Şimdi';
  const time = `${pad(d.getHours())}.${pad(d.getMinutes())}`;
  const day = d.toDateString();
  if (day === new Date().toDateString()) return (d.getHours() >= 18 ? 'Bu akşam ' : 'Bugün ') + time;
  if (day === at(1, 0, 0).toDateString()) return 'Yarın ' + time;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${time}`;
}

/** "Ne zaman" satırı: açılınca hazır seçenekler ve tarih/saat. attrs: value, onchange, open, ontoggle */
export const When = {
  view: ({ attrs }) => {
    const { value, onchange, open, ontoggle } = attrs;
    const hour = new Date(Date.now() + 3600000);
    const evening = at(0, 20, 0);
    const list = [['Şimdi', ''], ['1 saat sonra', stamp(hour)]];
    if (evening > new Date()) list.push(['Bu akşam', stamp(evening)]);
    list.push(['Yarın sabah', stamp(at(1, 10, 0))]);
    const [date, time] = (value || stamp(hour)).split('T');
    const same = (v) => (v && value ? v === value : !v && !value);
    return (
      <div className={'Sh-when' + (open ? ' is-open' : '')}>
        <button type="button" className="Sh-row" aria-expanded={String(!!open)} onclick={ontoggle}>
          <span>Ne zaman</span>
          <b>{whenLabel(value)}<i className={'fas fa-chevron-' + (open ? 'up' : 'down')}></i></b>
        </button>
        {open ? (
          <div className="Sh-whenList">
            {list.map(([name, v]) => (
              <button type="button" className={same(v) ? 'is-on' : ''} onclick={() => onchange(v)}>
                <span>{name}</span><span>{v ? v.slice(11).replace(':', '.') : ''}</span>
              </button>
            ))}
            <div className="Sh-whenDate">
              <label>Tarih<input type="date" value={date} min={stamp(new Date()).slice(0, 10)} onchange={(e) => e.target.value && onchange(`${e.target.value}T${time}`)} /></label>
              <label>Saat<input type="time" value={time} onchange={(e) => e.target.value && onchange(`${date}T${e.target.value}`)} /></label>
            </div>
            {isPast(value) ? <p className="Sh-warn">Seçtiğiniz saat geçti.</p> : null}
          </div>
        ) : null}
      </div>
    );
  },
};

/** Aynı fotoğrafın büyük ve küçük kopyası listede bir kez, büyüğüyle görünür */
const unique = (list) => {
  const seen = new Map();
  list.forEach((u) => {
    let name = String(u).split('?')[0].split('/').pop() || '';
    // Aynı dosya bir kez boşlukla, bir kez %20 ile gelebiliyor
    try { name = decodeURIComponent(name); } catch (e) {}
    const key = name.replace(/^(thumb_|mini_)/, '').toLowerCase();
    if (!seen.has(key) || /^(thumb_|mini_)/.test(String(seen.get(key)).split('/').pop())) seen.set(key, u);
  });
  return [...seen.values()];
};

/** Forumdaki gönderilerden fotoğraf seçme (açık pencerenin üstünde). attrs: taken, onpick(urls), onclose */
export class FeedPicker {
  oninit() {
    this.posts = [];
    this.picked = [];
    this.q = '';
    this.load();
  }

  load() {
    const token = (this.token = {});
    this.loading = true;
    this.failed = false;
    app.request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/social-share/forum-feed-posts', params: { q: this.q.trim(), limit: 50 }, errorHandler: () => {} })
      .then((res) => { if (token === this.token) this.posts = ((res && res.posts) || []).map((x) => ({ ...x, images: unique(x.images || []) })); })
      .catch(() => { if (token === this.token) this.failed = true; })
      .then(() => { if (token === this.token) this.loading = false; m.redraw(); });
  }

  onremove() { clearTimeout(this.timer); this.token = null; }

  view({ attrs }) {
    const n = this.picked.length;
    const posts = this.posts.filter((x) => (x.images || []).length);
    return (
      <div className="Sh-picker" role="dialog" aria-label="Forumdan fotoğraf seç">
        <div className="Sh-pickerBox">
          <header>
            <h3>Forumdan fotoğraf seç</h3>
            <label className="Sh-search"><i className="fas fa-search"></i>
              <input type="search" placeholder="Araç, firma, plaka ya da üye ara" value={this.q} oncreate={(v) => v.dom.focus()}
                oninput={(e) => { this.q = e.target.value; clearTimeout(this.timer); this.timer = setTimeout(() => this.load(), 350); }} />
            </label>
            <button type="button" className="Sh-x" aria-label="Kapat" onclick={attrs.onclose}><i className="fas fa-times"></i></button>
          </header>
          <div className="Sh-pickerList">
            {this.failed ? <p>Gönderiler alınamadı. <button type="button" className="Sh-link" onclick={() => this.load()}>Yeniden dene</button></p>
              : this.loading && !posts.length ? <p>Gönderiler geliyor</p>
                : !posts.length ? <p>Bu aramayla fotoğraflı gönderi bulunamadı.</p>
                  : posts.map((x) => (
                    <section>
                      <h4>{x.discussion_title}<span>{x.author_name || x.username}</span></h4>
                      <div>
                        {x.images.map((u) => {
                          const taken = (attrs.taken || []).includes(u);
                          const i = this.picked.indexOf(u);
                          return (
                            <button type="button" disabled={taken} aria-pressed={String(i > -1)} className={i > -1 ? 'is-on' : ''}
                              onclick={() => { if (i > -1) this.picked.splice(i, 1); else this.picked.push(u); }}>
                              <img src={u} loading="lazy" alt="" />{i > -1 ? <b>{i + 1}</b> : taken ? <span>Eklendi</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))}
          </div>
          <footer><button type="button" className="Sh-go" disabled={!n} onclick={() => attrs.onpick(this.picked.slice())}>{n ? `${n} fotoğrafı ekle` : 'Fotoğraf seç'}</button></footer>
        </div>
      </div>
    );
  }
}

/** Hesap seçimi: yuvarlak logo, ad ve açılan liste. attrs: accounts, index, onchange, note, logo */
export const AccountPick = {
  view: ({ attrs, state }) => {
    const { accounts, index, onchange, note } = attrs;
    const cur = accounts[index];
    const clean = (a) => String(a.name || 'Hesap').replace(/ \(Kişisel\)$/, '');
    const logo = app.forum.attribute('logoUrl');
    const many = accounts.length > 1;
    return (
      <div className="Sh-account">
        <span className={'Sh-logo' + (cur && !cur._isUserOAuth && logo ? '' : ' is-letter')} style={cur && !cur._isUserOAuth && logo ? { backgroundImage: `url("${logo}")` } : {}}>
          {cur && !cur._isUserOAuth && logo ? '' : cur ? clean(cur).charAt(0).toLocaleUpperCase('tr-TR') : '?'}
        </span>
        <button type="button" disabled={!many} aria-expanded={String(!!state.open)} onclick={() => (state.open = !state.open)}>
          <b>{cur ? clean(cur) : 'Bağlı hesap yok'}{many ? <i className="fas fa-chevron-down"></i> : null}</b>
          <small>{note}</small>
        </button>
        {state.open ? (
          <div className="Sh-pop">
            {accounts.map((a, i) => (
              <button type="button" className={i === index ? 'is-on' : ''} onclick={() => { state.open = false; onchange(i); }}>
                {clean(a)}{a._isUserOAuth ? <small>Kendi hesabınız</small> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    );
  },
};
