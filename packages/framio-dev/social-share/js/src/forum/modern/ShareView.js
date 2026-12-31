import app from 'flarum/forum/app';
import { brand } from '../brand';
import { AccountPick, FeedPicker, When, errorText, isPast, say, whenLabel } from './util';
import StoryModal from '../components/StoryModal';

/**
 * Gönderi paylaşma ekranı (yeni tasarım). Veri, yapay zekâ, yükleme ve gönderim ShareModal'dadır (p);
 * burada yalnız ekran ve "ortak metin / ağa özel metin" ayrımı durur.
 */

export const NETS = [
  { k: 'facebook', name: 'Facebook', at: 'Facebook’ta', icon: 'fab fa-facebook-f', cls: 'is-fb', on: 'postToFb', msg: 'messageFb', id: 'page_id', max: 63206 },
  { k: 'instagram', name: 'Instagram', at: 'Instagram’da', icon: 'fab fa-instagram', cls: 'is-ig', on: 'postToIg', msg: 'messageIg', id: 'ig_id', max: 2200 },
  { k: 'threads', name: 'Threads', at: 'Threads’te', icon: 'fab fa-threads', cls: 'is-th', on: 'postToThreads', msg: 'messageThreads', id: 'threads_id', max: 500 },
];

const net = (k) => NETS.find((n) => n.k === k);
const account = (p) => p.accounts[Number(p.selectedAccountIndex())];
const usable = (p, n) => !!(account(p) && account(p)[n.id]);
const active = (p) => NETS.filter((n) => usable(p, n) && p[n.on]());
const chosen = (p) => p.images.filter((u, i) => p.selectedImages[i]());

/** Ağların metinlerini ortak metinle karşılaştırır; ayrı yazılanlar "özel" sayılır */
export function syncCommon(p) {
  const s = p.sh;
  if (!s) return;
  const first = NETS.find((n) => n.k === 'instagram' && p[n.on]()) || NETS.find((n) => p[n.on]()) || NETS[1];
  s.common = p[first.msg]();
  NETS.forEach((n) => {
    if (!p[n.on]()) p[n.msg](s.common);
    s.own[n.k] = p[n.msg]() !== s.common;
  });
}

export function initShare(p) {
  p.sh = { common: '', own: {}, menu: null, tagging: false, preview: null, pv: 0, note: false, when: false, picking: false };
  syncCommon(p);
}

const setText = (p, v) => {
  const s = p.sh;
  const tab = p.activePlatformTab();
  if (tab === 'all') {
    s.common = v;
    NETS.forEach((n) => { if (!s.own[n.k]) p[n.msg](v); });
  } else {
    const n = net(tab);
    p[n.msg](v);
    s.own[tab] = v !== s.common;
  }
};

const text = (p) => (p.activePlatformTab() === 'all' ? p.sh.common : p[net(p.activePlatformTab()).msg]()) || '';

/** Facebook'ta künyeler tek metinde mi, her fotoğrafın altında mı? Yalnız Facebook metni değişir. */
const setCaptionMode = (p, mode) => {
  p.captionMode(mode);
  p.messageFb(mode === 'multi' ? p.buildMultiMessage(false) : p.sh.common);
  p.sh.own.facebook = p.messageFb() !== p.sh.common;
};

