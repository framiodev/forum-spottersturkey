import app from 'flarum/forum/app';
/**
 * Framio Asistan: ses tanıma (tarayıcının kendi Türkçe tanıması, ücretsiz) ve sesli yanıt.
 */
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export function canListen() {
  return !!Recognition;
}

/** Tek bir cümle dinler */
export function listenOnce({ onInterim } = {}) {
  return new Promise((resolve, reject) => {
    if (!Recognition) return reject(new Error('Bu tarayıcı ses tanımayı desteklemiyor.'));
    const r = new Recognition();
    r.lang = 'tr-TR';
    r.interimResults = true;
    r.maxAlternatives = 1;
    let final = '';
    r.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) final += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      if (onInterim) onInterim(final + interim);
    };
    r.onerror = (e) => reject(new Error(e.error === 'not-allowed' ? 'Mikrofon izni verilmedi.' : 'Ses anlaşılamadı.'));
    r.onend = () => resolve(final.trim());
    r.start();
  });
}

// Türkçe harf okunuşları (plakalar harf harf okunur)
const LETTERS = { A: 'a', B: 'be', C: 'ce', Ç: 'çe', D: 'de', E: 'e', F: 'fe', G: 'ge', Ğ: 'yumuşak ge', H: 'he', I: 'ı', İ: 'i', J: 'je', K: 'ke', L: 'le', M: 'me', N: 'ne', O: 'o', Ö: 'ö', P: 'pe', R: 're', S: 'se', Ş: 'şe', T: 'te', U: 'u', Ü: 'ü', V: 've', Y: 'ye', Z: 'ze', Q: 'kü', W: 've', X: 'iks' };

/**
 * Yazımı okunuşa çevirir: admin'in telaffuz sözlüğü ("Mercedes=Mersedes" satırları) ve plakalar.
 * Sözlük admin ayarından gelir; sitede tanımlı değilse yalnızca plaka kuralı uygulanır.
 */
export function pronounce(text) {
  let out = String(text || '').replace(/[*_#>]/g, '');

  // Plaka: "02 ADH 788" → "sıfır iki, a de he, 788" (il kodu tek tek, harfler harf adıyla)
  out = out.replace(/\b(\d)(\d)\s*([A-ZÇĞİÖŞÜ]{1,3})\s*(\d{2,5})\b/gu, (all, a, b, letters, num) => {
    const digit = ['sıfır', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
    const code = a === '0' ? 'sıfır ' + digit[+b] : a + b;
    return `${code}, ${[...letters].map((l) => LETTERS[l] || l).join(' ')}, ${num}`;
  });

  const dict = String(app.forum.attribute('framioAssistantSay') || '')
    .split(/\r?\n/)
    .map((l) => l.split('='))
    .filter((p) => p.length === 2 && p[0].trim() && p[1].trim())
    .sort((x, y) => y[0].trim().length - x[0].trim().length);
  dict.forEach(([from, to]) => {
    const re = new RegExp('(^|[^\\p{L}])' + from.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=$|[^\\p{L}])', 'giu');
    out = out.replace(re, (m, pre) => pre + to.trim());
  });

  return out;
}

// Konuşmalar sıraya girer: asistan bir cümleyi bitirmeden ne yeni cümleye ne de işe geçer
let queue = Promise.resolve();
let speaking = 0;
let activeAudio = null;
let activeResolve = null;
let activeAbort = null;
const audioCache = new Map();

/** Tarayıcı sesleri asenkron yüklenir; en doğal Türkçe sesi seçer */
function bestTurkishVoice() {
  if (!window.speechSynthesis) return Promise.resolve(null);
  const pick = (voices) => {
    const tr = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('tr'));
    if (!tr.length) return null;
    const score = (v) => {
      const n = (v.name || '').toLowerCase();
      let s = 0;
      if (n.includes('natural') || n.includes('neural')) s += 50;
      if (n.includes('online')) s += 40;
      if (n.includes('emel') || n.includes('ahmet')) s += 35;
      if (n.includes('google')) s += 30;
      if (n.includes('yelda')) s += 15;
      if (!v.localService) s += 10;
      return s;
    };
    return tr.sort((a, b) => score(b) - score(a))[0];
  };
  const now = window.speechSynthesis.getVoices();
  if (now && now.length) return Promise.resolve(pick(now));
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(pick(window.speechSynthesis.getVoices() || [])), 350);
    window.speechSynthesis.onvoiceschanged = () => {
      clearTimeout(timer);
      resolve(pick(window.speechSynthesis.getVoices() || []));
    };
  });
}

/** Sunucu taraflı doğal yapay zeka sesi (Gemini TTS / OpenAI TTS) */
async function fetchAiAudio(spokenText, signal) {
  let voice = 'Kore';
  try {
    voice = localStorage.getItem('framio-ai-voice') || 'Kore';
  } catch (e) {}
  const cacheKey = voice + '|' + spokenText;
  if (audioCache.has(cacheKey)) return audioCache.get(cacheKey);
  const apiUrl = app.forum && app.forum.attribute('apiUrl');
  if (!apiUrl) return null;
  try {
    const res = await fetch(apiUrl + '/framio-assistant/tts', {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': (app.session && app.session.csrfToken) || '',
      },
      body: JSON.stringify({ text: spokenText, voice }),
    });
    if (!res.ok || res.status === 204) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('audio/')) return null;
    const blob = await res.blob();
    if (!blob || blob.size < 256) return null;
    const url = URL.createObjectURL(blob);
    if (audioCache.size >= 25) {
      const firstKey = audioCache.keys().next().value;
      URL.revokeObjectURL(audioCache.get(firstKey));
      audioCache.delete(firstKey);
    }
    audioCache.set(cacheKey, url);
    return url;
  } catch (e) {
    return null;
  }
}

