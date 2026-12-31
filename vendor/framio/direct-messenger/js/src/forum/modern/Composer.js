import Component from 'flarum/common/Component';
import { icon, tool } from './util';

const EMOJI = ['❤️', '👍', '😂', '🔥', '🎉', '👏', '😍', '😢', '🙏', '✨'];

/**
 * Yazma alanı.
 * attrs: value, oninput(metin), onsend, placeholder, inputId, accept, onfile(dosya), preview, onclear,
 *        recording, onrecord, onstop, busy, banner { icon, title, text, onclose }
 */
export default class Composer extends Component {
  view() {
    const a = this.attrs;
    const ready = !!(a.value.trim() || a.preview) && !a.busy;
    return (
      <form className="Dm-composer" onsubmit={(e) => { e.preventDefault(); if (ready) { this.emoji = false; a.onsend(); } }}>
        {a.banner ? <div className="Dm-banner">{icon(a.banner.icon)}<span><b>{a.banner.title}</b>{a.banner.text}</span>{tool('fas fa-times', 'Vazgeç', a.banner.onclose)}</div> : null}
        {a.preview ? <div className="Dm-preview"><img src={a.preview} alt="Gönderilecek fotoğraf" />{tool('fas fa-times', 'Fotoğrafı kaldır', a.onclear)}</div> : null}
        {this.emoji ? <div className="Dm-emoji">{EMOJI.map((x) => <button type="button" onclick={() => { a.oninput(a.value + x); this.$('input[type=text]').trigger('focus'); }}>{x}</button>)}</div> : null}
        <div className="Dm-field">
          {tool(this.emoji ? 'fas fa-smile' : 'far fa-smile', 'Emoji', () => { this.emoji = !this.emoji; })}
          <input type="text" id={a.inputId} autocomplete="off" aria-label={a.placeholder} value={a.value} disabled={a.recording} placeholder={a.recording ? 'Ses kaydediliyor' : a.busy ? 'Gönderiliyor' : a.placeholder} oninput={(e) => a.oninput(e.target.value)} />
          {a.recording ? tool('fas fa-stop', 'Kaydı bitir ve gönder', a.onstop, 'is-rec') : a.value.trim() ? null : tool('fas fa-microphone', 'Ses kaydet', a.onrecord)}
          {a.recording ? null : (
            <label title="Fotoğraf ekle">{icon('far fa-image')}<input type="file" accept={a.accept || 'image/*'} aria-label="Fotoğraf ekle" onchange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) a.onfile(f); }} /></label>
          )}
          <button type="submit" className="Dm-go" aria-label="Gönder" disabled={!ready}>{icon('fas fa-paper-plane')}</button>
        </div>
      </form>
    );
  }
}

/** Mikrofon kaydı; bitince ses dosyasını verir. Geri dönen işlev kaydı bitirir. */
export function record(ondone) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error('Bu tarayıcıda ses kaydı yapılamıyor. Site güvenli (https) adresten açılmalı.'));
  return navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
    const parts = [];
    const recorder = new MediaRecorder(stream);
    let keep = true;
    recorder.addEventListener('dataavailable', (e) => parts.push(e.data));
    recorder.addEventListener('stop', () => {
      stream.getTracks().forEach((t) => t.stop());
      if (keep) ondone(new Blob(parts, { type: 'audio/webm' }));
    });
    recorder.start();
    return (send = true) => { keep = send; if (recorder.state !== 'inactive') recorder.stop(); };
  }, () => { throw new Error('Mikrofona izin verilmedi.'); });
}