const rich = (v) => String(v || '').split(/(#[\p{L}\p{N}_]+|@[\w.]+)/gu).map((x) => (/^[#@]/.test(x) ? <em>{x}</em> : x));

/* ── Ağdaki görünüm ── */

const logo = (p) => {
  const url = app.forum.attribute('logoUrl');
  const a = account(p);
  return url && !(a && a._isUserOAuth) ? <span className="Sh-logo" style={{ backgroundImage: `url("${url}")` }}></span>
    : <span className="Sh-logo is-letter">{String((a && a.name) || brand().name).charAt(0)}</span>;
};
const shown = (p) => { const a = account(p); return a && a.name ? a.name.replace(/ \(Kişisel\)$/, '') : brand().name; };
const handle = (p) => { const a = account(p); return a && a._isUserOAuth ? shown(p) : brand().handle; };
const place = (p) => { const c = p.postMeta && p.postMeta.sehir; return c && c !== 'Bilinmiyor' ? c : ''; };

function networkCard(p, k) {
  const list = chosen(p);
  const msg = p[net(k).msg]();
  if (k === 'instagram') {
    const i = Math.min(p.sh.pv, Math.max(0, list.length - 1));
    return (
      <div className="Sh-card is-ig">
        <header>{logo(p)}<div><b>{handle(p)}</b><small>{place(p)}</small></div><i className="fas fa-ellipsis"></i></header>
        <div className="Sh-cardPhoto">
          {/* Instagram kaydırmalı gönderide bütün fotoğrafları ilkinin oranına getirir */}
          {list.length ? <img src={list[0]} alt="" style={{ visibility: i ? 'hidden' : 'visible' }} /> : null}
          {i ? <img className="is-over" src={list[i]} alt="" /> : null}
          {i > 0 ? <button type="button" aria-label="Önceki" onclick={() => (p.sh.pv = i - 1)}><i className="fas fa-chevron-left"></i></button> : null}
          {i < list.length - 1 ? <button type="button" className="is-next" aria-label="Sonraki" onclick={() => (p.sh.pv = i + 1)}><i className="fas fa-chevron-right"></i></button> : null}
          {p.igPinnedTags.length || p.igUserTags().trim() ? <span className="Sh-cardTag"><i className="fas fa-user"></i></span> : null}
        </div>
        <div className="Sh-cardIcons">
          <i className="far fa-heart"></i><i className="far fa-comment"></i><i className="far fa-paper-plane"></i>
          <span>{list.length > 1 ? list.map((u, x) => <u className={x === i ? 'is-on' : ''}></u>) : null}</span>
          <i className="far fa-bookmark"></i>
        </div>
        <p><b>{handle(p)}</b> {rich(msg)}</p>
      </div>
    );
  }
  if (k === 'threads') {
    return (
      <div className="Sh-card is-th">
        {logo(p)}
        <div>
          <b>{handle(p)}</b> <small>şimdi</small>
          <p>{rich(msg)}</p>
          <div className={'Sh-cardStrip' + (list.length === 1 ? ' is-one' : '')}>{list.map((u) => <img src={u} alt="" />)}</div>
          <div className="Sh-cardIcons"><i className="far fa-heart"></i><i className="far fa-comment"></i><i className="fas fa-retweet"></i><i className="far fa-paper-plane"></i></div>
        </div>
      </div>
    );
  }
  const n = Math.min(5, list.length);
  return (
    <div className="Sh-card is-fb">
      <header>{logo(p)}<div><b>{shown(p)}</b><small>{p.scheduleTime() ? whenLabel(p.scheduleTime()) : 'Şimdi'}, herkese açık</small></div><i className="fas fa-ellipsis"></i></header>
      <p>{rich(msg)}</p>
      <div className={'Sh-cardGrid is-' + n}>
        {list.slice(0, 5).map((u, i) => <span><img src={u} alt="" />{i === 4 && list.length > 5 ? <b>+{list.length - 5}</b> : null}</span>)}
      </div>
      <footer><span><i className="far fa-thumbs-up"></i>Beğen</span><span><i className="far fa-comment"></i>Yorum yap</span><span><i className="fas fa-share"></i>Paylaş</span></footer>
    </div>
  );
}

function previewArea(p) {
  const on = active(p);
  const k = on.some((n) => n.k === p.sh.preview) ? p.sh.preview : on[0] && on[0].k;
  return (
    <div className="Sh-preview">
      <div className="Sh-previewBar">
        {on.map((n) => <button type="button" className={n.k === k ? 'is-on' : ''} onclick={() => (p.sh.preview = n.k)}>{n.name}</button>)}
        <button type="button" className="Sh-back" onclick={() => (p.sh.preview = null)}><i className="fas fa-arrow-left"></i>Fotoğrafa dön</button>
      </div>
      <div className="Sh-previewScroll">{k ? networkCard(p, k) : null}</div>
    </div>
  );
}

/* ── Fotoğraf ── */

const addPin = (p) => {
  const u = p.pendingTagInput().trim().replace(/^@+/, '');
  if (u) p.igPinnedTags.push({ username: u, x: p.pendingTagPos.x, y: p.pendingTagPos.y });
  p.pendingTagPos = null;
  p.pendingTagInput('');
};

function photo(p) {
  const s = p.sh;
  const i = Math.min(p.activeImageIndex(), p.images.length - 1);
  const url = p.images[i];
  if (!url) return <div className="Sh-stage"><p>Paylaşmak için fotoğraf ekleyin.</p></div>;
  // Etiketler Instagram'da ilk fotoğrafa işlenir
  const tagging = s.tagging && url === chosen(p)[0];
  return (
    <div className="Sh-stage">
      <div className={'Sh-photo' + (tagging ? ' is-tagging' : '')} style={{ '--r': s.ratios && s.ratios[url] ? s.ratios[url] : 1.5 }}
        onclick={(e) => {
          if (!tagging) return p.previewLightboxIndex(i);
          if (e.target.closest('.Sh-pin')) return;
          const r = e.currentTarget.getBoundingClientRect();
          const lim = (v) => Number(Math.min(0.92, Math.max(0.08, v)).toFixed(2));
          p.pendingTagPos = { x: lim((e.clientX - r.left) / r.width), y: lim((e.clientY - r.top) / r.height) };
          p.pendingTagInput('');
        }}>
        <img src={url} alt="" onload={(e) => { (s.ratios = s.ratios || {})[url] = e.target.naturalWidth / e.target.naturalHeight; }} />
        {tagging ? p.igPinnedTags.map((t, x) => (
          <span className="Sh-pin" style={{ left: t.x * 100 + '%', top: t.y * 100 + '%' }}>@{t.username}
            <button type="button" aria-label="Etiketi kaldır" onclick={() => p.igPinnedTags.splice(x, 1)}><i className="fas fa-times"></i></button>
          </span>
        )) : null}
        {tagging && p.pendingTagPos ? (
          <span className="Sh-pin is-new" style={{ left: Math.min(76, Math.max(24, p.pendingTagPos.x * 100)) + '%', top: p.pendingTagPos.y * 100 + '%' }}>
            <input type="text" placeholder="@kullanıcı" aria-label="Etiketlenecek kişi" value={p.pendingTagInput()} oncreate={(v) => v.dom.focus()}
              oninput={(e) => p.pendingTagInput(e.target.value)}
              onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addPin(p); } else if (e.key === 'Escape') { e.stopPropagation(); p.pendingTagPos = null; } }} />
            <button type="button" aria-label="Etiketle" onclick={() => addPin(p)}><i className="fas fa-check"></i></button>
          </span>
        ) : null}
      </div>
    </div>
  );
}

