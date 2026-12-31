import app from 'flarum/forum/app';
import PollPhoto from './PollPhoto';
import { icon } from './util';

/**
 * Anket yazma ekranı (yeni tasarım): solda soru ve seçenekler, sağda ayarlar. f: PollForm (alanlar, doğrulama, kaydetme orada).
 * onclose verilirse penceredir, verilmezse anket sayfasının içinde durur.
 */
let serial = 0;
const keys = new WeakMap();
const keyOf = (o) => { if (!keys.has(o)) keys.set(o, 'o' + ++serial); return keys.get(o); };

const local = (days) => dayjs().add(days, 'day').format('YYYY-MM-DDTHH:mm');
const ENDS = [['Süresiz', 0], ['1 gün', 1], ['3 gün', 3], ['1 hafta', 7], ['2 hafta', 14]];

function move(f, from, to) {
  [f.options, f.optionAnswers, f.optionImageUrls].forEach((list) => list.splice(to, 0, list.splice(from, 1)[0]));
}

const autosize = { oncreate: (v) => { v.dom.style.height = v.dom.scrollHeight + 'px'; } };
const grow = (e) => { e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; };

function optionRow(f, o, i, upload) {
  const u = f.ui;
  const fresh = f.state.isNew();
  return (
    <div key={keyOf(o)} className={'Ek-edit' + (u.over === i && u.drag !== i ? ' is-target' : '') + (upload ? '' : ' no-photo')}
      ondragover={(e) => { if (u.drag === undefined) { e.redraw = false; return; } e.preventDefault(); if (u.over === i) e.redraw = false; else u.over = i; }}
      ondrop={(e) => { e.preventDefault(); if (u.drag !== undefined) move(f, u.drag, i); u.drag = u.over = undefined; }}>
      {fresh ? <span className="Ek-grip" title="Sürükleyip sırala" draggable={true} ondragstart={(e) => { u.drag = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }} ondragend={() => { u.drag = u.over = undefined; }}>{icon('grip-vertical')}</span> : <span className="Ek-grip"></span>}
      {upload ? <PollPhoto name="pollOptionImage" option={o} onUpload={(name) => f.pollOptionImageUploadSuccess(f.options.indexOf(o), name)} /> : null}
      <input type="text" placeholder={`${i + 1}. seçenek`} aria-label={`${i + 1}. seçenek`} value={f.optionAnswers[i]() || ''}
        oncreate={(v) => { if (u.focus === o) { u.focus = null; v.dom.focus(); } }}
        oninput={(e) => f.optionAnswers[i](e.target.value)}
        onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(f); } }} />
      {f.options.length > 2 ? <button type="button" className="Ek-remove" title="Seçeneği sil" aria-label={`${i + 1}. seçeneği sil`} onclick={() => f.removeOption(i)}>{icon('xmark')}</button> : null}
    </div>
  );
}

function add(f) {
  const before = f.options.length;
  f.addOption();
  if (f.options.length > before) f.ui.focus = f.options[before];
}

function drop(f, id, label, value, body) {
  const open = f.ui.open === id;
  return (
    <div className={'Ek-drop' + (open ? ' is-open' : '')}>
      <button type="button" className="Ek-line" aria-expanded={String(open)} onclick={() => (f.ui.open = open ? null : id)}><span>{label}</span><b>{value}{icon('chevron-' + (open ? 'up' : 'down'))}</b></button>
      {open ? body() : null}
    </div>
  );
}

const toggle = (label, on, set, disabled, note) => (
  <button type="button" className="Ek-line" role="switch" aria-checked={String(!!on)} disabled={disabled} onclick={() => set(!on)}>
    <span>{label}{note ? <small>{note}</small> : null}</span><i className={'Ek-switch' + (on ? ' is-on' : '')}></i>
  </button>
);

function endRow(f) {
  const end = f.endDate();
  const label = !end ? 'Süresiz' : dayjs(end).isBefore(dayjs()) ? 'Bitti' : dayjs(end).format('D MMMM HH.mm');
  const set = (v) => { f.endDate(v); if (!v) f.hideVotes(false); };
  return drop(f, 'end', 'Bitiş', label, () => (
    <div className="Ek-dropBody">
      <div className="Ek-choices">{ENDS.map(([name, d]) => <button type="button" className={!d && !end ? 'is-on' : ''} onclick={() => { set(d ? local(d) : false); f.ui.open = null; }}>{name}</button>)}</div>
      <input type="datetime-local" aria-label="Bitiş tarihi ve saati" min={f.datepickerMinDate} value={end || ''} onchange={(e) => set(e.target.value || false)} />
    </div>
  ));
}

