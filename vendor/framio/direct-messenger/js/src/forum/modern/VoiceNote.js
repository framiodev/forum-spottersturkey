import Component from 'flarum/common/Component';
import { icon } from './util';

let playing = null;
const time = (s) => (isFinite(s) && s > 0 ? Math.floor(s / 60) + '.' + String(Math.floor(s % 60)).padStart(2, '0') : '');

/** Ses kaydı. Çubuklar kaydın adresinden üretilen bir süstür; dolan kısmı dinlenen yeri gösterir. attrs: src */
export default class VoiceNote extends Component {
  oninit(vnode) {
    super.oninit(vnode);
    let seed = [...String(this.attrs.src)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
    this.bars = Array.from({ length: 24 }, () => {
      seed = (seed * 1103515245 + 12345) >>> 0;
      return 7 + (seed >>> 16) % 20;
    });
    this.at = 0;
    this.audio = new Audio();
    this.audio.preload = 'metadata';
    this.audio.src = this.attrs.src;
    const draw = () => m.redraw();
    ['loadedmetadata', 'play', 'pause'].forEach((name) => this.audio.addEventListener(name, draw));
    this.audio.addEventListener('timeupdate', () => { this.at = this.audio.currentTime; draw(); });
    this.audio.addEventListener('ended', () => { this.at = 0; draw(); });
    this.audio.addEventListener('error', () => { this.failed = true; draw(); });
  }

  onremove() {
    this.audio.pause();
    this.audio.removeAttribute('src');
    if (playing === this.audio) playing = null;
  }

  toggle() {
    if (!this.audio.paused) return this.audio.pause();
    if (playing && playing !== this.audio) playing.pause();
    playing = this.audio;
    this.audio.play().catch(() => {});
  }

  view() {
    const total = this.audio.duration;
    const done = isFinite(total) && total ? this.at / total : 0;
    const on = !this.audio.paused;
    return (
      <span className="Dm-voice">
        <button type="button" disabled={this.failed} aria-label={on ? 'Durdur' : 'Dinle'} onclick={() => this.toggle()}>{icon(on ? 'fas fa-pause' : 'fas fa-play')}</button>
        <span className="Dm-wave" onclick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          if (isFinite(total)) this.audio.currentTime = ((e.clientX - box.left) / box.width) * total;
        }}>{this.bars.map((h, i) => <i className={(i + 1) / this.bars.length <= done ? 'is-done' : ''} style={{ height: h + 'px' }}></i>)}</span>
        <small>{this.failed ? 'Açılamadı' : time(this.at || total) || 'Ses'}</small>
      </span>
    );
  }
}
