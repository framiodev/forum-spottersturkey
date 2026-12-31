import app from 'flarum/forum/app';
import Button from 'flarum/common/components/Button';
import ArchivePick from '../components/ArchivePick';
import assistant, { assistantName, aiPick, clock, pref, upload } from './AssistantPanel';
import { canListen } from './speech';
import drive from './drive';
import folder from './folder';

/**
 * Asistan penceresinin yeni tasarımı (768px ve üstü). İşler AssistantPanel'de kalır; burada yalnız görünüm var.
 * p: panelin kendisi
 */
const icon = (name) => <i className={name} aria-hidden="true"></i>;
const text = (label, onclick, attrs = {}) => <button type="button" onclick={onclick} {...attrs}>{label}</button>;

const VOICES = [['Kore', 'Kore, doğal kadın'], ['Aoede', 'Aoede, sıcak kadın'], ['Puck', 'Puck, dinamik erkek'], ['Charon', 'Charon, derin erkek'], ['Fenrir', 'Fenrir, güçlü erkek']];
const store = (key, value) => {
  try {
    if (value === undefined) return localStorage.getItem(key) || '';
    localStorage.setItem(key, value);
  } catch (e) {}
  return '';
};

const tabOf = (p) => (p.showBrowser ? 'folders' : p.showSettings || p.showSources || p.showKeyBox ? 'settings' : 'chat');
const openTab = (p, tab) => {
  p.showBrowser = tab === 'folders';
  p.showSettings = tab === 'settings';
  p.showSources = false;
  p.showKeyBox = false;
};

function header(p) {
  const now = tabOf(p);
  return (
    <header className="Assist-head">
      <strong>{assistantName()}</strong>
      {[['chat', 'Sohbet'], ['folders', 'Klasörler'], ['settings', 'Ayarlar']].map(([key, label]) => (
        <button type="button" className={now === key ? 'is-on' : ''} aria-current={now === key ? 'page' : null} onclick={() => openTab(p, key)}>{label}</button>
      ))}
      <button type="button" className="Assist-close" aria-label="Kapat" onclick={() => assistant.close()}>{icon('fas fa-times')}</button>
    </header>
  );
}

/* ── Sohbet listesi ── */

function chats(p) {
  const list = p.convs.filter((c) => !!c.archived === p.showArchived);
  const running = (c) => assistant.sessions.some((x) => x.panel && x.panel.convId === c.id && (x.panel.task || x.panel.confirming));
  const tool = (name, label, onclick) => <button type="button" title={label} aria-label={label} onclick={onclick}>{icon(name)}</button>;
  return (
    <nav className="Assist-chats" aria-label="Sohbetler">
      {p.showArchived ? <strong>Arşiv</strong> : <button type="button" className="Assist-new" onclick={() => p.newConversation()}>{icon('fas fa-plus')}Yeni sohbet</button>}
      <div className="Assist-chatList">
        {list.length ? null : <p>{p.showArchived ? 'Arşivde sohbet yok.' : 'Henüz sohbet yok.'}</p>}
        {list.map((c) => (
          <div className={'Assist-chat' + (c.id === p.convId ? ' is-on' : '')}>
            <button type="button" className="Assist-chatTitle" title={c.title} onclick={() => p.openConversation(c.id)}>
              {running(c) ? <i className="Assist-dot" title="Arka planda çalışıyor"></i> : c.pinned ? icon('fas fa-thumbtack') : null}
              {c.title}
            </button>
            <span>
              {tool('fas fa-thumbtack', c.pinned ? 'Sabitlemeyi kaldır' : 'Başa sabitle', () => p.updateConversation(c, { pinned: !c.pinned }))}
              {tool(c.archived ? 'fas fa-box-open' : 'fas fa-archive', c.archived ? 'Arşivden çıkar' : 'Arşivle', () => p.updateConversation(c, { archived: !c.archived }))}
              {tool('far fa-trash-alt', 'Sil', () => p.deleteConversation(c))}
            </span>
          </div>
        ))}
      </div>
      <button type="button" className="Assist-archive" onclick={() => (p.showArchived = !p.showArchived)}>{p.showArchived ? 'Sohbetlere dön' : 'Arşiv'}</button>
    </nav>
  );
}

