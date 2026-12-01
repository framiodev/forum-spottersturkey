import app from 'flarum/forum/app';

/**
 * Gemini Live API (BidiGenerateContent) gerçek zamanlı sesli sohbet istemcisi.
 * Kullanıcının kendi Google Gemini API anahtarı üzerinden doğrudan 16 kHz PCM mikrofon →
 * 24 kHz PCM doğal Türkçe ses akışı ve anında araya girme (barge-in) desteği sağlar.
 */
function b64FromBytes(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function bytesFromB64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function downsampleTo16k(float32, inRate) {
  if (inRate === 16000) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inRate / 16000;
  const len = Math.max(1, Math.floor(float32.length / ratio));
  const out = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const idx = Math.min(float32.length - 1, Math.floor(i * ratio));
    const s = Math.max(-1, Math.min(1, float32[idx]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

export class LiveVoiceSession {
  constructor({ onState, onUserText, onAssistantText, onToolCall, onError, voice = 'Kore' } = {}) {
    this.onState = onState || (() => {});
    this.onUserText = onUserText || (() => {});
    this.onAssistantText = onAssistantText || (() => {});
    this.onToolCall = onToolCall || null;
    this.onError = onError || (() => {});
    this.voice = voice;

    this.ws = null;
    this.stream = null;
    this.inCtx = null;
    this.outCtx = null;
    this.proc = null;
    this.nextPlayTime = 0;
    this.activeSources = [];
    this.ready = false;
    this.closed = false;
    this.userBuf = '';
    this.botBuf = '';
  }

  async start() {
    this.closed = false;
    this.onState('connecting');

    const apiUrl = app.forum && app.forum.attribute('apiUrl');
    const cfg = await app.request({
      method: 'GET',
      url: apiUrl + '/framio-assistant/live-cfg',
      errorHandler: () => {},
    });

    if (!cfg || !cfg.ok) {
      this.onState('idle');
      const err = new Error((cfg && cfg.error) || 'Canlı sesli bağlantı başlatılamadı.');
      err.needKey = !!(cfg && cfg.need_key);
      throw err;
    }

    // Mikrofon erişimi
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.inCtx = new AudioCtx();
    this.outCtx = new AudioCtx({ sampleRate: 24000 });
    this.nextPlayTime = this.outCtx.currentTime;

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(cfg.url);
      this.ws = ws;
      ws.binaryType = 'arraybuffer';

      ws.onopen = () => {
        const modelName = cfg.model.startsWith('models/') ? cfg.model : 'models/' + cfg.model;
        const setup = {
          model: modelName,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: this.voice || 'Kore' },
              },
            },
          },
          systemInstruction: {
            parts: [{ text: cfg.system || 'Doğal ve sıcak bir Türkçe sesli asistansın.' }],
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        };
        if (Array.isArray(cfg.tools) && cfg.tools.length) {
          setup.tools = [{ functionDeclarations: cfg.tools }];
        }
        ws.send(JSON.stringify({ setup }));
      };

      ws.onmessage = async (ev) => {
        let txt = '';
        if (typeof ev.data === 'string') txt = ev.data;
        else if (ev.data instanceof Blob) txt = await ev.data.text();
        else if (ev.data instanceof ArrayBuffer) txt = new TextDecoder().decode(ev.data);
        if (!txt) return;

        let msg;
        try {
          msg = JSON.parse(txt);
        } catch (e) {
          return;
        }

        if (msg.setupComplete) {
          this.ready = true;
          this.startMic();
          this.onState('listening');
          resolve();
          return;
        }

        if (msg.toolCall && Array.isArray(msg.toolCall.functionCalls) && this.onToolCall) {
          const responses = [];
          for (const fc of msg.toolCall.functionCalls) {
            const result = await this.onToolCall({ id: fc.id, name: fc.name, args: fc.args || {} });
            responses.push({
              id: fc.id,
              name: fc.name,
              response: { result: result || { ok: true } },
            });
          }
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
          }
          return;
        }

        const sc = msg.serverContent;
        if (!sc) return;

        if (sc.interrupted) {
          this.flushAudio();
          this.onState('listening');
        }

        if (sc.inputTranscription && sc.inputTranscription.text) {
          this.userBuf += sc.inputTranscription.text;
        }
        if (sc.outputTranscription && sc.outputTranscription.text) {
          this.botBuf += sc.outputTranscription.text;
        }

        if (sc.modelTurn && Array.isArray(sc.modelTurn.parts)) {
          for (const p of sc.modelTurn.parts) {
            const inline = p.inlineData || p.inline_data;
            if (inline && inline.data && String(inline.mimeType || inline.mime_type || '').includes('pcm')) {
              this.onState('speaking');
              this.playPcm24k(inline.data);
            }
          }
        }

        if (sc.turnComplete) {
          if (this.userBuf.trim()) {
            this.onUserText(this.userBuf.trim());
            this.userBuf = '';
          }
          if (this.botBuf.trim()) {
            this.onAssistantText(this.botBuf.trim());
            this.botBuf = '';
          }
          this.onState('listening');
        }
      };

      ws.onerror = () => {
        const err = new Error('Gemini Live bağlantısı kurulamadı. API anahtarınızı kontrol edin.');
        if (!this.ready) reject(err);
        else this.onError(err.message);
      };

      ws.onclose = () => {
        if (!this.closed) {
          this.stop();
        }
      };
    });
  }

  async startMic() {
    if (!this.stream || !this.inCtx || !this.ws) return;
    const src = this.inCtx.createMediaStreamSource(this.stream);
    const sendChunk = (float32) => {
      if (!this.ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const pcm16 = downsampleTo16k(float32, this.inCtx.sampleRate);
      const b64 = b64FromBytes(new Uint8Array(pcm16.buffer));
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            mediaChunks: [{ mimeType: 'audio/pcm;rate=16000', data: b64 }],
          },
        })
      );
    };

    // Modern düşük gecikmeli AudioWorklet (desteklenmiyorsa ScriptProcessorNode yedeği)
    if (this.inCtx.audioWorklet && window.AudioWorkletNode) {
      try {
        const code = `class FramioMicProc extends AudioWorkletProcessor {
          process(inputs) {
            const ch = inputs[0] && inputs[0][0];
            if (ch && ch.length) this.port.postMessage(ch);
            return true;
          }
        }
        registerProcessor('framio-mic-proc', FramioMicProc);`;
        const blobUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
        await this.inCtx.audioWorklet.addModule(blobUrl);
        URL.revokeObjectURL(blobUrl);
        const node = new AudioWorkletNode(this.inCtx, 'framio-mic-proc');
        node.port.onmessage = (e) => sendChunk(e.data);
        src.connect(node);
        this.proc = node;
        return;
      } catch (e) {}
    }

    const proc = this.inCtx.createScriptProcessor(4096, 1, 1);
    this.proc = proc;
    proc.onaudioprocess = (e) => sendChunk(e.inputBuffer.getChannelData(0));
    src.connect(proc);
    proc.connect(this.inCtx.destination);
  }

  playPcm24k(b64) {
    if (!this.outCtx) return;
    if (this.outCtx.state === 'suspended') this.outCtx.resume().catch(() => {});
    const bytes = bytesFromB64(b64);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const samples = Math.floor(bytes.byteLength / 2);
    if (!samples) return;
    const float32 = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      float32[i] = view.getInt16(i * 2, true) / 32768;
    }
    const buf = this.outCtx.createBuffer(1, samples, 24000);
    buf.getChannelData(0).set(float32);
    const src = this.outCtx.createBufferSource();
    src.buffer = buf;
    src.connect(this.outCtx.destination);

    const now = this.outCtx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextPlayTime);
    src.start(startAt);
    this.nextPlayTime = startAt + buf.duration;
    this.activeSources.push(src);
    src.onended = () => {
      this.activeSources = this.activeSources.filter((s) => s !== src);
    };
  }

  flushAudio() {
    this.activeSources.forEach((s) => {
      try {
        s.stop();
      } catch (e) {}
    });
    this.activeSources = [];
    if (this.outCtx) this.nextPlayTime = this.outCtx.currentTime;
  }

  stop() {
    this.closed = true;
    this.ready = false;
    this.flushAudio();
    try {
      if (this.ws && this.ws.readyState <= 1) this.ws.close();
    } catch (e) {}
    this.ws = null;
    try {
      if (this.proc) this.proc.disconnect();
    } catch (e) {}
    this.proc = null;
    try {
      if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    } catch (e) {}
    this.stream = null;
    try {
      if (this.inCtx) this.inCtx.close();
    } catch (e) {}
    try {
      if (this.outCtx) this.outCtx.close();
    } catch (e) {}
    this.inCtx = null;
    this.outCtx = null;
    this.onState('idle');
  }
}
