import app from 'flarum/forum/app';
import { DELAYS, fold, kunyeLines, stamp, whenLabel } from './util';

/** Ağa aktarma ekranı (yeni tasarım). p: Desk. Ortak parçalar (Sh-) paylaşma ekranınındır. */

const icon = (name) => <i className={'fas fa-' + name}></i>;

/** Ekran küçülünce sayfa benzeri de aynı oranda küçülür */
const fit = (width) => ({
  oncreate: (v) => {
    const set = () => { v.dom.firstElementChild.style.zoom = v.dom.clientWidth / width; };
    set();
    v.state.watch = new ResizeObserver(set);
    v.state.watch.observe(v.dom);
  },
  onremove: (v) => v.state.watch && v.state.watch.disconnect(),
});

/* ── Fotoğraf ve imza ── */

function picture(p, n, x, attrs = {}) {
  const pic = p.picture(n, x);
  const ratio = p.ratios[x.key] || 1.5;
  const wide = pic.mark && p.marks && p.marks[pic.mark];
  const strip = pic.strip || (wide !== undefined && wide <= 0.3);
  return (
    <div className="Ag-photo" {...attrs} style={{ '--r': ratio }}>
      {[<img key={pic.src} src={pic.src} alt=""
        onload={(e) => { const r = e.target.naturalWidth / e.target.naturalHeight; if (Math.abs((p.ratios[x.key] || 0) - r) > 0.01) p.ratios[x.key] = r; else e.redraw = false; }}
        onerror={(e) => { if (pic.src === x.original && x.original !== x.url) p.missing[x.key] = true; else e.redraw = false; }} />]}
      {pic.mark ? [<img key={pic.mark} className={'Ag-mark' + (strip ? (pic.center ? ' is-center' : ' is-strip') : '')} src={pic.mark} alt=""
        onload={(e) => { p.marks = p.marks || {}; if (p.marks[pic.mark] === undefined) p.marks[pic.mark] = e.target.naturalHeight / e.target.naturalWidth; else e.redraw = false; }} />] : null}
    </div>
  );
}

/* ── Hedef sitedeki görünüm ── */

const paragraphs = (text) => text.split(/\n{2,}/).map((t) => <p>{t}</p>);