function limitRow(f) {
  const n = f.options.length;
  const many = f.allowMultipleVotes();
  const max = Number(f.maxVotes()) || 0;
  const label = !many ? 'Tek seçenek' : max && max < n ? `En çok ${max}` : 'İstediği kadar';
  const set = (m2, v) => { f.allowMultipleVotes(m2); f.maxVotes(v); f.ui.open = null; };
  const list = [['Tek seçenek', false, 0], ...Array.from({ length: Math.max(0, n - 2) }, (_, i) => [`En çok ${i + 2}`, true, i + 2]), ['İstediği kadar', true, 0]];
  return drop(f, 'limit', 'Seçim hakkı', label, () => <div className="Ek-dropBody"><div className="Ek-choices">{list.map(([name, a, b]) => <button type="button" className={name === label ? 'is-on' : ''} onclick={() => set(a, b)}>{name}</button>)}</div></div>);
}

export default function pollEditor(f, onclose) {
  f.ui = f.ui || {};
  const upload = app.forum.attribute('canUploadPollImages') !== false;
  const { state } = f;
  const poll = state.poll;
  const drafts = f.attrs.allowDrafts === true && (!poll.exists || poll.isGlobal()) && (state.isNew() || state.isDraft());
  const cover = f.image();
  const busy = state.loading;
  return (
    <form className={'Ek-pollEditor' + (onclose ? '' : ' is-page')} onsubmit={(e) => e.preventDefault()}>
      <div className="Ek-write">
        <textarea className="Ek-question" rows="1" placeholder="Ne sormak istiyorsunuz?" aria-label="Soru" value={f.question() || ''} oncreate={(v) => { autosize.oncreate(v); if (!f.question()) v.dom.focus({ preventScroll: true }); }}
          oninput={(e) => { f.question(e.target.value.replace(/\n/g, ' ')); grow(e); }} onkeydown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}></textarea>
        <textarea className="Ek-sub" rows="1" placeholder="Açıklama ekle" aria-label="Açıklama" value={f.subtitle() || ''} {...autosize} oninput={(e) => { f.subtitle(e.target.value); grow(e); }}></textarea>
        <div className="Ek-edits">{f.options.map((o, i) => optionRow(f, o, i, upload))}</div>
        <button type="button" className="Ek-add" onclick={() => add(f)}>{icon('plus')}Seçenek ekle</button>
      </div>
      <div className="Ek-side">
        <div className="Ek-sideHead"><h2>Anket</h2>{onclose ? <button type="button" className="Ek-x" aria-label="Kapat" onclick={onclose}>{icon('xmark')}</button> : null}</div>
        <div className="Ek-sideBody">
          {endRow(f)}
          {limitRow(f)}
          {toggle('Oy değiştirilebilsin', f.allowChangeVote(), f.allowChangeVote)}
          {toggle('Oy verenler görünsün', f.publicPoll(), f.publicPoll)}
          {toggle('Sonuç anket bitince açılsın', f.endDate() && f.hideVotes(), f.hideVotes, !f.endDate(), f.endDate() ? 'Siz her zaman görürsünüz' : 'Önce bitiş zamanı seçin')}
          {upload ? (
            <div className="Ek-cover">
              <span>Kapak fotoğrafı</span>
              <PollPhoto name="pollImage" poll={poll} label="Ekle" onUpload={(name) => f.pollImageUploadSuccess(name)} />
              {cover ? <input type="text" placeholder="Fotoğrafta ne var?" aria-label="Kapak fotoğrafının açıklaması" value={f.imageAlt() || ''} oninput={(e) => f.imageAlt(e.target.value)} /> : null}
            </div>
          ) : null}
        </div>
        {drafts ? [
          <div className="Ek-draftActs">
            <button type="button" disabled={busy || (state.isDraft() && !state.dirty)} onclick={() => f.onSaveDraft()}>Taslağı kaydet</button>
            <button type="button" disabled={busy} onclick={() => f.schedule()}>Zamanla</button>
          </div>,
          <button type="button" className="Ek-go" disabled={busy} onclick={() => f.publish()}>{busy ? 'Kaydediliyor' : 'Yayınla'}</button>,
        ] : <button type="button" className="Ek-go" disabled={busy || !state.dirty} onclick={() => f.saveModern()}>{busy ? 'Kaydediliyor' : poll.exists ? 'Kaydet' : f.attrs.allowDrafts ? 'Yayınla' : 'Mesaja ekle'}</button>}
      </div>
    </form>
  );
}