/* ── Yazma satırı ── */

function ask(p, placeholder) {
  const live = p.liveState !== 'idle';
  return (
    <form className="Assist-ask" onsubmit={(e) => { e.preventDefault(); p.command(p.input); }}>
      <input type="text" aria-label="Asistana yazın" autocomplete="off" value={p.input} placeholder={p.listening ? 'Dinliyorum' : placeholder} oninput={(e) => (p.input = e.target.value)} />
      {canListen() ? <button type="button" className={p.listening ? 'is-on' : ''} title="Sesli komut" aria-label="Sesli komut" onclick={() => p.listen()}>{icon('fas fa-microphone')}</button> : null}
      <button type="button" className={live ? 'is-on' : ''} title={live ? 'Canlı sesli sohbeti kapat' : 'Canlı sesli sohbet'} aria-label={live ? 'Canlı sesli sohbeti kapat' : 'Canlı sesli sohbet'} onclick={() => p.toggleLiveVoice()}>{icon(live ? 'fas fa-phone-slash' : 'fas fa-headset')}</button>
      <button type="submit" className="Assist-send" aria-label="Gönder" disabled={!p.input.trim()}>{icon('fas fa-paper-plane')}</button>
    </form>
  );
}

function liveLine(p) {
  if (p.liveState === 'idle') return null;
  const now = { connecting: 'Sesli sohbet bağlanıyor', speaking: 'Asistan konuşuyor, araya girebilirsiniz' }[p.liveState] || 'Sesli sohbet açık, dinliyorum';
  return <p className="Assist-live" role="status"><i className="Assist-dot"></i>{now}{text('Bitir', () => p.stopLiveVoice())}</p>;
}

/* ── Karşılama ── */

function hello(p) {
  const names = [...drive.roots(), ...(folder.list || []).filter((f) => f.enabled !== false)].map((f) => f.name || f.label);
  const joined = names.length > 3 ? `${names.slice(0, 3).join(', ')} ve ${names.length - 3} klasörde daha` : names.length > 1 ? `${names.slice(0, -1).join(', ')} ve ${names[names.length - 1]} klasörlerinde` : `${names[0]} klasöründe`;
  const ways = [
    ['single', 'İçerik paylaş', 'Bir aracı plakasından bulur, konusuna ekler'],
    ['batch', 'Toplu içerik paylaş', 'Fotoğrafları kendi konularına dağıtır'],
    ['plan', 'İleri tarihe planla', 'Seçtiğiniz gün ve saatlerde paylaşır'],
    ['list', 'Planlarım', 'Sırada bekleyen paylaşımlar'],
  ];
  // Karşılama cümlesi başlıkta; planlı paylaşım haberleri ve hatalar altında okunur
  const notices = p.log.filter((l) => l.who === 'bot').slice(1);
  return (
    <div className="Assist-hello">
      <h2>Bugün ne paylaşalım?</h2>
      {notices.map((l) => <p className="Assist-notice">{l.text}</p>)}
      {ask(p, 'Plaka, dosya adı ya da yapılacak işi yazın')}
      {liveLine(p)}
      <div className="Assist-ways">
        {ways.map(([key, title, about]) => <button type="button" onclick={() => p.choose(key)}><b>{title}</b><span>{about}</span></button>)}
      </div>
      <p className="Assist-muted">
        {names.length ? `${joined} arıyor. ` : 'Asistanın arayacağı bir klasör henüz bağlı değil. '}
        {text(names.length ? 'Kaynakları değiştir' : 'Klasör bağla', () => openTab(p, 'settings'), { className: 'Assist-link' })}
      </p>
    </div>
  );
}