function tools(p) {
  const s = p.sh;
  const i = Math.min(p.activeImageIndex(), p.images.length - 1);
  const ig = active(p).some((n) => n.k === 'instagram');
  if (s.tagging && ig) {
    return (
      <div className="Sh-tools">
        <span className="Sh-hint">{p.images[i] === chosen(p)[0] ? 'Fotoğrafta kişinin üstüne tıklayın.' : 'Etiketler ilk fotoğrafa eklenir.'}</span>
        <button type="button" className="Sh-right" onclick={() => { s.tagging = false; p.pendingTagPos = null; }}><i className="fas fa-check"></i>Etiketleme bitti</button>
      </div>
    );
  }
  return (
    <div className="Sh-tools">
      {p.images.length > 1 ? [
        <button type="button" disabled={i <= 0} onclick={() => p.moveImage(i, -1)}><i className="fas fa-arrow-left"></i>Sola</button>,
        <button type="button" disabled={i >= p.images.length - 1} onclick={() => p.moveImage(i, 1)}><i className="fas fa-arrow-right"></i>Sağa</button>,
        <button type="button" onclick={() => p.deleteImage(i)}><i className="fas fa-trash-can"></i>Çıkar</button>,
      ] : null}
      {ig && chosen(p).length ? <button type="button" onclick={() => { s.tagging = true; p.activeImageIndex(p.images.indexOf(chosen(p)[0])); }}><i className="fas fa-user-tag"></i>Fotoğrafta etiketle{p.igPinnedTags.length ? ` (${p.igPinnedTags.length})` : ''}</button> : null}
      {active(p).length && chosen(p).length ? <button type="button" className="Sh-right" onclick={() => { s.pv = 0; const t = p.activePlatformTab(); s.preview = t === 'all' ? 'instagram' : t; }}><i className="fas fa-eye"></i>Ağda nasıl görünür</button> : null}
    </div>
  );
}

