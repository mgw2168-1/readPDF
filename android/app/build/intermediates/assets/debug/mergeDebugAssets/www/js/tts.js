/* 语音引擎:优先使用系统自带语音(离线),可切换到在线自然音。 */

export const systemSpeechSupported = () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

let cachedVoices = [];

export function loadVoices({ timeout = 4000 } = {}) {
  if (!systemSpeechSupported()) return Promise.resolve([]);
  return new Promise(resolve => {
    const start = Date.now();
    const tick = () => {
      const v = speechSynthesis.getVoices();
      if (v.length || Date.now() - start > timeout) {
        cachedVoices = v;
        resolve(v);
      } else {
        setTimeout(tick, 250);
      }
    };
    speechSynthesis.onvoiceschanged = () => {
      cachedVoices = speechSynthesis.getVoices();
    };
    tick();
  });
}

export function getVoices() {
  if (!systemSpeechSupported()) return [];
  const v = speechSynthesis.getVoices();
  if (v.length) cachedVoices = v;
  return cachedVoices;
}

export function isZh(v) {
  return /^zh|cmn|yue|wuu/i.test(v.lang || '');
}

export function chineseVoices() {
  return getVoices().filter(isZh);
}

export function pickDefaultVoice(preferredName) {
  const all = getVoices();
  if (preferredName) {
    const exact = all.find(v => v.name === preferredName);
    if (exact) return exact;
  }
  const zh = all.filter(isZh);
  if (!zh.length) return all[0] || null;
  const prefer = [
    /xiaoxiao|晓晓/i, /xiaoyi|晓伊|小艺/i, /tingting|婷婷/i, /huihui|慧慧/i,
    /meijia|美佳/i, /sinji|善怡/i, /yunxi|云希/i, /huawei|华为/i,
    /natural|neural|online|云端|自然/i,
  ];
  for (const re of prefer) {
    const hit = zh.find(v => re.test(v.name) || re.test(v.voiceURI || ''));
    if (hit) return hit;
  }
  const zhCN = zh.filter(v => /^zh[-_]CN/i.test(v.lang));
  const pool = zhCN.length ? zhCN : zh;
  const local = pool.find(v => v.localService);
  return local || pool[0];
}

export class SystemTTS {
  constructor() {
    this._gen = 0;
    this._utter = null;
    this.playing = false;
  }

  get supported() { return systemSpeechSupported(); }

  async init() {
    const v = await loadVoices();
    return v;
  }

  /* 朗读一段文字,结束时 resolve;被 cancel 时也会 resolve。 */
  speak(text, { voice = null, rate = 1, pitch = 1, volume = 1 } = {}) {
    if (!systemSpeechSupported()) {
      return Promise.reject(new Error('这台设备的浏览器不支持系统语音'));
    }
    const gen = ++this._gen;
    return new Promise((resolve, reject) => {
      const u = new SpeechSynthesisUtterance(text);
      u.text = text;
      if (voice) { u.voice = voice; u.lang = voice.lang; }
      else { u.lang = 'zh-CN'; }
      u.rate = clamp(rate, 0.5, 2);
      u.pitch = clamp(pitch, 0.5, 2);
      u.volume = clamp(volume, 0, 1);
      this._utter = u;
      this.playing = true;

      const done = (fn, arg) => {
        if (gen !== this._gen) return resolve();
        this.playing = false;
        this._utter = null;
        fn(arg);
      };
      u.onend = () => done(resolve);
      u.onerror = (e) => {
        const err = e?.error;
        if (err === 'interrupted' || err === 'canceled') return done(resolve);
        done(reject, new Error('语音引擎出错:' + (err || '未知错误')));
      };

      try {
        if (speechSynthesis.paused) speechSynthesis.resume();
        speechSynthesis.speak(u);
      } catch (err) {
        done(reject, err);
      }
    });
  }