function playAudioUrl(url) {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    activeAudio = audio;
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      if (activeAudio === audio) activeAudio = null;
      if (activeResolve === finish) activeResolve = null;
      resolve(ok);
    };
    activeResolve = finish;
    const guard = setTimeout(() => finish(false), 25000);
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    audio.play().catch(() => finish(false));
  });
}

function speakBrowser(spokenText) {
  return new Promise(async (resolve) => {
    if (!window.speechSynthesis) return resolve();
    try {
      const u = new SpeechSynthesisUtterance(spokenText);
      u.lang = 'tr-TR';
      const voice = await bestTurkishVoice();
      if (voice) u.voice = voice;
      u.rate = 1.0;
      u.pitch = 1.0;
      // Bazı tarayıcılar "end" olayını kaçırabilir: metin uzunluğuna göre üst sınır
      const guard = setTimeout(resolve, 2000 + String(spokenText).length * 95);
      const done = () => {
        clearTimeout(guard);
        resolve();
      };
      u.onend = done;
      u.onerror = done;
      window.speechSynthesis.speak(u);
    } catch (e) {
      resolve();
    }
  });
}

/** Sesi önceden indirir (metinle aynı anda çalmak için; en fazla timeoutMs bekler) */
export async function prefetchSpeech(text, timeoutMs = 4000) {
  if (!text) return null;
  const spokenText = pronounce(text).trim();
  if (!spokenText) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const url = await fetchAiAudio(spokenText, ctrl.signal);
    clearTimeout(timer);
    return url;
  } catch (e) {
    clearTimeout(timer);
    return null;
  }
}

/** Türkçe sesli yanıt; önce doğal AI TTS dener (varsa önceden indirilmiş URL'yi anında çalar), olmazsa tarayıcı sesine düşer */
export function speak(text, preloadedUrl = null) {
  if (!text) return queue;
  const spokenText = pronounce(text).trim();
  if (!spokenText) return queue;
  speaking++;
  queue = queue.then(async () => {
    if (preloadedUrl) {
      const played = await playAudioUrl(preloadedUrl);
      if (played) return;
    }
    const ctrl = new AbortController();
    activeAbort = ctrl;
    const url = await fetchAiAudio(spokenText, ctrl.signal);
    if (activeAbort === ctrl) activeAbort = null;
    if (ctrl.signal.aborted) return;
    if (url) {
      const played = await playAudioUrl(url);
      if (played) return;
    }
    if (!ctrl.signal.aborted) {
      await speakBrowser(spokenText);
    }
  });
  const mine = queue;
  mine.then(() => {
    speaking = Math.max(0, speaking - 1);
  });
  return mine;
}

/** Asistan şu an konuşuyor mu / konuşması bitene kadar bekle */
export function isSpeaking() {
  return speaking > 0;
}
export function whenQuiet() {
  return queue;
}

/** Konuşmayı hemen kes (kullanıcı araya girdiğinde) */
export function hush() {
  try {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.currentTime = 0;
      activeAudio = null;
    }
    if (activeResolve) {
      const fn = activeResolve;
      activeResolve = null;
      fn(false);
    }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  } catch (e) {}
}

/**
 * Uyandırma sözü dinleyicisi: arka planda sürekli dinler; söz duyulunca geri kalan cümleyi komut
 * olarak verir ("Hey Arşiv, 06 ABC 123'ü paylaş" → "06 ABC 123'ü paylaş").
 */
export function wakeListener(phrases, onWake) {
  if (!Recognition) return { stop() {} };
  const norm = (s) =>
    String(s || '')
      .toLocaleLowerCase('tr-TR')
      .replace(/[^a-zçğıöşü0-9 ]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const list = phrases.map(norm).filter(Boolean);
  let stopped = false;
  let r = null;
  let paused = false;

  const start = () => {
    if (stopped || paused) return;
    r = new Recognition();
    r.lang = 'tr-TR';
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      // Asistan konuşurken duyduklarını kendi sesi sayar; uyanmaz
      if (speaking > 0) return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (!e.results[i].isFinal) continue;
        const heard = norm(e.results[i][0].transcript);
        const hit = list.find((p) => heard.includes(p));
        if (hit) {
          const rest = heard.slice(heard.indexOf(hit) + hit.length).trim();
          onWake(rest);
        }
      }
    };
    // Tarayıcı belli aralıklarla dinlemeyi kapatır; sessizce yeniden başlatılır
    r.onend = () => setTimeout(start, 400);
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') stopped = true;
    };
    try {
      r.start();
    } catch (e) {}
  };
  start();

  return {
    stop() {
      stopped = true;
      try {
        r && r.stop();
      } catch (e) {}
    },
    // Asistan kendisi dinlerken uyandırma dinleyicisi susar (mikrofon çakışmasın)
    pause() {
      paused = true;
      try {
        r && r.stop();
      } catch (e) {}
    },
    resume() {
      if (!paused) return;
      paused = false;
      start();
    },
  };
}