function strip(p) {
  const s = p.sh;
  let no = 0;
  return (
    <div className="Sh-strip">
      {p.images.map((u, i) => {
        const on = p.selectedImages[i]();
        const num = on ? ++no : 0;
        return (
          <div className={['Sh-thumb', i === p.activeImageIndex() ? 'is-active' : '', on ? '' : 'is-off', p.dragOverIndex() === i && p.draggedIndex() !== i ? 'is-target' : ''].join(' ')}
            draggable={true}
            ondragstart={(e) => { p.draggedIndex(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }}
            ondragover={(e) => { if (p.draggedIndex() === null) { e.redraw = false; return; } e.preventDefault(); if (p.dragOverIndex() === i) e.redraw = false; else p.dragOverIndex(i); }}
            ondrop={(e) => { if (p.draggedIndex() === null) return; e.preventDefault(); e.stopPropagation(); p.reorderImage(p.draggedIndex(), i); p.draggedIndex(null); p.dragOverIndex(null); }}
            ondragend={() => { p.draggedIndex(null); p.dragOverIndex(null); }}>
            <button type="button" aria-label={`${i + 1}. fotoğrafı göster`} onclick={() => { p.activeImageIndex(i); p.pendingTagPos = null; }}><img src={u} alt="" draggable={false} /></button>
            <button type="button" className="Sh-num" aria-pressed={String(on)} title={on ? 'Paylaşımdan çıkar' : 'Paylaşıma ekle'} aria-label={on ? 'Paylaşımdan çıkar' : 'Paylaşıma ekle'} onclick={() => p.selectedImages[i](!on)}>{num || <i className="fas fa-plus"></i>}</button>
          </div>
        );
      })}
      <div className="Sh-addWrap">
        <button type="button" className="Sh-add" data-pop disabled={p.uploadingNewImages()} aria-expanded={String(s.menu === 'add')} onclick={() => (s.menu = s.menu === 'add' ? null : 'add')}>
          {p.uploadingNewImages() ? 'Yükleniyor' : 'Fotoğraf ekle'}
        </button>
        {s.menu === 'add' ? (
          <div className="Sh-pop is-up">
            <label>Bilgisayardan<input type="file" multiple accept="image/*" onchange={(e) => { const f = Array.from(e.target.files); e.target.value = ''; s.menu = null; if (f.length) p.startWatermarkUploadFlow(f); }} /></label>
            <button type="button" onclick={() => { s.menu = null; s.picking = true; }}>Forumdan</button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ── Sağ panel ── */

const AI = [['short', 'Kısa', 'Tek cümle'], ['medium', 'Orta', 'Bir iki cümle'], ['long', 'Uzun', 'İki paragraf'], ['web', 'Araştır', 'Forum arşivini ve web’i araştırıp yazar']];
const plainStep = (v) => String(v || '').replace(/^[^\p{L}\d]+/u, '').replace(/^\d\/\d:\s*/, '').replace(/\.{3}$/, '');

function writing(p) {
  const s = p.sh;
  const on = active(p);
  if (p.activePlatformTab() !== 'all' && !on.some((n) => n.k === p.activePlatformTab())) p.activePlatformTab('all');
  const tab = p.activePlatformTab();
  const cur = net(tab);
  const value = text(p);
  // Ortak metinde, ortak metni kullanan ağların en dar sınırı geçerlidir
  const limits = cur ? [cur] : on.filter((n) => !s.own[n.k]);
  const max = limits.length ? limits.reduce((a, b) => (b.max < a.max ? b : a)) : null;
  const len = Array.from(value).length;
  const over = max && len > max.max;
  const many = chosen(p).length > 1;
  const url = p.images[Math.min(p.activeImageIndex(), p.images.length - 1)];
  const key = url && p.imageKey(url);

  return [
    <div className="Sh-tabs" role="tablist">
      <button type="button" role="tab" aria-selected={String(tab === 'all')} className={tab === 'all' ? 'is-on' : ''} onclick={() => p.activePlatformTab('all')}>Ortak metin</button>
      {on.map((n) => (
        <button type="button" role="tab" aria-selected={String(tab === n.k)} className={tab === n.k ? 'is-on' : ''} onclick={() => p.activePlatformTab(n.k)}>
          {n.name}{s.own[n.k] ? <i title="Ayrı metni var"></i> : null}
        </button>
      ))}
    </div>,
    <textarea className="Sh-text" aria-label={cur ? `${cur.name} metni` : 'Ortak metin'} placeholder="Gönderinin metnini yazın" disabled={p.aiLoading()} value={value} oninput={(e) => setText(p, e.target.value)}></textarea>,
    <div className="Sh-under">
      {cur && s.own[tab] ? <button type="button" onclick={() => { p[cur.msg](s.common); s.own[tab] = false; if (tab === 'facebook') p.captionMode('single'); }}>Ortak metne dön</button> : null}
      {cur && s.own[tab] && on.length > 1 ? <button type="button" onclick={() => { NETS.forEach((n) => p[n.msg](value)); syncCommon(p); say('success', 'Metin bütün ağlara kopyalandı.'); }}>Diğer ağlara kopyala</button> : null}
      {!cur && value !== p.originalMessage && p.originalMessage ? <button type="button" onclick={() => p.resetToOriginalCaption()}>İlk haline dön</button> : null}
      {max ? <span className={over ? 'is-over' : ''}>{over ? `${max.name} için ${len - max.max} karakter fazla` : `${len} / ${max.max.toLocaleString('tr-TR')}`}</span> : null}
    </div>,
    tab === 'facebook' && many ? (
      <div className="Sh-row"><span>Künye</span>
        <div className="Sh-seg">
          <button type="button" className={p.captionMode() === 'single' ? 'is-on' : ''} onclick={() => setCaptionMode(p, 'single')}>Tek metinde</button>
          <button type="button" className={p.captionMode() === 'multi' ? 'is-on' : ''} onclick={() => setCaptionMode(p, 'multi')}>Fotoğraf başına</button>
        </div>
      </div>
    ) : null,
    tab === 'facebook' && many && p.captionMode() === 'multi' && key ? (
      <label className="Sh-kunye"><img src={url} alt="" />
        <div><small>{p.images.indexOf(url) + 1}. fotoğrafın açıklaması</small>
          <textarea rows="3" value={p.photoKunye[key] || ''} placeholder={'Firma | Plaka\nMarka Model\nŞehir / ’26'} oninput={(e) => {
            const auto = p.messageFb() === p.buildMultiMessage(false);
            p.photoKunye[key] = e.target.value;
            if (auto) { p.messageFb(p.buildMultiMessage(false)); s.own.facebook = p.messageFb() !== s.common; }
          }}></textarea>
        </div>
      </label>
    ) : null,
    <div className="Sh-row Sh-ai">
      <i className={'fas ' + (p.aiLoading() ? 'fa-spinner fa-spin' : 'fa-wand-magic-sparkles')}></i>
      {p.aiLoading() ? <span role="status">{plainStep(p.aiProgressStep()) || 'Metin yazılıyor'}</span> : [
        <span>Yapay zekâ</span>,
        AI.map(([k, name, title]) => <button type="button" title={title} onclick={() => p.generateAiCaption(k)}>{name}</button>),
        <button type="button" className={'Sh-link' + (s.note ? ' is-on' : '')} aria-expanded={String(s.note)} onclick={() => (s.note = !s.note)}>{p.aiCustomPrompt() ? 'Not var' : 'Not ekle'}</button>,
      ]}
    </div>,
    s.note ? <input type="text" className="Sh-note" placeholder="Yeni teslimat, eski firması, ilk sefer gibi" aria-label="Yapay zekâya not" value={p.aiCustomPrompt()} oncreate={(v) => v.dom.focus()} oninput={(e) => p.aiCustomPrompt(e.target.value)} /> : null,
    p.aiSources().length ? (
      <div className="Sh-sources"><span>Kaynaklar</span>{p.aiSources().map((x) => <a href={/^https?:\/\//.test(x.url || '') ? x.url : undefined} target="_blank" rel="noopener noreferrer" title={x.title}>{x.title}</a>)}</div>
    ) : null,
  ];
}

const problem = (p) => {
  if (!p.accounts.length) return 'Bağlı bir hesap yok';
  if (!active(p).length) return 'En az bir ağ seçin';
  if (!chosen(p).length) return 'En az bir fotoğraf seçin';
  if (p.uploadingNewImages()) return 'Fotoğraflar yükleniyor';
  const long = active(p).find((n) => Array.from(p[n.msg]() || '').length > n.max);
  if (long) return `${long.name} metni çok uzun`;
  // Metni boş ağa sunucu hiç göndermez
  const empty = active(p).find((n) => !String(p[n.msg]() || '').trim());
  if (empty) return active(p).length === 1 || !p.sh.common.trim() ? 'Metin yazın' : `${empty.name} için metin yazın`;
  if (isPast(p.scheduleTime())) return 'Seçtiğiniz saat geçti';
  return '';
};

export async function submitShare(p) {
  const stop = problem(p);
  if (stop || p.loading) { if (stop) say('error', stop + '.'); return; }
  const nets = active(p);
  const was = NETS.map((n) => p[n.on]());
  NETS.forEach((n) => p[n.on](nets.includes(n)));
  p.loading = true;
  const count = nets.length;
  const when = p.scheduleTime();
  try {
    const res = await p.sendPost();
    const errors = (res && res.errors) || [];
    if (res && res.success === false) throw new Error(errors.join(' ') || res.error || 'Gönderi paylaşılamadı.');
    app.modal.close();
    if (errors.length) say('warning', 'Bazı ağlarda sorun çıktı: ' + errors.join(', '));
    else say('success', when ? `Gönderi planlandı: ${whenLabel(when)}.` : count > 1 ? `Gönderi ${count} ağda paylaşıldı.` : `Gönderi ${nets[0].at} paylaşıldı.`);
  } catch (e) {
    NETS.forEach((n, i) => p[n.on](was[i]));
    say('error', errorText(e, 'Gönderi paylaşılamadı. Yeniden deneyin.'));
  }
  p.loading = false;
  m.redraw();
}

export default function shareView(p) {
  const s = p.sh;
  const on = active(p);
  const stop = problem(p);
  const when = p.scheduleTime();
  const go = stop || (when ? `${whenLabel(when)} için planla` : on.length > 1 ? `${on.length} ağda paylaş` : `${on[0].at} paylaş`);
  const ig = on.some((n) => n.k === 'instagram') && p.activePlatformTab() !== 'facebook' && p.activePlatformTab() !== 'threads';
  const files = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');

  return (
    <div className={'Modal modal-dialog fade ' + p.className()}
      ondragover={(e) => { if (files(e)) { e.preventDefault(); if (s.drop) e.redraw = false; else s.drop = true; } else e.redraw = false; }}
      ondragleave={(e) => { if (e.currentTarget.contains(e.relatedTarget)) e.redraw = false; else s.drop = false; }}
      ondrop={(e) => { if (!files(e)) return; e.preventDefault(); s.drop = false; const f = Array.from(e.dataTransfer.files).filter((x) => x.type.startsWith('image/')); if (f.length) p.startWatermarkUploadFlow(f); }}>
      <div className="Sh-window Sh-focus" tabindex="-1" oncreate={(v) => setTimeout(() => v.dom.isConnected && v.dom.focus({ preventScroll: true }), 60)}>
        <div className="Sh-left">
          {s.preview ? previewArea(p) : [photo(p), tools(p), strip(p)]}
          {s.drop ? <div className="Sh-drop">Fotoğrafları bırakın, sonra imzanızı seçin.</div> : null}
        </div>
        <div className="Sh-panel">
          <div className="Sh-head">
            <h2 className="is-on">Gönderi</h2>
            {p.attrs.canStory ? <button type="button" onclick={() => app.modal.show(StoryModal, { ...p.attrs, canShare: true, images: p.images, imageUrl: undefined, shareState: p.getCurrentModalState() })}>Hikâye</button> : null}
            <button type="button" className="Sh-x" aria-label="Kapat" onclick={() => p.hide()}><i className="fas fa-times"></i></button>
          </div>
          <div className="Sh-accountRow">
            <AccountPick accounts={p.accounts} index={Number(p.selectedAccountIndex())} onchange={(i) => p.selectedAccountIndex(i)}
              note={!p.accounts.length ? 'Ayarlar sayfanızdan hesabınızı bağlayın' : on.length ? on.map((n) => n.name).join(', ') : 'Ağ seçilmedi'} />
            <div className="Sh-nets">
              {NETS.filter((n) => usable(p, n)).map((n) => (
                <button type="button" className={(p[n.on]() ? 'is-on ' : '') + n.cls} aria-pressed={String(p[n.on]())} aria-label={n.name} title={n.name}
                  onclick={() => { p[n.on](!p[n.on]()); if (!p[n.on]() && p.activePlatformTab() === n.k) p.activePlatformTab('all'); }}><i className={n.icon}></i></button>
              ))}
            </div>
          </div>
          <div className="Sh-body">
            {writing(p)}
            {ig ? [
              <label className="Sh-row"><span>Kişi etiketle</span><input type="text" placeholder="@kullanıcı, @kullanıcı" value={p.igUserTags()} oninput={(e) => p.igUserTags(e.target.value)} /></label>,
              <label className="Sh-row"><span>Ortak gönderi</span><input type="text" placeholder="En fazla 3 hesap" value={p.igCollaborators()} oninput={(e) => p.igCollaborators(e.target.value)} /></label>,
            ] : null}
            <When value={when} open={s.when} ontoggle={() => (s.when = !s.when)} onchange={(v) => { p.scheduleTime(v); if (!v) s.when = false; }} />
          </div>
          <button type="button" className="Sh-go" disabled={!!stop || p.loading} onclick={() => submitShare(p)}>{p.loading ? (when ? 'Planlanıyor' : 'Paylaşılıyor') : go}</button>
        </div>
      </div>
      {s.picking ? <FeedPicker taken={p.images} onclose={() => (s.picking = false)} onpick={(urls) => { s.picking = false; p.addImages(urls); }} /> : null}
    </div>
  );
}