/* ── Konuşma ── */

const plain = (t) => String(t || '').replace(/…$/, '');

/** Art arda gelen adımlar tek satırda toplanır: son adım görünür, öncekiler açılınca okunur */
function grouped(log) {
  const out = [];
  log.forEach((l, i) => {
    // İlk soru karşılama ekranında zaten soruldu
    if (l.who === 'choices' || (i === 0 && l.who === 'bot' && !l.old)) return;
    const last = out[out.length - 1];
    if (l.who !== 'step') out.push(l);
    else if (last && last.who === 'steps') last.items.push(l);
    else out.push({ who: 'steps', items: [l] });
  });
  return out;
}

function steps(l) {
  const last = l.items[l.items.length - 1];
  const line = <span className={last.done ? '' : 'is-busy'}>{last.done ? icon('fas fa-check') : <i className="Assist-dot"></i>}{plain(last.text)}</span>;
  if (l.items.length < 2) return <p className="Assist-step">{line}</p>;
  return (
    <details className="Assist-step">
      <summary>{line}<em>{l.items.length} adım</em></summary>
      {l.items.slice(0, -1).map((x) => <p>{plain(x.text)}</p>)}
    </details>
  );
}

const TOOLS = {
  get_section_topics: 'Forum bölümlerine ve güncel konulara bakıldı',
  search_forum: 'Forumda arama yapıldı',
  find_topic: 'Uygun konu bulundu',
  list_schedule: 'Bekleyen planlara bakıldı',
};

function entry(p, l) {
  if (l.who === 'steps') return steps(l);
  if (l.who === 'trace') {
    return (
      <details className="Assist-step">
        <summary><span>{icon('fas fa-check')}{l.items.length} işlem yapıldı</span></summary>
        {l.items.map((x) => <p>{TOOLS[x.tool] || x.tool}</p>)}
        {l.model ? <p>Model: {l.model}</p> : null}
      </details>
    );
  }
  if (l.who === 'thumbs') {
    return (
      <div className="Assist-shots">
        {l.items.map((x) => (
          <figure title={x.name} className={x.state === 'done' ? 'is-done' : ''}>
            <div>{x.url ? <img src={x.url} alt="" /> : null}</div>
            <figcaption>{x.state === 'busy' ? <b>Bakılıyor</b> : x.name}</figcaption>
          </figure>
        ))}
      </div>
    );
  }
  if (l.who === 'options') {
    return (
      <div className="Assist-options">
        {l.items.map((label, i) => <button type="button" onclick={() => p.command(String(i + 1))}><b>{i + 1}</b>{label}</button>)}
        <button type="button" onclick={() => p.command('hepsi')}><b></b>Hepsi</button>
      </div>
    );
  }
  return (
    <div className={'Assist-msg is-' + (l.who === 'me' ? 'me' : 'bot') + (l.queued ? ' is-queued' : '')} title={l.at ? clock(l.at) : null}>
      {l.text}
      {l.queued ? <small>Sırada, iş bitince bakılacak. {text('Şimdi gönder', () => p.sendNow(l), { className: 'Assist-link' })}</small> : null}
    </div>
  );
}

function progress(p, step) {
  const t = p.task;
  if (!t || !p.working()) return null;
  const phase = t.phase || 'scan';
  const names = { targets: 'Konular belirleniyor', scan: 'Klasörler taranıyor', seen: 'Paylaşılmış fotoğraflar ayıklanıyor', analyze: 'Fotoğraflar inceleniyor' };
  const width = t.thumbs ? 85 : { targets: 15, scan: 40, seen: 65, analyze: 85 }[phase] || 40;
  return (
    <div className="Assist-work">
      <div role="status"><b>{t.thumbs ? names.analyze : names[phase]}</b>{text('Durdur', () => p.cancelTask())}</div>
      <span><i style={{ width: width + '%' }}></i></span>
      {step ? <p className="Assist-step">{plain(step.text)}</p> : null}
    </div>
  );
}

