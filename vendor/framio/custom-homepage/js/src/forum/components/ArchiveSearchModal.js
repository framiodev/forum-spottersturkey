import app from 'flarum/forum/app';
import Modal from 'flarum/common/components/Modal';

const ICONS = { model: 'bus', company: 'building', plate: 'hashtag', city: 'map-marker-alt', brand: 'tag', place: 'map-pin' };
const LABELS = { company: 'Firma', plate: 'Plaka', city: 'Şehir', brand: 'Marka', place: 'Yer' };
const RECENT = 'framioRecentSearches';
const RECENT_MAX = 4;
const WAIT_MS = 110;
const answers = new Map(); // sorgu → sonuç; pencere kapanıp açılınca da durur
let startAt = 0;
const lost = new Set(); // açılmayan profil fotoğrafları: yerine baş harf

window.addEventListener('framio:posted', () => answers.clear());

const LETTERS = { İ: 'i', I: 'i', ı: 'i', ş: 's', ç: 'c', ğ: 'g', ü: 'u', ö: 'o', â: 'a', î: 'i', û: 'u' };
/** Harf harf sadeleşir: uzunluk değişmediği için eşleşen yer özgün yazıda da aynı yerdedir */
const plain = (s) =>
  Array.from(s)
    .map((c) => {
      const low = LETTERS[c] || c.toLowerCase();
      return LETTERS[low] || low;
    })
    .join('');

const recent = {
  all() {
    try {
      return JSON.parse(localStorage.getItem(RECENT)) || [];
    } catch (e) {
      return [];
    }
  },
  add(row) {
    const { name, icon, href, image, title, sub } = row;
    const rest = this.all().filter((r) => r.href !== href);
    try {
      localStorage.setItem(RECENT, JSON.stringify([{ name, icon, href, image, title, sub }, ...rest].slice(0, RECENT_MAX)));
    } catch (e) {}
  },
};

const sized = (url) => (url && /^https?:\/\/img\./.test(url) && !url.includes('?') ? url + '?w=1024' : url);
const thousands = (n) => n.toLocaleString('tr-TR');

function ask(q) {
  if (answers.has(q) && (q || Date.now() - startAt < 300000)) return Promise.resolve(answers.get(q));
  return app.request({ method: 'GET', url: app.forum.attribute('apiUrl') + '/framio/search', params: { q }, background: true }).then((res) => {
    if (!q) startAt = Date.now();
    answers.set(q, res);
    return res;
  });
}

/** Tartışmaların metninde arar: künyesi olmayan sözcükler ("kurallar", "etkinlik") için */
const askTexts = (q) =>
  app.store.find('discussions', { filter: { q }, page: { limit: 3 } }).then((list) =>
    list.map((d) => ({ id: d.slug(), name: d.title(), count: d.commentCount(), image: null, sub: '' }))
  );

/**
 * Yeni tasarımın arama penceresi: yazdıkça sonuç, sağda seçili satırın fotoğrafı.
 * İçerik kendi kökünde çizilir (m.render): her tuşta arkadaki sayfa yeniden çizilmez.
 */
export default class ArchiveSearchModal extends Modal {
  className() {
    return 'Finder';
  }

  title() {
    return 'Ara';
  }

  content() {
    return <div className="Finder-root"></div>;
  }

  oncreate(vnode) {
    super.oncreate(vnode);
    this.root = this.element.querySelector('.Finder-root');
    const { searchState } = this.attrs;
    this.text = (searchState && searchState.getValue()) || '';
    this.data = answers.get(this.text.trim()) || null;
    this.at = 0;
    this.paint();
    this.input().focus();
    this.input().select();
    this.load();
  }

  onbeforeremove(vnode) {
    clearTimeout(this.timer);
    this.gone = true;
    return super.onbeforeremove(vnode);
  }

  onremove(vnode) {
    super.onremove(vnode);
    m.render(this.root, null);
  }

  onready() {
    this.input().focus();
  }

  input() {
    return this.root.querySelector('input');
  }

  load() {
    const q = this.text.trim();
    this.asked = q;
    ask(q)
      .then((data) => {
        if (this.gone || this.asked !== q) return;
        this.data = data;
        this.failed = false;
        this.paint();
        if (q.length > 2 && !data.discussions.length && !data.texts) {
          return askTexts(q).then((list) => {
            data.texts = true;
            data.discussions = list;
            if (!this.gone && this.asked === q) this.paint();
          });
        }
      })
      .catch(() => {
        if (this.gone || this.asked !== q) return;
        this.failed = true;
        this.paint();
      });
  }