function groups(p, n) {
  // Aynı öbekte künyesi ayrılan fotoğraf, sitede de kendi künyesiyle durur
  const out = [];
  p.parts.forEach((part) => {
    if (part.type === 'text') return out.push(paragraphs(part.text));
    const list = part.keys.filter((k) => !p.off[k]).map((k) => p.photos.find((x) => x.key === k));
    const sets = list.map((x) => ({ x, lines: kunyeLines(p.kunye(n, x)) }));
    const same = new Set(sets.map((s) => s.lines.join('\n'))).size < 2;
    const ul = (lines, keys) => (lines.length ? <ul data-for={keys.join(' ')}>{lines.map((l) => <li>{l.replace(/'(\d{2})$/, '’$1')}</li>)}</ul> : null);
    sets.forEach((s, i) => {
      out.push(<div data-key={s.x.key}>{picture(p, n, s.x)}</div>);
      if (!same || i === sets.length - 1) out.push(ul(s.lines, same ? sets.map((y) => y.x.key) : [s.x.key]));
    });
  });
  return out;
}

/** Önizleme, değiştirilen künyeye ya da seçilen fotoğrafa kayar */
function reveal(selector) {
  setTimeout(() => {
    const frame = document.querySelector('.is-crosspost .Ag-frame');
    const el = frame && frame.querySelector(selector);
    if (!el) return;
    const a = el.getBoundingClientRect();
    const b = frame.getBoundingClientRect();
    if (a.top < b.top || a.bottom > b.bottom) frame.scrollBy({ top: a.bottom - b.bottom + 20, behavior: 'smooth' });
  }, 60);
}

function forumPage(p, n) {
  const st = p.st[n.id];
  const site = p.sites[n.id] || {};
  const user = st.user;
  const topic = st.mode === 'new' ? p.titleFor(n) : st.disc ? st.disc.title : 'Uygun konu sitede kendiliğinden bulunacak';
  const more = [st.info ? <blockquote><b>TRIVIA</b>{paragraphs(st.info)}</blockquote> : null, p.descFor(n).trim() ? paragraphs(p.descFor(n).trim()) : null];
  const letter = (user.name || user.username || '?').charAt(0).toLocaleUpperCase('tr-TR');
  return (
    <div className="Ag-site" style={site.color ? { '--p': site.color } : {}}>
      <header>
        {site.logo && !site.badLogo ? <img src={site.logo} alt={site.title} onerror={() => { site.badLogo = true; }} /> : <b>{site.title || n.name}</b>}
        <span>{icon('search')}{icon('circle-plus')}{icon('bell')}</span>
      </header>
      <div className="Ag-siteTitle">{topic}</div>
      <div className="Ag-siteBody">
        {user.avatar ? <img className="Ag-siteAvatar" src={user.avatar} alt="" /> : <span className="Ag-siteAvatar">{letter}</span>}
        <div>
          <div className="Ag-siteUser"><b>{user.name || user.username}</b><span>{p.when.at || p.when.h ? whenLabel(p.when) : 'şimdi'}</span></div>
          {groups(p, n)}
          {more}
          <div className="Ag-siteActs"><span>Beğen</span><span>Yanıtla</span></div>
        </div>
        <aside><span>Yanıtla</span><span>Takip Et</span><span>Yer İmlerine Ekle</span><span>Paylaş</span></aside>
      </div>
    </div>
  );
}

function portfolioPage(p, n) {
  const x = p.included()[0];
  if (!x) return null;
  const k = p.kunye(n, x);
  const e = p.extra(n, x, 'exif');
  const row = (ic, name, value) => (value ? <div>{icon(ic)}<span><small>{name}</small>{value}</span></div> : null);
  const shot = [['Odak', e.focal], ['Diyafram', e.aperture], ['Enstantane', e.exposure], ['ISO', e.iso]].filter((s) => s[1]);
  const desc = p.descFor(n).trim();
  return (
    <div className="Ag-folio">
      <div>
        <h4>{p.titleFor(n)}<span>{icon('share-nodes')}{icon('xmark')}</span></h4>
        <div className="Ag-folioGrid">
          <div>
            {picture(p, n, x)}
            {e.model || shot.length ? (
              <div className="Ag-folioBox">
                {row('camera', e.lens || '', [e.make, e.model].filter(Boolean).join(' '))}
                {shot.length ? <div className="Ag-folioShot">{shot.map(([a, b]) => <span><b>{b}</b><small>{a}</small></span>)}</div> : null}
              </div>
            ) : null}
          </div>
          <div>
            {desc ? [<h5>Açıklama</h5>, paragraphs(desc)] : null}
            <h5>Künye Bilgileri</h5>
            <div className="Ag-folioBox">
              {row('building', 'Firma', k.company)}{row('hashtag', 'Plaka', k.plate)}{row('bus', 'Model', [k.brand, k.model].filter(Boolean).join(' '))}
              {row('location-dot', 'Çekim konumu', k.location)}{row('user', 'Fotoğrafçı', p.st[n.id].photographer || p.author)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function stage(p) {
  const n = p.node(p.view);
  const x = p.photo();
  if (n) {
    return m.fragment({ key: 'site-' + n.id }, [
      m('div.Ag-frame', { ...fit(1010), 'aria-label': `${n.name} önizlemesi` }, n.portfolio ? portfolioPage(p, n) : forumPage(p, n)),
    ]);
  }
  return m.fragment({ key: 'photo' }, [
    <div className="Sh-stage">{x ? picture(p, p.signNode(), x, { className: 'Ag-photo is-main' }) : <p>{p.chosen().length ? '' : 'Aktarılacak siteyi sağdan açın.'}</p>}</div>,
  ]);
}

function bar(p) {
  const n = p.signNode();
  const x = p.photo();
  const names = p.chosen();
  const views = [...(x ? [['photo', 'Fotoğraf']] : []), ...names.map((s) => [s.id, s.name])];
  let sign = null;
  if (n && x) {
    const s = p.sign(n, x);
    const many = p.signs(n, x).length > 1;
    const lost = p.missing[x.key] && s.kind !== 'keep_source';
    sign = lost ? <span className="Sh-hint">İmzasız aslı yok, buradaki imzasıyla gider.</span> : [
      <div className="Ag-sign" title={`${n.name} için imza`}>
        {many ? <button type="button" aria-label="Önceki imza" onclick={() => p.stepSign(-1)}>{icon('chevron-left')}</button> : null}
        <b>{s.name}</b>
        {many ? <button type="button" aria-label="Sonraki imza" onclick={() => p.stepSign(1)}>{icon('chevron-right')}</button> : null}
      </div>,
      s.kind === 'custom' ? <label className="Ag-file">PNG seç<input type="file" accept="image/png" onchange={(e) => { p.uploadSign(e.target.files[0]); e.target.value = ''; }} /></label> : null,
      p.photos.length > 1 && s.kind === 'target_site' && many ? (
        <button type="button" className="Ag-check" role="checkbox" aria-checked={String(p.all)} onclick={() => (p.all = !p.all)}><span>{p.all ? icon('check') : null}</span>Hepsine uygula</button>
      ) : null,
    ];
  }
  return (
    <div className="Sh-tools Ag-bar">
      {sign}
      <div className="Ag-views">{views.map(([id, name]) => <button type="button" className={p.view === id ? 'is-on' : ''} aria-pressed={String(p.view === id)} onclick={() => p.show(id)}>{name}</button>)}</div>
    </div>
  );
}

function strip(p) {
  if (p.photos.length < 2) return null;
  let no = 0;
  const pick = (i) => {
    p.active = i;
    reveal(`[data-key="${p.photos[i].key}"]`);
  };
  return (
    <div className="Sh-strip">
      {p.photos.map((x, i) => {
        const on = !p.off[x.key];
        const num = on ? ++no : 0;
        return (
          <div className={['Sh-thumb', i === p.active ? 'is-active' : '', on ? '' : 'is-off', p.over === i && p.drag !== i ? 'is-target' : ''].join(' ')} draggable={true}
            ondragstart={(e) => { p.drag = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }}
            ondragover={(e) => { if (p.drag === undefined || p.photos[p.drag].group !== x.group) { e.redraw = false; return; } e.preventDefault(); if (p.over === i) e.redraw = false; else p.over = i; }}
            ondrop={(e) => { e.preventDefault(); if (p.drag !== undefined) p.move(p.drag, i); p.drag = p.over = undefined; }}
            ondragend={() => { p.drag = p.over = undefined; }}>
            <button type="button" aria-label={`${i + 1}. fotoğrafı göster`} onclick={() => pick(i)}><img src={x.thumb} alt="" draggable={false} /></button>
            <button type="button" className="Sh-num" aria-pressed={String(on)} title={on ? 'Aktarmadan çıkar' : 'Aktarmaya ekle'} aria-label={on ? 'Aktarmadan çıkar' : 'Aktarmaya ekle'}
              onclick={() => { p.touched = true; if (on) p.off[x.key] = true; else delete p.off[x.key]; }}>{num || icon('plus')}</button>
          </div>
        );
      })}
    </div>
  );
}

/* ── Sağ panel: site listesi ── */

function sentence(p, n) {
  const st = p.st[n.id];
  if (!st.on) return 'Aktarılmayacak';
  if (n.portfolio) { const c = (p.cats[n.id] || []).find((y) => y.slug === st.tag); return c ? `${c.name} altında fotoğraf` : 'Portfolyoya fotoğraf'; }
  if (st.mode === 'reply') return st.disc ? `${st.disc.title} konusuna yanıt` : 'Uygun konuya yanıt, yoksa yeni konu';
  const tag = (p.sites[n.id] ? p.sites[n.id].tags : []).find((t) => t.slug === st.tag);
  return tag ? `Yeni konu, ${tag.name} etiketiyle` : 'Yeni konu';
}

const input = (label, value, oninput, extra = {}) => (
  <label className="Sh-row"><span>{label}</span><input type="text" value={value} oninput={(e) => oninput(e.target.value)} {...extra} /></label>
);

const long = (label, value, oninput, placeholder) => (
  <label className="Sh-row Ag-long"><span>{label}</span><textarea rows="1" placeholder={placeholder} value={value}
    oncreate={(v) => { v.dom.style.height = v.dom.scrollHeight + 'px'; }}
    oninput={(e) => { oninput(e.target.value); e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; }}></textarea></label>
);

function when(p) {
  const w = p.when;
  const open = p.open === 'when';
  const base = w.at || stamp(new Date(Date.now() + 86400000));
  const [date, time] = base.split('T');
  const set = (v) => { p.when = v; p.touched = true; };
  return (
    <div className={'Sh-when' + (open ? ' is-open' : '')}>
      <button type="button" className="Sh-row" aria-expanded={String(open)} onclick={() => (p.open = open ? null : 'when')}><span>Ne zaman</span><b>{whenLabel(w)}{icon('chevron-' + (open ? 'up' : 'down'))}</b></button>
      {open ? (
        <div className="Sh-whenList">
          <div className="Ag-delays">{DELAYS.map(([h, name]) => <button type="button" className={!w.at && w.h === h ? 'is-on' : ''} onclick={() => set({ h, at: '' })}>{name}</button>)}</div>
          <div className="Sh-whenDate">
            <label>Tarih<input type="date" value={w.at ? date : ''} min={stamp(new Date()).slice(0, 10)} max={stamp(new Date(Date.now() + 7 * 86400000)).slice(0, 10)} onchange={(e) => e.target.value && set({ h: 0, at: `${e.target.value}T${time}` })} /></label>
            <label>Saat<input type="time" value={w.at ? time : ''} onchange={(e) => e.target.value && set({ h: 0, at: `${date}T${e.target.value}` })} /></label>
          </div>
          {w.h || w.at ? <p className="Ag-note">O zamana kadar sitenin Taslaklar’ında bekler.</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function listPanel(p) {
  const n = p.chosen();
  const stop = p.problem();
  const later = p.when.at || p.when.h;
  const go = stop || (p.deferred ? 'Kaydet' : later ? `${whenLabel(p.when)} için planla`.replace('sonra için', 'sonrası için') : n.length > 1 ? `${n.length} siteye aktar` : 'Siteye aktar');
  const topics = n.some((s) => !s.portfolio && p.st[s.id].mode === 'reply' && !p.st[s.id].disc);
  return [
    <div className="Sh-body Ag-body">
      {p.nodes.length ? p.nodes.map((s) => {
        const st = p.st[s.id];
        const bad = st.on && p.sites[s.id] && p.sites[s.id].failed;
        return (
          <div className={'Ag-row' + (st.on ? '' : ' is-off')}>
            <button type="button" className="Ag-name" disabled={!st.on} onclick={() => p.show(s.id)}><b>{s.name}</b><small>{bad ? 'Site şu an yanıt vermiyor' : sentence(p, s)}</small></button>
            <div>
              <button type="button" className={'Ag-switch' + (st.on ? ' is-on' : '')} role="switch" aria-checked={String(st.on)} aria-label={s.name} onclick={() => p.toggle(s)}></button>
              {st.on ? <button type="button" className="Sh-link" aria-label={`${s.name}: düzenle`} onclick={() => p.startEdit(s)}>Düzenle</button> : null}
            </div>
          </div>
        );
      }) : <p className="Ag-empty">Bağlı site yok. Siteler yönetim panelinden eklenir.</p>}
      {input('Başlık', p.title, (v) => { p.title = v; p.touched = true; })}
      {long('Açıklama', p.desc, (v) => { p.desc = v; p.touched = true; }, 'Boş kalırsa künye kullanılır')}
      {when(p)}
      {topics ? (
        <button type="button" className="Sh-row Ag-topicless" role="switch" aria-checked={String(p.draftUnmatched)} onclick={() => { p.draftUnmatched = !p.draftUnmatched; p.touched = true; }}>
          <span>Uygun konu yoksa taslak bırak</span><i className={'Ag-switch' + (p.draftUnmatched ? ' is-on' : '')}></i>
        </button>
      ) : null}
    </div>,
    <button type="button" className="Sh-go" disabled={!!stop} onclick={() => p.submit()}>{go}</button>,
  ];
}

/* ── Sağ panel: bir sitenin yükleme alanları ── */

const drop = (p, id, label, value, body) => {
  const open = p.open === id;
  return (
    <div className={'Sh-when' + (open ? ' is-open' : '')}>
      <button type="button" className="Sh-row" aria-expanded={String(open)} onclick={() => (p.open = open ? null : id)}><span>{label}</span><b>{value}{icon('chevron-' + (open ? 'up' : 'down'))}</b></button>
      {open ? <div className="Sh-whenList">{body()}</div> : null}
    </div>
  );
};

const finder = (p, kind, n, placeholder) => {
  const s = p.found && p.found.kind === kind && p.found.node === n.id ? p.found : null;
  return <label className="Sh-search">{icon('search')}<input type="search" placeholder={placeholder} value={s ? s.q : ''} oncreate={(v) => { v.dom.focus({ preventScroll: true }); if (!s) p.search(kind, n, '', 0); }} oninput={(e) => p.search(kind, n, e.target.value)} /></label>;
};

const results = (p, kind, n, none, row) => {
  const s = p.found && p.found.kind === kind && p.found.node === n.id ? p.found : null;
  if (!s || (s.loading && !s.list.length)) return <p className="Ag-note">Aranıyor</p>;
  if (!s.list.length) return <p className="Ag-note">{s.failed ? 'Siteye ulaşılamadı.' : none}</p>;
  return s.list.map(row);
};

function topicRow(p, n) {
  const st = p.st[n.id];
  const tags = (p.sites[n.id] || { tags: [] }).tags;
  const tag = tags.find((t) => t.slug === st.tag);
  const value = st.mode === 'new' ? (tag ? `Yeni, ${tag.name}` : 'Yeni konu') : st.disc ? st.disc.title : 'Kendiliğinden bulunsun';
  const set = (o) => { Object.assign(st, o); p.touched = true; };
  return drop(p, 'topic', 'Konu', value, () => [
    <div className="Sh-seg">
      <button type="button" className={st.mode === 'reply' ? 'is-on' : ''} onclick={() => set({ mode: 'reply' })}>Konuya yanıt</button>
      <button type="button" className={st.mode === 'new' ? 'is-on' : ''} onclick={() => set({ mode: 'new' })}>Yeni konu</button>
    </div>,
    [st.mode === 'reply' ? m.fragment({ key: 'reply' }, [
      finder(p, 'discussions', n, 'Konu ara'),
      <button type="button" className={st.disc ? '' : 'is-on'} onclick={() => set({ disc: null })}><span>Uygun konu kendiliğinden bulunsun</span></button>,
      results(p, 'discussions', n, 'Bu adla konu bulunamadı.', (d) => (
        <button type="button" className={st.disc && st.disc.url === d.url ? 'is-on' : ''} onclick={() => set({ disc: { url: d.url, title: d.title } })}><span>{d.title}</span><span>{d.comment_count} mesaj</span></button>
      )),
      st.paste ? <input type="text" className="Sh-note" placeholder="Konunun bağlantısı ya da numarası" oncreate={(v) => v.dom.focus()} value={st.disc && st.disc.pasted ? st.disc.url : ''}
        oninput={(e) => { const url = e.target.value.trim(); set({ disc: url ? { url, title: 'Bağlantısını verdiğiniz konu', pasted: true } : null }); }} />
        : <button type="button" className="Sh-link" onclick={() => (st.paste = true)}>Bağlantısını yapıştırın</button>,
    ]) : m.fragment({ key: 'new' }, [
      tags.length > 8 ? <label className="Sh-search">{icon('search')}<input type="search" placeholder="Etiket ara" value={p.tagQ || ''} oninput={(e) => (p.tagQ = e.target.value)} /></label> : null,
      <button type="button" className={st.tag ? '' : 'is-on'} onclick={() => set({ tag: '' })}><span>Sitenin varsayılan etiketi</span></button>,
      tags.map((t) => ({ t, up: tags.find((x) => x.id === t.parent) })).filter(({ t, up }) => fold(t.name + ' ' + (up ? up.name : '')).includes(fold(p.tagQ || '')))
        .map(({ t, up }) => <button type="button" className={st.tag === t.slug ? 'is-on' : ''} onclick={() => set({ tag: t.slug })}><span>{t.name}</span><span>{up ? up.name : ''}</span></button>),
    ])],
  ]);
}

function userRow(p, n) {
  const me = app.session.user;
  if (!me || !me.isAdmin() || app.forum.attribute('framioCrosspostAllowAdminSelectUser') === false) return null;
  const st = p.st[n.id];
  const s = p.found && p.found.kind === 'users' && p.found.node === n.id ? p.found : { q: '', list: [] };
  const typed = s.q.trim().replace(/^@/, '');
  return drop(p, 'user', 'Kimin adına', st.user.username || 'Varsayılan üye', () => [
    finder(p, 'users', n, 'Üye ara'),
    // Site üye listesini dışarıya kapatmışsa arama boş döner; ad yine de yazılıp seçilebilir
    typed && !s.loading && !s.list.some((u) => fold(u.username) === fold(typed))
      ? <button type="button" onclick={() => p.setUser(n, { username: typed })}><span>{typed}</span><span>Bu kullanıcı adıyla</span></button> : null,
    results(p, 'users', n, typed ? 'Listede bulunamadı. Üyenin adı buysa yukarıdan seçin.' : 'Kullanıcı adını yazın.', (u) => <button type="button" className={st.user.username === u.username ? 'is-on' : ''} onclick={() => p.setUser(n, u)}><span>{u.display_name}</span><span>{u.display_name === u.username ? '' : u.username}</span></button>),
  ]);
}

/** Künye alanı; o sitenin listesi varsa altında öneriler açılır */
function field(p, n, x, name, label, options) {
  const id = 'f-' + name;
  const value = p.kunye(n, x)[name];
  const open = p.open === id && options && options.length;
  const typed = p.typed === id;
  const hits = open ? options.filter((o) => !typed || fold(o).includes(fold(value))).slice(0, 40) : [];
  return (
    <div className={'Ag-field' + (open && hits.length ? ' is-open' : '')}>
      <label className={'Sh-row' + (p.changed(n, x, name) ? ' is-changed' : '')}><span>{label}</span>
        <input type="text" value={name === 'year' && value ? '’' + value : value} autocomplete="off"
          onfocus={() => { p.open = id; p.typed = null; reveal(`ul[data-for~="${x.key}"]`); }} onblur={() => { if (p.open === id) p.open = null; }}
          oninput={(e) => { p.open = id; p.typed = id; const v = e.target.value; p.setKunye(n, x, name, name === 'year' ? v.replace(/\D/g, '').slice(0, 4) : v); }}
          onchange={(e) => { if (name === 'year') p.setKunye(n, x, name, e.target.value.replace(/\D/g, '').slice(-2)); }} />
      </label>
      {open && hits.length ? <div className="Ag-hits">{hits.map((o) => <button type="button" className={o === value ? 'is-on' : ''} onmousedown={(e) => { e.preventDefault(); p.setKunye(n, x, name, o); p.open = null; }}>{o}</button>)}</div> : null}
    </div>
  );
}

function kunyeRows(p, n, x) {
  const brands = (p.sites[n.id] || {}).brands || {};
  const k = p.kunye(n, x);
  const key = Object.keys(brands).find((b) => fold(b) === fold(k.brand));
  const mates = p.photos.filter((y) => y.group === x.group).length;
  const st = p.st[n.id];
  return [
    <div className="Ag-kunyeHead"><span>{mates > 1 && !st.solo ? `Künye, ${mates} fotoğraf için` : p.photos.length > 1 ? `Künye, ${p.photos.indexOf(x) + 1}. fotoğraf` : 'Künye'}</span>
      {mates > 1 && !n.portfolio ? <button type="button" className="Sh-link" onclick={() => (st.solo = !st.solo)}>{st.solo ? 'Birlikte değiştir' : 'Ayrı ayrı değiştir'}</button> : null}
    </div>,
    field(p, n, x, 'company', 'Firma'),
    field(p, n, x, 'plate', 'Plaka'),
    field(p, n, x, 'brand', 'Marka', Object.keys(brands)),
    field(p, n, x, 'model', 'Model', key ? brands[key] : []),
    field(p, n, x, 'location', 'Çekim yeri'),
    field(p, n, x, 'year', 'Yıl'),
  ];
}

const SHOT = [['make', 'Marka'], ['model', 'Makine'], ['lens', 'Objektif'], ['focal', 'Odak'], ['aperture', 'Diyafram'], ['exposure', 'Enstantane'], ['iso', 'ISO']];

function extras(p, n, x) {
  const st = p.st[n.id];
  const music = x && p.extra(n, x, 'music');
  const gps = x && p.extra(n, x, 'gps');
  const item = (ic, text, on, onclick, clear) => (
    <span className={on ? 'is-on' : ''}><button type="button" onclick={onclick}>{icon(ic)}{text}</button>{on && clear ? <button type="button" className="Ag-clear" aria-label={text + ': kaldır'} title="Kaldır" onclick={clear}>{icon('xmark')}</button> : null}</span>
  );
  const flip = (id) => () => (p.open = p.open === id ? null : id);
  const desc = st.desc === null ? p.desc : st.desc;
  return [
    <div className="Ag-extras">
      {x && !n.portfolio ? item('music', music ? music.title || 'Müzik' : 'Müzik', !!music, () => p.customize(n, x, 'music'), () => p.setExtra(n, x, 'music', null)) : null}
      {!n.portfolio ? item('circle-info', 'Info', !!st.info, flip('info')) : null}
      {x ? item('location-dot', n.portfolio ? 'Haritada işaretle' : 'Konum', !!gps, () => p.customize(n, x, 'location'), () => p.setExtra(n, x, 'gps', null)) : null}
      {!n.portfolio ? item('pen', 'Metin', !!desc.trim(), flip('text')) : null}
      {n.portfolio && x ? item('camera', 'Çekim bilgileri', x.key in st.exif, flip('shot'), () => { delete st.exif[x.key]; }) : null}
    </div>,
    p.open === 'info' ? long('Info', st.info, (v) => { st.info = v; p.touched = true; }, 'Aracın hikâyesi, meraklısına bilgi') : null,
    p.open === 'text' ? long('Metin', desc, (v) => { st.desc = v === p.desc ? null : v; p.touched = true; }, 'Künyenin altına eklenir') : null,
    p.open === 'shot' && n.portfolio && x ? SHOT.map(([k, name]) => input(name, String(p.extra(n, x, 'exif')[k] || ''), (v) => p.setExtra(n, x, 'exif', { ...p.extra(n, x, 'exif'), [k]: v }))) : null,
  ];
}

function editPanel(p, n) {
  const st = p.st[n.id];
  // Portfolyoda gönderi tek kayıttır: künyeyi ilk fotoğraf belirler
  const x = n.portfolio ? p.included()[0] : p.photo();
  const own = (name, get) => ({ value: get(n), set: (v) => { st[name] = v; p.touched = true; } });
  const title = own('title', (y) => p.titleFor(y));
  const desc = own('desc', (y) => p.descFor(y));
  const cats = p.cats[n.id] || [];
  const cat = cats.find((c) => c.slug === st.tag);
  return [
    <div className="Sh-body Ag-body">
      {n.portfolio ? drop(p, 'cat', 'Kategori', cat ? cat.name : 'Seç', () => cats.map((c) => {
        const up = cats.find((y) => y.id === c.parentId);
        return <button type="button" className={c.slug === st.tag ? 'is-on' : ''} onclick={() => { st.tag = c.slug; p.touched = true; p.open = null; }}><span>{c.name}</span><span>{up ? up.name : ''}</span></button>;
      })) : topicRow(p, n)}
      {n.portfolio || st.mode === 'new' ? input('Başlık', title.value, title.set) : null}
      {n.portfolio ? long('Açıklama', desc.value, desc.set, 'Boş kalırsa künye kullanılır') : null}
      {x ? kunyeRows(p, n, x) : null}
      {n.portfolio ? input('Fotoğrafçı', st.photographer, (v) => { st.photographer = v; p.touched = true; }, { placeholder: p.author }) : userRow(p, n)}
      {extras(p, n, x)}
    </div>,
    <button type="button" className="Sh-go" onclick={() => { p.edit = null; p.open = null; }}>Tamam</button>,
  ];
}

/* ── Sağ panel: sonuç ── */

function resultPanel(p) {
  const text = (n, r) => {
    if (r.state === 'wait') return 'Sırada';
    if (r.state === 'busy') return 'Aktarılıyor, fotoğraflar yükleniyor';
    if (r.state === 'no') return r.error || 'Aktarılamadı.';
    if (r.note) return r.note;
    if (r.duplicate) return 'Daha önce aktarılmış.';
    if (r.is_draft) return r.scheduled_for ? 'Planlandı, Taslaklar’da bekliyor.' : 'Uygun konu yok, taslak olarak bırakıldı.';
    const st = p.st[n.id];
    return !n.portfolio && st.mode === 'reply' && st.disc ? `${st.disc.title} konusuna eklendi.` : r.message || 'Yayında.';
  };
  return [
    <div className="Sh-body Ag-body" role="status">
      {p.run.list.map((n) => {
        const r = p.run.r[n.id];
        const url = /^https?:\/\//i.test(r.url || '') ? r.url : '';
        return (
          <div className={'Ag-result is-' + r.state}>
            <i className={'fas fa-' + { wait: 'clock', busy: 'spinner fa-spin', ok: 'check', no: 'exclamation' }[r.state]}></i>
            <div><b>{n.name}</b><small>{text(n, r)}</small></div>
            {r.state === 'ok' && url ? <a className="Sh-link" href={url} target="_blank" rel="noopener noreferrer">Aç</a> : null}
            {r.state === 'no' ? <button type="button" className="Sh-link" disabled={p.busy} onclick={() => p.retry(n)}>Yeniden dene</button> : null}
          </div>
        );
      })}
      {p.busy ? <p className="Ag-note">Pencereyi kapatabilirsiniz, aktarma sürer. Sayfadan ayrılmayın.</p> : null}
    </div>,
    <button type="button" className="Sh-go" onclick={() => app.modal.close()}>Kapat</button>,
  ];
}

export default function deskView(p) {
  const n = p.node(p.edit);
  const heading = p.deferred ? 'Ortak paylaş' : 'Ağa aktar';
  return (
    <div className="Modal modal-dialog fade ShareDesk is-crosspost">
      <div className="Sh-window Sh-focus" tabindex="-1" oncreate={(v) => setTimeout(() => v.dom.isConnected && v.dom.focus({ preventScroll: true }), 60)}>
        <div className="Sh-left">{p.loading || p.failed ? <div className="Sh-stage"></div> : [<div className="Ag-stage">{[stage(p)]}</div>, p.run ? <div></div> : bar(p), p.run ? null : strip(p)]}</div>
        <div className="Sh-panel">
          <div className="Sh-head">
            {n ? <h2 className="Ag-back"><button type="button" aria-label="Sitelere dön" onclick={() => { p.edit = null; p.open = null; }}>{icon('arrow-left')}{n.name}</button></h2> : <h2 className="is-on">{heading}</h2>}
            {n && p.isEdited(n) ? <button type="button" className="Ag-reset" onclick={() => p.reset(n)}>Baştaki hâline dön</button> : null}
            <button type="button" className="Sh-x" aria-label="Kapat" onclick={() => p.hide()}>{icon('xmark')}</button>
          </div>
          {p.loading ? <p className="Ag-empty">Siteler hazırlanıyor</p>
            : p.failed ? <p className="Ag-empty">{p.failed} <button type="button" className="Sh-link" onclick={() => p.load()}>Yeniden dene</button></p>
              : p.run ? resultPanel(p) : n ? editPanel(p, n) : listPanel(p)}
        </div>
      </div>
    </div>
  );
}