/** Bitmiş ya da hâlâ incelenen fotoğraflar konuşmada kısa satır olarak kalır; hazır olan sağda açılır */
function cardLine(card) {
  return (
    <div className="Assist-card" key={card.id}>
      <img src={card.preview} alt="" />
      <p>
        {card.state === 'done' ? ['Paylaşıldı: ', <a href={app.forum.attribute('baseUrl') + card.doneUrl} onclick={() => assistant.close()}>{card.topicTitle}</a>]
          : card.state === 'error' ? card.error
          : card.state === 'sharing' ? 'Paylaşılıyor' : card.state === 'ready' ? 'Onayınızı bekliyor' : 'İnceleniyor'}
      </p>
    </div>
  );
}

function talk(p, placeholder) {
  const list = grouped(p.log);
  // İş sürerken o anki adım ilerleme çizgisinin altında yazar
  const tail = list[list.length - 1];
  const current = p.task && p.working() && tail && tail.who === 'steps' && !tail.items[tail.items.length - 1].done ? tail.items.pop() : null;
  if (current && !tail.items.length) list.pop();
  return (
    <section className="Assist-talk">
      <div className="FramioAssistant-log Assist-log" aria-live="polite">
        {list.map((l) => entry(p, l))}
        {p.queue.length ? <div>{p.queue.map(cardLine)}</div> : null}
        {progress(p, current)}
        {p.busy ? <p className="Assist-step"><span className="is-busy"><i className="Assist-dot"></i>Yazıyor</span></p> : null}
      </div>
      {liveLine(p)}
      {ask(p, placeholder)}
    </section>
  );
}

/* ── Onay ── */

const kunyeLines = (cf) => {
  if (cf.kunye) {
    return String(cf.kunye).replace(/\[\/?framio-kunye[^\]]*\]/g, '').split('\n')
      .map((x) => x.replace(/^\s*[-*•]\s*/, '').replace(/\*\*/g, '').trim()).filter(Boolean);
  }
  const f = cf.fields || {};
  const year = f.year ? "'" + String(f.year).slice(-2) : '';
  return [[f.company, f.plate].filter(Boolean).join(' | '), [f.brand, f.model].filter(Boolean).join(' '), [f.location, year].filter(Boolean).join(' / ')].filter(Boolean);
};