  type(value) {
    this.text = value;
    this.at = 0;
    clearTimeout(this.timer);
    const ready = answers.get(value.trim());
    // Yanıt gelene kadar eski sonuçlar durur: liste her tuşta boşalıp dolmaz
    if (ready) this.data = ready;
    this.timer = setTimeout(() => this.load(), ready ? 0 : WAIT_MS);
    this.paint();
  }

  /** Listedeki bütün satırlar, başlıklarıyla */
  groups() {
    const d = this.data;
    if (!d) return [];
    const entity = (e) => ({
      name: e.name,
      icon: ICONS[e.type] || 'tag',
      href: e.path,
      image: e.image,
      title: e.title,
      sub: e.sub,
      note: e.note !== undefined ? e.note : e.count > 1 || e.type === 'model' ? thousands(e.count) + ' fotoğraf' : LABELS[e.type],
    });
    if (!this.text.trim()) {
      const past = recent.all();
      return [
        ['Son açtıklarınız', past],
        ['Yeni eklenen araçlar', d.entities.slice(0, past.length ? 5 : 8).map(entity)],
      ].filter((g) => g[1].length);
    }
    return [
      ['Araç, firma ve yer', d.entities.map(entity)],
      [
        'Fotoğraflar',
        d.photos.map((p) => ({ name: p.name, icon: 'image', href: app.route('discussion.near', { id: p.discussion, near: p.number }), image: p.image, title: p.name, sub: p.sub, note: p.sub.split(', ')[0] })),
      ],
      [
        'Tartışmalar',
        d.discussions.map((x) => ({ name: x.name, icon: 'comments', href: app.route('discussion', { id: x.id }), image: x.image, title: x.name, sub: x.sub, note: thousands(x.count) + ' mesaj' })),
      ],
      [
        'Üyeler',
        d.users.map((u) => ({ name: u.name, avatar: u.avatar, letter: u.name.charAt(0).toLocaleUpperCase('tr-TR'), href: app.route('user', { username: u.slug }), image: u.image, title: u.name, sub: u.sub, note: thousands(u.count) + ' mesaj' })),
      ],
    ].filter((g) => g[1].length);
  }

  /** Yazının soluk devamı: ilk sonucun adı yazılanla başlıyorsa, ya da içindeki bir sözcük */
  tail() {
    const q = plain(this.text);
    if (!q.trim() || !this.data) return '';
    const first = this.data.entities[0];
    if (!first) return '';
    const name = plain(first.name);
    if (name.startsWith(q)) return first.name.slice(q.length);
    const i = name.indexOf(' ' + q);
    return i < 0 ? '' : first.name.slice(i + 1 + q.length);
  }

  allHref() {
    return app.route('index', { q: this.text.trim() });
  }

  go(href, row) {
    if (row) recent.add(row);
    this.hide();
    m.route.set(href);
  }

  pick(i) {
    if (this.at === i) return;
    this.at = i;
    this.paint();
  }