  /* 部分浏览器在暂停后 resume 无效,这里保留接口;app 层默认用“取消并重读本句”。 */
  pause() {
    if (!systemSpeechSupported()) return;
    try { speechSynthesis.pause(); } catch {}
    this.playing = false;
  }

  resume() {
    if (!systemSpeechSupported()) return;
    try { speechSynthesis.resume(); } catch {}
    this.playing = true;
  }

  cancel() {
    if (!systemSpeechSupported()) return;
    this._gen++;
    try { speechSynthesis.cancel(); } catch {}
    this.playing = false;
    this._utter = null;
  }
}

/* 在线语音:通过本机/局域网上的神经网络语音服务合成,播放 MP3。
 * 音频元素播放可以在锁屏后继续,并支持系统媒体控制。 */
export class OnlineTTS {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.loop = false;
    this._gen = 0;
    this.currentUrl = '';
    this.playing = false;
    this.rate = 1;
    this.pitch = 1;
    this.voice = 'zh-CN-XiaoxiaoNeural';
    this._preload = null;
  }

  get supported() { return true; }

  setVoice(v) { this.voice = v || 'zh-CN-XiaoxiaoNeural'; }

  get base() {
    const host = location.hostname || '127.0.0.1';
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1' ||
      /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
    if (isLocal) {
      return `${location.protocol === 'https:' ? 'https' : 'http'}://${host}:8125/tts`;
    }
    return location.origin + '/api/tts';
  }

  _url(text, rate = this.rate, pitch = this.pitch) {
    const p = new URLSearchParams();
    p.set('text', text);
    p.set('voice', this.voice);
    p.set('rate', String(Math.max(-40, Math.min(40, Math.round((rate - 1) * 100)))));
    p.set('pitch', String(Math.max(-15, Math.min(15, Math.round((pitch - 1) * 30)))));
    return this.base + '?' + p.toString();
  }

  prefetch(text, rate = this.rate, pitch = this.pitch) {
    if (!text) return;
    try {
      if (!this._preload) this._preload = new Audio();
      const a = this._preload;
      a.preload = 'auto';
      a.src = this._url(text, rate, pitch);
      a.load();
    } catch {}
  }

  speak(text, { rate = 1, pitch = 1, prefetch = null } = {}) {
    const gen = ++this._gen;
    this.rate = rate;
    this.pitch = pitch;
    return new Promise((resolve, reject) => {
      const a = this.audio;
      a.pause();
      a.onended = null; a.onerror = null; a.onplaying = null;
      const url = this._url(text, rate, pitch);
      this.currentUrl = url;
      let started = false;
      const timer = setTimeout(() => {
        if (gen === this._gen && !started) {
          cleanup();
          reject(new Error('在线语音加载超时,请检查网络'));
        }
      }, 15000);

      this._resolve = () => { if (gen === this._gen) { this.playing = false; } resolve(); };
      const cleanup = () => {
        clearTimeout(timer);
        a.onended = null; a.onerror = null; a.onplaying = null;
      };
      a.onended = () => { if (gen !== this._gen) return resolve(); cleanup(); this.playing = false; resolve(); };
      a.onerror = () => { if (gen !== this._gen) return resolve(); cleanup(); this.playing = false; reject(new Error('连不上在线语音,请检查网络')); };
      a.onplaying = () => {
        started = true; this.playing = true;
        this._resolve = null;
        if (prefetch) this.prefetch(prefetch, rate, pitch);
      };

      a.src = url;
      a.play().catch(err => {
        if (gen !== this._gen) return resolve();
        cleanup();
        reject(new Error('浏览器阻止了播放:' + err.message));
      });
    });
  }

  cancel() {
    this._gen++;
    if (this._resolve) { const r = this._resolve; this._resolve = null; r(); }
    try { this.audio.pause(); } catch {}
    this.audio.removeAttribute('src');
    try { this.audio.load(); } catch {}
    this.playing = false;
  }

  pause() { try { this.audio.pause(); } catch {} this.playing = false; }
  resume() {
    if (this.audio.src) this.audio.play().catch(() => {});
  }
}

function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