function confirmPane(p) {
  const cf = p.confirming;
  const list = cf.items;
  const at = Math.max(0, Math.min(cf.at || 0, list.length - 1));
  const move = (d) => p.editConfirm((items) => {
    const to = at + d;
    if (to < 0 || to >= items.length) return;
    [items[at], items[to]] = [items[to], items[at]];
    cf.at = to;
  });
  const remove = () => p.editConfirm((items) => {
    const [x] = items.splice(at, 1);
    if (x) URL.revokeObjectURL(x.url);
  });
  const add = (files) => p.editConfirm((items) => {
    Array.from(files || []).filter((f) => /^image\//.test(f.type)).forEach((f) => items.push({ name: f.name, file: f, blob: f, url: URL.createObjectURL(f) }));
  });
  const [title, ...rest] = kunyeLines(cf);
  const tool = (name, label, onclick, disabled) => <button type="button" title={label} disabled={disabled} onclick={onclick}>{icon(name)}{label}</button>;
  return (
    <section className="Assist-pane" aria-label="Paylaşım onayı">
      <div className="Assist-stage">{list[at] ? <img src={list[at].url} alt={list[at].name} title={[cf.path, list[at].name].filter(Boolean).join('/')} /> : <p>Fotoğraf açılamadı.</p>}</div>
      <div className="Assist-strip">
        <div>
          {list.map((x, i) => <button type="button" className={i === at ? 'is-on' : ''} title={x.name} aria-label={`${i + 1}. fotoğraf`} onclick={() => { cf.at = i; }}><img src={x.url} alt="" /></button>)}
          <label title="Bilgisayardan fotoğraf ekle">{icon('fas fa-plus')}<input type="file" accept="image/*" multiple aria-label="Bilgisayardan fotoğraf ekle" onchange={(e) => { add(e.target.files); e.target.value = ''; }} /></label>
        </div>
        {list.length > 1 ? [tool('fas fa-arrow-left', 'Sola', () => move(-1), at === 0), tool('fas fa-arrow-right', 'Sağa', () => move(1), at === list.length - 1), tool('fas fa-trash-alt', 'Çıkar', remove, false)] : null}
      </div>
      <div className="Assist-info">
        <h3>{title || cf.name}</h3>
        {text('Künyeyi düzenle', () => p.editKunye(), { className: 'Assist-link' })}
        <p>{rest.join(', ')}</p>
        <p className="Assist-muted">Konu: <b>{cf.topic.title}</b></p>
      </div>
      <div className="Assist-acts">
        <Button className="Button Button--primary" disabled={!list.length} onclick={() => p.resolveConfirm('yes')}>Paylaş{cf.paused ? null : <i style={{ width: (cf.left / 120) * 100 + '%' }}></i>}</Button>
        {text('Atla', () => p.resolveConfirm('no'))}
        {text('Görevi durdur', () => p.resolveConfirm('stop'), { className: 'Assist-muted' })}
        <small>{cf.paused ? 'Onayınızı bekliyorum' : `Yanıt vermezsen ${cf.left} saniye sonra paylaşılır`}</small>
      </div>
    </section>
  );
}

function cardPane(p, card) {
  const busy = card.state !== 'ready';
  const field = (key, label) => (
    <label><span>{label}</span><input type="text" data-key={key} value={card.fields[key] || ''} disabled={busy} autocomplete="off" oninput={(e) => (card.fields[key] = e.target.value)} /></label>
  );
  return (
    <section className="Assist-pane" data-id={card.id} aria-label="Paylaşım onayı">
      <div className="Assist-stage"><img src={card.preview} alt="" title={card.source || null} /></div>
      <div className="Assist-fields">
        {field('company', 'Firma')}{field('plate', 'Plaka')}{field('brand', 'Marka')}{field('model', 'Model')}{field('location', 'Çekim yeri')}{field('year', 'Yıl')}
        <label className="is-wide"><span>Konu</span>
          <select value={card.topic || ''} disabled={busy} onchange={(e) => (card.topic = e.target.value)}>
            {card.suggestions.length ? null : <option value="">Uygun konu bulunamadı</option>}
            {card.suggestions.map((s) => <option value={s.discussion_id}>{s.title}{s.reason === 'learned' ? ' (öğrenildi)' : s.reason === 'history' ? ' (son seçiminiz)' : ''}</option>)}
          </select>
        </label>
      </div>
      <div className="Assist-acts">
        <Button className="Button Button--primary" disabled={busy || !card.topic} onclick={() => p.share(card)}>{card.state === 'sharing' ? 'Paylaşılıyor' : 'Paylaş'}</Button>
        {card.state === 'sharing' ? null : text(card.countdown ? 'Durdur' : 'Atla', () => p.skip(card))}
        {card.countdown ? <small>Öğrendiğim konuya {card.countdown} saniye sonra paylaşıyorum</small> : null}
      </div>
    </section>
  );
}

/* ── Ayarlar ── */

const toggle = (on, label, onclick) => <button type="button" role="switch" className="Assist-switch" aria-checked={String(!!on)} aria-label={label} onclick={onclick}></button>;
const pick = (label, value, options, onchange) => (
  <label className="Assist-row"><span>{label}</span>
    <select value={value} onchange={(e) => onchange(e.target.value)}>{options.map(([id, name]) => <option value={id}>{name}</option>)}</select>
  </label>
);

function driveFolders(p, refresh) {
  const b = p.driveBrowse;
  if (!b) return null;
  const here = b.stack[b.stack.length - 1];
  const added = (id) => drive.folders().some((f) => f.id === id);
  const add = (f) => { drive.addFolder(f.id, f.name); refresh(); };
  return (
    <div className="Assist-drive">
      <div className="ArchivePick-path">
        {b.stack.map((s, i) => [i ? icon('fas fa-chevron-right') : null, i === b.stack.length - 1 ? <b>{s.name}</b> : text(s.name, () => p.browseDrive(s))])}
        {b.stack.length === 1 ? text('Benimle paylaşılanlar', () => p.browseDrive({ id: 'shared', name: 'Benimle paylaşılanlar' }), { className: 'Assist-link' }) : null}
      </div>
      <div className="Assist-driveList">
        {b.loading ? <p>Klasörler okunuyor</p> : b.error ? <p>{b.error}</p> : b.items.length ? null : <p>Bu klasörde alt klasör yok.</p>}
        {b.loading ? null : b.items.map((f) => (
          <div className="Assist-row">{icon('fas fa-folder')}<span>{text(f.name, () => p.browseDrive(f))}</span>{added(f.id) ? 'Ekli' : text('Ekle', () => add(f), { className: 'Assist-link' })}</div>
        ))}
      </div>
      <div className="Assist-links">
        {here.id !== 'root' && here.id !== 'shared' && !added(here.id) ? text(`“${here.name}” klasörünü ekle`, () => add(here), { className: 'Assist-link' }) : null}
        {text('Bitti', () => (p.driveBrowse = null))}
      </div>
    </div>
  );
}

function settings(p) {
  const refresh = () => { p.folderName = folder.name(); m.redraw(); };
  const save = (key, value) => app.session.user.savePreferences({ [key]: value }).then(() => m.redraw());
  const local = folder.list || [];
  const drives = drive.available() ? drive.folders() : [];
  const models = [...p.personalModels, ...(app.forum.attribute('framioAiModels') || [])];
  const source = (name, label, on, flip, remove) => (
    <div className={'Assist-row' + (on ? '' : ' is-off')}>{icon(name)}<span title={label}>{label}</span>{toggle(on, label, flip)}<button type="button" title="Kaldır" aria-label={label + ' klasörünü kaldır'} onclick={remove}>{icon('far fa-trash-alt')}</button></div>
  );
  return (
    <div className="Assist-settings">
      <div>
        <h3>Fotoğraf kaynakları</h3>
        {drives.map((f) => source('fab fa-google-drive', f.name, f.enabled, () => { drive.toggle(f.id, !f.enabled); refresh(); }, () => { drive.remove(f.id); refresh(); }))}
        {local.map((f) => source('fas fa-folder', f.label, f.enabled, () => folder.toggle(f.id, !f.enabled).then(refresh), () => confirm(`“${f.label}” kaynaklardan kaldırılsın mı? Klasörüne dokunulmaz.`) && folder.remove(f.id).then(refresh)))}
        {!drives.length && !local.length ? <p className="Assist-muted">Henüz bağlı klasör yok.</p> : null}
        {driveFolders(p, refresh)}
        <div className="Assist-links">
          {drive.available() && !p.driveBrowse ? text(drive.connected() ? 'Drive klasörü ekle' : 'Google Drive bağla', () => p.linkDrive().then(refresh), { className: 'Assist-link' }) : null}
          {folder.supported() ? text('Bilgisayardan klasör ekle', () => p.linkFolder().then(refresh), { className: 'Assist-link' }) : null}
        </div>
        <p className="Assist-muted">
          Asistan klasörlerini yalnızca okur, hiçbir dosyayı silemez ya da değiştiremez.
          {folder.supported() ? null : ' Bu tarayıcıda bilgisayardaki klasörler bağlanamıyor, Chrome ya da Edge gerekir.'}
          {drive.available() ? null : ' Google Drive bağlantısı bu sitede henüz açılmadı.'}
        </p>
        {drive.available() && drive.connected() ? <p>{text('Google oturumunu kapat', () => confirm('Google Drive bağlantısı kaldırılsın mı? Google tarafındaki izin de geri alınır.') && drive.disconnect().then(refresh), { className: 'Assist-link' })}</p> : null}
        <div className="Assist-gap"></div>
        {pick('Alt klasörlerde ara', String(pref('framio_assistant_depth', 99)), [['99', 'Hepsinde'], ['0', 'Yalnızca seçtiğim klasör'], ['1', '1 alt klasöre kadar'], ['2', '2 alt klasöre kadar'], ['6', '6 alt klasöre kadar']], (v) => save('framio_assistant_depth', Number(v)))}
      </div>
      <div>
        <h3>Davranış</h3>
        <div className="Assist-row"><span>Yanıtları sesli oku</span>{toggle(pref('framio_assistant_speak', true), 'Yanıtları sesli oku', () => save('framio_assistant_speak', !pref('framio_assistant_speak', true)))}</div>
        {pick('Ses', store('framio-ai-voice') || 'Kore', VOICES, (v) => store('framio-ai-voice', v))}
        <div className="Assist-row"><span>Öğrendiği konulara sormadan paylaş</span>{toggle(pref('framio_assistant_auto', true), 'Öğrendiği konulara sormadan paylaş', () => save('framio_assistant_auto', !pref('framio_assistant_auto', true)))}</div>
        {models.length ? pick('Yapay zekâ modeli', aiPick(), [['', 'Otomatik'], ...models.map((x) => [x.id, x.label])], (v) => store('framio-ai-pick', v)) : null}
        <div className="Assist-gap"></div>
        <h3>Kendi Gemini anahtarınız</h3>
        <p className="Assist-muted">Pro modeller ve canlı sesli sohbet için gerekli.</p>
        <div className="Assist-row Assist-key">
          <input type="password" aria-label="Gemini anahtarı" autocomplete="off" placeholder="Anahtarı yapıştırın" value={p.personalKey} oninput={(e) => (p.personalKey = e.target.value)} />
          {text('Dene', () => p.testPersonalKey())}
          {text(p.savingKey ? 'Kaydediliyor' : 'Kaydet', () => p.savePersonalKey(), { className: 'Assist-link', disabled: p.savingKey })}
        </div>
        {p.keyMsg ? <p role="status">{p.keyMsg}</p> : null}
        <p><a className="Assist-link" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">Google AI Studio’dan anahtar al</a></p>
      </div>
    </div>
  );
}

export default function modernPanel(p) {
  const tab = tabOf(p);
  const card = p.queue.find((c) => c.state === 'ready' || c.state === 'sharing');
  const fresh = !p.convId && !p.queue.length && !p.confirming && !p.task && !p.log.some((l) => l.who === 'me');
  let body;
  if (tab === 'folders') {
    body = (
      <div className="Assist-folders PhotoPick ArchivePick">
        <ArchivePick onUpload={(file, wm) => upload(file, wm)} onSources={() => openTab(p, 'settings')} onShareSelected={(arr) => p.shareDirectFiles(arr)} />
      </div>
    );
  } else if (tab === 'settings') body = settings(p);
  else if (p.confirming || card) body = <div className="Assist-body is-asking">{talk(p, 'Düzelt: “model O303, yer Eskişehir”')}{p.confirming ? confirmPane(p) : cardPane(p, card)}</div>;
  else body = <div className="Assist-body">{chats(p)}{fresh ? hello(p) : talk(p, p.working() ? 'Yazmaya devam edebilirsiniz, iş bitince sırayla bakılır' : 'Komut yazın')}</div>;

  return <div className="Assist" role="dialog" aria-label={assistantName()}>{header(p)}{body}</div>;
}