  key(e) {
    const n = this.rows.length;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) {
      e.preventDefault();
      this.pick((this.at + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
    } else if (e.key === 'Tab' && !e.shiftKey && this.tail()) {
      e.preventDefault();
      this.type(this.text + this.tail());
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const row = this.rows[this.at];
      // Yanıtı beklemeden basılan Enter, eski sonuca değil yazılana gider
      const fresh = this.data && this.asked === this.text.trim() && answers.get(this.asked) === this.data;
      if (row && (fresh || !this.text.trim())) this.go(row.href, row);
      else if (this.text.trim()) this.go(this.allHref());
    }
  }

  link(href, className, children, row, extra = {}) {
    return (
      <a
        className={className}
        href={app.forum.attribute('basePath') + href}
        onclick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; // yeni sekmede aç
          e.preventDefault();
          this.go(href, row);
        }}
        {...extra}
      >
        {children}
      </a>
    );
  }

  mark(name) {
    const q = plain(this.text.trim());
    const i = q ? plain(name).indexOf(q) : -1;
    return i < 0 ? name : [name.slice(0, i), <b>{name.slice(i, i + q.length)}</b>, name.slice(i + q.length)];
  }

  paint() {
    const groups = this.groups();
    this.rows = groups.flatMap((g) => g[1]);
    if (this.at >= this.rows.length) this.at = 0;
    const active = this.rows[this.at];
    const q = this.text.trim();
    const searching = q !== '' && !this.failed && (!this.data || this.asked !== q || (!this.rows.length && !answers.has(q)));
    let i = -1;

    const row = (r) => {
      const at = ++i;
      const picture = r.avatar && !lost.has(r.avatar) ? <img src={r.avatar} alt="" onerror={() => this.lost(r.avatar)} /> : r.letter ? <u>{r.letter}</u> : <i className={'fas fa-' + r.icon} aria-hidden="true"></i>;
      return this.link(r.href, 'Finder-row' + (at === this.at ? ' is-on' : ''), [picture, <span>{this.mark(r.name)}</span>, <small>{r.note}</small>], r, {
        id: 'finder-' + at,
        role: 'option',
        'aria-selected': String(at === this.at),
        tabindex: -1,
        // Liste imlecin altında yenilenince seçim kaymasın: yalnız fare oynayınca
        onmousemove: () => this.pick(at),
      });
    };

    const foot = [];
    if (!q) {
      if (app.session.user) {
        const status = (key, label) => {
          const g = app.search.gambits.for('discussions').find((x) => x.filterKey && x.filterKey() === key);
          return g ? this.link(app.route('index', { q: g.fromFilter('', false) }), '', label) : null;
        };
        foot.push(status('unread', 'Okunmamış'));
        if (app.routes.following) foot.push(this.link(app.route('following'), '', 'Takip ettiklerim'));
        const saved = Object.keys(app.routes).find((r) => app.routes[r].path === '/bookmarks');
        if (saved) foot.push(this.link(app.route(saved), '', 'Yer imlerim'));
        if (foot.some(Boolean)) foot.unshift(<em>Şuna göre bak</em>);
      }
    } else {
      const narrow = (this.data && this.data.narrow) || [];
      if (narrow.length && this.rows.length) {
        foot.push(<em>Daralt</em>);
        narrow.forEach((x) =>
          foot.push(
            <button
              type="button"
              onclick={() => {
                this.type((this.text + this.tail()).trim() + ' ' + x.word);
                this.input().focus();
              }}
            >
              {x.word} <small>{thousands(x.count)}</small>
            </button>
          )
        );
      }
      foot.push(this.link(this.allHref(), 'Finder-all', 'Bütün sonuçlar'));
    }

    m.render(
      this.root,
      <div className="Finder-box">
        <label className="Finder-field">
          <i className="fas fa-search" aria-hidden="true"></i>
          <span className="Finder-text">
            <span className="Finder-tail" aria-hidden="true">
              {this.text}
              <b>{this.tail()}</b>
            </span>
            <input
              type="text"
              role="combobox"
              aria-label="Forumda ara"
              aria-expanded={String(!!this.rows.length)}
              aria-controls="finder-list"
              aria-activedescendant={active ? 'finder-' + this.at : undefined}
              aria-autocomplete="list"
              autocomplete="off"
              spellcheck={false}
              maxlength="100"
              placeholder="Araç, firma, plaka, şehir ya da üye ara"
              value={this.text}
              oninput={(e) => this.type(e.target.value)}
              onkeydown={(e) => this.key(e)}
            />
          </span>
        </label>
        <div className="Finder-body">
          <div className="Finder-list" id="finder-list" role="listbox" aria-label="Sonuçlar">
            {groups.map(([title, rows]) => (
              <div className="Finder-group" role="group" aria-label={title}>
                <h6>{title}</h6>
                {rows.map(row)}
              </div>
            ))}
            {this.rows.length || searching ? null : <p className="Finder-empty">{this.empty(q)}</p>}
          </div>
          <div className="Finder-preview">
            <div className="Finder-photo">
              {active && active.image
                ? [
                    <img
                      key={active.image}
                      src={sized(active.image)}
                      alt=""
                      decoding="async"
                      onload={(e) => {
                        // Yenisi belirene kadar eskisi arkada durur
                        const { target } = e;
                        target.classList.add('is-ready');
                        setTimeout(() => {
                          if (target.isConnected) target.parentNode.style.backgroundImage = '';
                        }, 240);
                      }}
                      onbeforeremove={({ dom }) => {
                        if (dom.classList.contains('is-ready')) dom.parentNode.style.backgroundImage = 'url("' + dom.src + '")';
                      }}
                    />,
                  ]
                : null}
            </div>
            <div className="Finder-caption">
              <strong>{active ? active.title || active.name : null}</strong>
              <span>{active ? active.sub : null}</span>
            </div>
          </div>
        </div>
        {foot.some(Boolean) ? <div className="Finder-foot">{foot}</div> : null}
      </div>
    );
    // Gösterilecek fotoğraf yoksa önceki arkada kalmasın
    if (!active || !active.image) this.root.querySelector('.Finder-photo').style.backgroundImage = '';
  }

  lost(src) {
    lost.add(src);
    this.paint();
  }

  empty(q) {
    if (this.failed) return 'Sonuçlar alınamadı. Bağlantınızı denetleyip yeniden yazın.';
    return q ? '“' + q + '” için sonuç yok. Daha kısa yazmayı ya da yalnız plakayı deneyin.' : '';
  }
}
