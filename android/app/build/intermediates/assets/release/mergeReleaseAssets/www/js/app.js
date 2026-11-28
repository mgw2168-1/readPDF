/* 听页 · 文件朗读器 — 主程序 */
import { parseFile } from './parse.js';
import { listBooks, getContent, saveBook, updateBook, deleteBook, newId } from './store.js';
import {
  SystemTTS, OnlineTTS, systemSpeechSupported, loadVoices, getVoices,
  chineseVoices, pickDefaultVoice, isZh,
} from './tts.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

const SETTINGS_KEY = 'tingshu.settings.v1';
const DEFAULTS = {
  theme: 'auto',
  fontSize: 19,
  lineHeight: 1.9,
  rate: 0.95,
  pitch: 0.98,
  voiceName: '',
  engine: 'online',
  onlineVoice: 'zh-CN-XiaoxiaoNeural',
  autoScroll: true,
  keepAwake: false,
};

const COVERS = [
  ['#83523a', '#47281a'],
  ['#5f6850', '#333b2b'],
  ['#4d5e72', '#283442'],
  ['#76485b', '#412531'],
  ['#746043', '#443523'],
  ['#3f5f5a', '#213735'],
  ['#6a5260', '#392b36'],
];

const SAMPLE_TEXT = '夜色渐深,窗外的风轻轻掠过树梢。忙碌了一天,现在,请把身体交给椅背,把耳朵交给我。我们就这样,安安静静地,读完这一页。';

const NATIVE = (typeof window.AndroidPlayer !== 'undefined' && window.AndroidPlayer) || null;
const NATIVE_MODE = !!NATIVE;

let settings = loadSettings();
let state = {
  books: [],
  book: null,
  content: null,
  chunks: [],
  chunkStarts: [],
  totalChars: 0,
  paraFirstChunk: new Map(),
  idx: 0,
  playing: false,
  playToken: 0,
  nativeBookId: null,
  voices: [],
  voice: null,
  engine: null,
  preview: null,
  sleep: { mode: 'off', remainSec: 0, untilChapterPi: null, minutes: 0 },
  sleepTimer: null,
  wakeLock: null,
  persistTimer: null,
  activeEl: null,
  activePi: -1,
  autoScrollPauseUntil: 0,
  importBusy: false,
  confirmResolver: null,
  toastTimer: null,
};

const els = {
  viewLibrary: $('#view-library'),
  viewReader: $('#view-reader'),
  bookGrid: $('#book-grid'),
  empty: $('#empty-state'),
  shelfHead: $('#shelf-head'),
  bookCount: $('#book-count'),
  continueWrap: $('#continue-wrap'),
  text: $('#text'),
  reading: $('#reading'),
  readingEnd: $('#reading-end'),
  rTitle: $('#r-title'),
  rChapter: $('#r-chapter'),
  voiceWarning: $('#voice-warning'),
  voiceWarningText: $('#voice-warning-text'),
  nowLine: $('#now-line'),
  playIcon: $('#play-icon'),
  progress: $('#progress'),
  pPercent: $('#p-percent'),
  pRemain: $('#p-remain'),
  rateChip: $('#btn-rate'),
  sleepChip: $('#btn-sleep'),
  voiceChip: $('#btn-voice'),
  voiceChipLabel: $('#voice-chip-label'),
  backdrop: $('#backdrop'),
  sheetToc: $('#sheet-toc'),
  sheetSettings: $('#sheet-settings'),
  tocList: $('#toc-list'),
  popRate: $('#pop-rate'),
  popSleep: $('#pop-sleep'),
  importModal: $('#import-modal'),
  confirmModal: $('#confirm-modal'),
  toast: $('#toast'),
  fileInput: $('#file-input'),
  themeMeta: document.querySelector('meta[name="theme-color"]'),
};

/* ---------------- 设置 ---------------- */

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return { ...DEFAULTS, ...raw };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
}

const mql = window.matchMedia('(prefers-color-scheme: dark)');

function appliedTheme() {
  return settings.theme === 'auto' ? (mql.matches ? 'dark' : 'light') : settings.theme;
}

function applyTheme() {
  const t = appliedTheme();
  document.documentElement.dataset.theme = t;
  if (els.themeMeta) els.themeMeta.content = t === 'dark' ? '#131315' : '#f3eee4';
  $$('#theme-seg button').forEach(b => b.classList.toggle('active', b.dataset.themeChoice === settings.theme));
  if (NATIVE_MODE) {
    try { NATIVE.setThemeMode(t === 'dark'); } catch {}
  }
}

function applyReadingStyle() {
  document.documentElement.style.setProperty('--reader-font', settings.fontSize + 'px');
  document.documentElement.style.setProperty('--reader-line', settings.lineHeight);
}

mql.addEventListener('change', () => { if (settings.theme === 'auto') applyTheme(); });

/* ---------------- 工具 ---------------- */

function coverOf(title) {
  let h = 0;
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0;
  return COVERS[h % COVERS.length];
}

function fmtDuration(sec) {
  if (!isFinite(sec) || sec <= 0) return '不到 1 分钟';
  if (sec < 60) return '不到 1 分钟';
  const m = Math.round(sec / 60);
  if (m < 60) return `约 ${m} 分钟`;
  const h = Math.floor(m / 60), mm = m % 60;
  return mm ? `约 ${h} 小时 ${mm} 分钟` : `约 ${h} 小时`;
}

function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function icon(id, cls = 'ic') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', cls);
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#' + id);
  svg.appendChild(use);
  return svg;
}

function toast(msg, ms = 2600) {
  clearTimeout(state.toastTimer);
  els.toast.textContent = msg;
  els.toast.hidden = false;
  state.toastTimer = setTimeout(() => { els.toast.hidden = true; }, ms);
}

/* ---------------- 语音 ---------------- */

function getSystemEngine() {
  if (!state.systemEngine) state.systemEngine = new SystemTTS();
  return state.systemEngine;
}
function getOnlineEngine() {
  if (!state.onlineEngine) state.onlineEngine = new OnlineTTS();
  state.onlineEngine.setVoice(settings.onlineVoice);
  return state.onlineEngine;
}
function activeEngine() {
  return settings.engine === 'online' ? getOnlineEngine() : getSystemEngine();
}

async function initVoices({ quiet = true } = {}) {
  if (!systemSpeechSupported()) {
    state.voices = [];
    updateVoiceUI();
    return;
  }
  state.voices = await loadVoices({ timeout: quiet ? 2500 : 5000 });
  if (!state.voices.length) state.voices = getVoices();
  state.voice = pickDefaultVoice(settings.voiceName);
  if (state.voice && !settings.voiceName) {
    settings.voiceName = state.voice.name;
    saveSettings();
  }
  updateVoiceUI();
  if (systemSpeechSupported()) {
    speechSynthesis.addEventListener('voiceschanged', () => {
      state.voices = getVoices();
      state.voice = pickDefaultVoice(settings.voiceName);
      updateVoiceUI();
    }, { once: false });
  }
}

function updateVoiceUI() {
  const zh = state.voices.filter(isZh);
  const sel = $('#voice-select');
  const hint = $('#voice-hint');
  if (sel) {
    sel.replaceChildren();
    const list = zh.length ? zh : state.voices;
    if (!list.length) {
      const o = document.createElement('option');
      o.textContent = systemSpeechSupported() ? '未检测到可用声音' : '浏览器不支持系统语音';
      o.value = '';
      sel.appendChild(o);
      sel.disabled = true;
    } else {
      sel.disabled = settings.engine === 'online';
      for (const v of list) {
        const o = document.createElement('option');
        o.value = v.name;
        o.textContent = `${v.name} · ${v.lang}${v.localService ? ' · 离线' : ' · 在线'}`;
        if (state.voice && v.name === state.voice.name) o.selected = true;
        sel.appendChild(o);
      }
    }
  }
  const onlineRow = $('#online-voice-row');
  const sysRow = $('#voice-row');
  if (onlineRow) onlineRow.hidden = settings.engine !== 'online';
  if (sysRow) sysRow.hidden = settings.engine === 'online';
  const onlineSel = $('#online-voice-select');
  if (onlineSel) onlineSel.value = settings.onlineVoice || 'zh-CN-XiaoxiaoNeural';
  if (hint) {
    if (settings.engine === 'online') {
      hint.textContent = '在线语音使用神经网络声音,需要联网;适合锁屏长时间听。';
    } else if (!systemSpeechSupported()) {
      hint.textContent = '这个浏览器不支持系统语音,请使用在线语音。';
    } else if (!zh.length) {
      hint.textContent = '没有找到中文系统语音,朗读可能不会出声。可以在系统设置里安装中文语音,或切换到在线语音。';
    } else {
      const local = zh.filter(v => v.localService).length;
      hint.textContent = `找到 ${zh.length} 个中文声音,其中 ${local} 个可离线使用。`;
    }
  }
  const onlineHint = $('#online-hint');
  if (onlineHint) onlineHint.hidden = settings.engine !== 'online';
  const refreshBtn = $('#btn-refresh-voices');
  if (refreshBtn) refreshBtn.hidden = settings.engine === 'online';
  const noSystem = !systemSpeechSupported();
  const noZh = settings.engine === 'system' && (noSystem || !zh.length);
  els.voiceWarning.hidden = !noZh || !state.book;
  if (noZh) {
    els.voiceWarningText.textContent = noSystem
      ? '这个浏览器没有系统语音,可以先用在线语音。'
      : '没有找到中文系统语音,朗读可能不会出声。可以先用在线语音。';
  }
  els.voiceChipLabel.textContent = settings.engine === 'online' ? '在线' : '声音';
  els.voiceChip.classList.toggle('active', settings.engine === 'online');
}

function setEngine(name) {
  if (name === settings.engine) return;
  const wasPlaying = state.playing;
  if (wasPlaying) pause();
  if (NATIVE_MODE && settings.engine === 'online' && name !== 'online') {
    try { NATIVE.stop(); } catch {}
    state.nativeBookId = null;
  }
  settings.engine = name;
  saveSettings();
  activeEngine();
  updateVoiceUI();
  syncSettingsUI();
  if (wasPlaying) play();
}

/* ---------------- 书架 ---------------- */

async function refreshLibrary() {
  state.books = await listBooks();
  renderLibrary();
}

function renderLibrary() {
  const books = state.books;
  const has = books.length > 0;
  els.empty.hidden = has;
  els.shelfHead.hidden = !has;
  els.bookCount.textContent = has ? `${books.length} 本` : '';
  els.continueWrap.replaceChildren();
  els.bookGrid.replaceChildren();

  if (!has) return;

  const recent = books[0];
  els.continueWrap.appendChild(buildContinueCard(recent));

  books.forEach((book, i) => {
    const card = buildBookCard(book);
    card.style.animationDelay = Math.min(i * 35, 280) + 'ms';
    els.bookGrid.appendChild(card);
  });
}

function buildContinueCard(book) {
  const [c1, c2] = coverOf(book.title);
  const pct = Math.round(book.progress?.percent || 0);
  const elapsed = book.chars ? book.chars / (4.2 * settings.rate) : 0;
  const chapter = chapterTitleForBook(book);

  const wrap = document.createElement('div');
  wrap.className = 'continue-card';

  const cover = document.createElement('div');
  cover.className = 'continue-cover';
  cover.style.background = `linear-gradient(155deg, ${c1}, ${c2})`;
  const kick = document.createElement('div');
  kick.className = 'cover-kicker';
  kick.textContent = (book.format || 'PDF').toUpperCase();
  const ct = document.createElement('div');
  ct.className = 'cover-mini-title';
  ct.textContent = book.title;
  cover.append(kick, ct);

  const info = document.createElement('div');
  info.className = 'continue-info';
  const eyebrow = document.createElement('div');
  eyebrow.className = 'continue-eyebrow';
  eyebrow.textContent = pct >= 99.5 ? '已读完 · 重温' : pct > 0 ? '接着上次' : '开始听这本书';
  const h2 = document.createElement('h2');
  h2.textContent = book.title;
  const sub = document.createElement('div');
  sub.className = 'continue-sub';
  sub.textContent = pct > 0
    ? `${chapter ? chapter + ' · ' : ''}已听 ${pct}% · 还剩${fmtDuration(elapsed * (1 - pct / 100))}`
    : `${(book.format || '').toUpperCase()} · 全长${fmtDuration(elapsed)}`;
  const bar = document.createElement('div');
  bar.className = 'continue-bar';
  const fill = document.createElement('span');
  fill.style.width = pct + '%';
  bar.appendChild(fill);
  info.append(eyebrow, h2, sub, bar);

  const playBtn = document.createElement('button');
  playBtn.className = 'continue-play';
  playBtn.setAttribute('aria-label', '继续听');
  playBtn.appendChild(icon('i-play'));
  playBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openBook(book.id, { autoplay: true });
  });

  wrap.append(cover, info, playBtn);
  wrap.addEventListener('click', () => openBook(book.id, { autoplay: false }));
  return wrap;
}

function chapterTitleForBook(book) {
  // 书架上的章节名需要内容,这里只显示格式;保留占位
  return '';
}

function buildBookCard(book) {
  const [c1, c2] = coverOf(book.title);
  const pct = Math.round(book.progress?.percent || 0);
  const est = book.chars ? fmtDuration(book.chars / (4.2 * settings.rate)) : '';

  const card = document.createElement('div');
  card.className = 'book-card';
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', book.title);

  const cover = document.createElement('div');
  cover.className = 'book-cover';
  cover.style.background = `linear-gradient(155deg, ${c1}, ${c2})`;

  const top = document.createElement('div');
  top.className = 'cover-top';
  const kick = document.createElement('span');
  kick.className = 'cover-kicker';
  kick.textContent = (book.format || 'PDF').toUpperCase();
  top.appendChild(kick);

  const title = document.createElement('div');
  title.className = 'cover-title';
  title.textContent = book.title;

  const foot = document.createElement('div');
  foot.className = 'cover-foot';
  foot.textContent = est;

  const del = document.createElement('button');
  del.className = 'book-delete';
  del.setAttribute('aria-label', '删除');
  del.appendChild(icon('i-trash'));
  del.addEventListener('click', async (e) => {
    e.stopPropagation();
    const ok = await askConfirm('删除这本书?', `《${book.title}》会从书架移除,原文件不受影响。`, '删除');
    if (!ok) return;
    await deleteBook(book.id);
    state.books = state.books.filter(b => b.id !== book.id);
    renderLibrary();
    toast('已删除');
  });

  cover.append(top, title, foot, del);

  const meta = document.createElement('div');
  meta.className = 'book-meta';
  const name = document.createElement('div');
  name.className = 'book-name';
  name.textContent = book.title;
  const sub = document.createElement('div');
  sub.className = 'book-sub';
  const left = document.createElement('span');
  left.textContent = pct >= 99.5 ? '已读完' : pct > 0 ? `已听 ${pct}%` : '未开始';
  const right = document.createElement('span');
  right.className = 'fmt';
  right.textContent = (book.format || '').toUpperCase();
  sub.append(left, right);
  const bar = document.createElement('div');
  bar.className = 'progress-mini';
  const fill = document.createElement('span');
  fill.style.width = pct + '%';
  bar.appendChild(fill);
  meta.append(name, sub, bar);

  card.append(cover, meta);
  card.addEventListener('click', () => openBook(book.id));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openBook(book.id); }
  });
  return card;
}

/* ---------------- 导入 ---------------- */

async function handleFiles(fileList) {
  if (state.importBusy) return;
  const files = [...fileList];
  if (!files.length) return;
  state.importBusy = true;
  const imported = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    if (!file) continue;
    const prefix = files.length > 1 ? `(${i + 1}/${files.length}) ` : '';
    showImport(`${prefix}${file.name}`, '正在读取文件…', 0);
    try {
      const parsed = await parseFile(file, (label, frac) => {
        showImport(`${prefix}${file.name}`, label || '正在解析…', frac);
      });
      const id = newId();
      const now = Date.now();
      const meta = {
        id,
        title: parsed.title || file.name,
        format: parsed.format,
        chars: parsed.chars,
        pageCount: parsed.pageCount,
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
        progress: { chunk: 0, percent: 0, updatedAt: now },
        finished: false,
      };
      const content = { id, paragraphs: parsed.paragraphs, chapters: parsed.chapters };
      await saveBook(meta, content);
      imported.push(meta);
      showImport(`${prefix}${file.name}`, '正在存入书架…', 1);
    } catch (err) {
      showImportError(file.name, err?.message || '导入失败');
      state.importBusy = false;
      return;
    }
  }

  hideImport();
  state.importBusy = false;
  els.fileInput.value = '';
  await refreshLibrary();
  if (!imported.length) return;
  if (imported.length === 1) {
    toast('已加入书架');
    openBook(imported[0].id);
  } else {
    toast(`已导入 ${imported.length} 个文件`);
  }
}

function showImport(title, desc, frac) {
  els.importModal.classList.remove('error');
  els.importModal.hidden = false;
  $('#import-title').textContent = '正在导入';
  $('#import-desc').textContent = `${title}\n${desc || ''}`;
  $('#import-bar').style.width = Math.round(clamp(frac || 0, 0, 1) * 100) + '%';
  $('#import-close').hidden = true;
}

function showImportError(name, msg) {
  els.importModal.classList.add('error');
  els.importModal.hidden = false;
  $('#import-title').textContent = '没能导入';
  $('#import-desc').textContent = `${name}\n\n${msg}`;
  $('#import-bar').style.width = '0%';
  $('#import-close').hidden = false;
}
function hideImport() {
  els.importModal.hidden = true;
  els.importModal.classList.remove('error');
}

/* ---------------- 打开书 ---------------- */

async function openBook(id, { autoplay = false } = {}) {
  if (state.playing) pause();
  clearSleep();
  if (NATIVE_MODE) {
    try { NATIVE.stop(); } catch {}
    state.nativeBookId = null;
  }
  const meta = state.books.find(b => b.id === id);
  if (!meta) return;
  let content;
  try {
    content = await getContent(id);
  } catch {
    content = null;
  }
  if (!content || !content.paragraphs?.length) {
    toast('这本书的内容读不出来了,请重新导入');
    return;
  }

  state.book = meta;
  state.content = content;
  buildChunks(content.paragraphs);
  if (!state.chunks.length) { toast('这本书没有可朗读的文字'); return; }

  let start = meta.progress?.chunk || 0;
  if ((meta.progress?.percent || 0) >= 99.5) start = 0;
  if (NATIVE_MODE && (meta.progress?.percent || 0) < 99.5) {
    try {
      const np = NATIVE.getProgress(id);
      if (Number.isInteger(np) && np > start && np < state.chunks.length) start = np;
    } catch {}
  }
  state.idx = clamp(start, 0, state.chunks.length - 1);
  state.finished = false;
  els.readingEnd.hidden = true;

  renderReading();
  els.rTitle.textContent = meta.title;
  els.rChapter.textContent = currentChapterTitle();
  document.title = `${meta.title} · 听页`;
  setActive(state.idx, { scroll: false });
  updatePlayerUI();
  showReader();

  meta.lastOpenedAt = Date.now();
  updateBook(meta).catch(() => {});
  persistProgress();

  setupMediaSession();
  if (autoplay) {
    // 等布局完成
    requestAnimationFrame(() => play());
  } else {
    requestAnimationFrame(() => scrollToActive({ instant: true }));
  }
}

function showReader() {
  els.viewLibrary.hidden = true;
  els.viewReader.hidden = false;
  updateVoiceUI();
  els.voiceWarning.hidden = !(settings.engine === 'system' &&
    (!systemSpeechSupported() || state.voices.filter(isZh).length === 0));
  syncPlayerChips();
}

function showLibrary() {
  pause();
  clearSleep();
  persistNow();
  if (NATIVE_MODE) {
    try { NATIVE.stop(); } catch {}
    state.nativeBookId = null;
  }
  els.viewReader.hidden = true;
  els.viewLibrary.hidden = false;
  document.title = '听页 · 文件朗读器';
  renderLibrary();
  state.book = null;
  state.content = null;
  state.chunks = [];
  state.activeEl = null;
  state.activePi = -1;
  closeSheets();
}

/* ---------------- 切分文本 ---------------- */

function buildChunks(paragraphs) {
  const chunks = [];
  const starts = [];
  const paraFirst = new Map();
  let acc = 0;
  for (let pi = 0; pi < paragraphs.length; pi++) {
    const text = paragraphs[pi].text || '';
    if (!text.trim()) continue;
    const parts = splitChunks(text);
    if (!parts.length) continue;
    paraFirst.set(pi, chunks.length);
    for (const part of parts) {
      starts.push(acc);
      chunks.push({ pi, start: part.start, end: part.end, text: part.text });
      acc += part.text.length;
    }
  }
  state.chunks = chunks;
  state.chunkStarts = starts;
  state.totalChars = acc;
  state.paraFirstChunk = paraFirst;
}

function splitChunks(text) {
  const out = [];
  const n = text.length;
  const MAX = 150, HARD = 200, MIN = 30;
  let i = 0;
  while (i < n) {
    if (/\s/.test(text[i])) { i++; continue; }
    let end = Math.min(n, i + MAX);
    if (end < n) {
      const window = text.slice(i, Math.min(n, i + HARD));
      let cut = lastSentenceEnd(window, MIN, MAX);
      if (cut < 0) cut = lastClauseEnd(window, MIN, MAX);
      if (cut < 0) cut = MAX;
      end = i + cut;
    }
    let s = i, e = end;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e > s) out.push({ start: s, end: e, text: text.slice(s, e) });
    i = end;
  }
  return out;
}

function lastSentenceEnd(str, min, max) {
  let best = -1;
  const re = /[。!?！?…；;\n]/g;
  let m;
  while ((m = re.exec(str))) {
    let e = m.index + 1;
    while (e < str.length && /[”’」』】）)\]】]/.test(str[e])) e++;
    if (e >= min && e <= max) best = e;
    if (e > max) break;
  }
  return best;
}
function lastClauseEnd(str, min, max) {
  let best = -1;
  const re = /[,,、:：]/g;
  let m;
  while ((m = re.exec(str))) {
    const e = m.index + 1;
    if (e >= min && e <= max) best = e;
    if (e > max) break;
  }
  return best;
}

/* ---------------- 阅读区 ---------------- */

function renderReading() {
  const frag = document.createDocumentFragment();
  state.content.paragraphs.forEach((p, i) => {
    const div = document.createElement('div');
    div.className = 'para' + (p.heading ? ' heading' : '');
    div.dataset.pi = String(i);
    div.tabIndex = 0;
    div.textContent = p.text;
    frag.appendChild(div);
  });
  els.text.replaceChildren(frag);
  els.text.style.fontSize = settings.fontSize + 'px';
  els.text.style.lineHeight = settings.lineHeight;
  state.activeEl = null;
  state.activePi = -1;
}

function setActive(idx, { scroll = true, instant = false } = {}) {
  const chunk = state.chunks[idx];
  if (!chunk) return;
  const pi = chunk.pi;
  const ptext = state.content.paragraphs[pi].text;

  if (state.activeEl && state.activePi !== pi) {
    state.activeEl.textContent = state.content.paragraphs[state.activePi].text;
    state.activeEl.classList.remove('active');
    state.activeEl = null;
  }

  let el = els.text.querySelector(`.para[data-pi="${pi}"]`);
  if (!el) return;

  if (state.activePi !== pi) {
    el.classList.add('active');
    el.replaceChildren();
    if (chunk.start > 0) el.appendChild(document.createTextNode(ptext.slice(0, chunk.start)));
    const mark = document.createElement('mark');
    mark.textContent = chunk.text;
    el.appendChild(mark);
    if (chunk.end < ptext.length) el.appendChild(document.createTextNode(ptext.slice(chunk.end)));
    state.activeEl = el;
    state.activePi = pi;
  } else {
    el.replaceChildren();
    if (chunk.start > 0) el.appendChild(document.createTextNode(ptext.slice(0, chunk.start)));
    const mark = document.createElement('mark');
    mark.textContent = chunk.text;
    el.appendChild(mark);
    if (chunk.end < ptext.length) el.appendChild(document.createTextNode(ptext.slice(chunk.end)));
    state.activeEl = el;
  }

  els.readingEnd.hidden = idx < state.chunks.length - 1;
  if (scroll && settings.autoScroll && Date.now() > state.autoScrollPauseUntil) {
    const inView = isParaVisible(el);
    if (!inView || state.activePi !== pi) scrollToActive({ instant });
  }
}

function isParaVisible(el) {
  const r = el.getBoundingClientRect();
  const rr = els.reading.getBoundingClientRect();
  return r.top >= rr.top + 40 && r.bottom <= rr.bottom - 20;
}

function scrollToActive({ instant = false } = {}) {
  const el = state.activeEl;
  if (!el) return;
  const r = el.getBoundingClientRect();
  const rr = els.reading.getBoundingClientRect();
  const delta = (r.top + r.height / 2) - (rr.top + rr.height * 0.42);
  if (Math.abs(delta) < 8) return;
  els.reading.scrollBy({ top: delta, behavior: instant ? 'auto' : 'smooth' });
}

/* ---------------- 播放 ---------------- */

function currentChapterIndex() {
  if (!state.content?.chapters?.length) return -1;
  const pi = state.chunks[state.idx]?.pi ?? 0;
  let idx = -1;
  for (let i = 0; i < state.content.chapters.length; i++) {
    if (state.content.chapters[i].pi <= pi) idx = i; else break;
  }
  return idx;
}

function currentChapterTitle() {
  const i = currentChapterIndex();
  return i >= 0 ? state.content.chapters[i].title : '';
}

function percentAt(idx) {
  if (!state.totalChars) return 0;
  return clamp((state.chunkStarts[idx] || 0) / state.totalChars * 100, 0, 100);
}

function nativeVoiceParams() {
  return {
    voice: settings.onlineVoice || 'zh-CN-XiaoxiaoNeural',
    rate: Math.round((settings.rate - 1) * 100),
    pitch: Math.round((settings.pitch - 1) * 30),
  };
}

function nativeApplyParams() {
  if (!NATIVE_MODE) return;
  try {
    const p = nativeVoiceParams();
    NATIVE.setParams(p.voice, p.rate, p.pitch);
  } catch {}
}

function nativeLoadAt(idx) {
  if (!NATIVE_MODE || !state.book) return;
  const p = nativeVoiceParams();
  const chapters = (state.content?.chapters || [])
    .map(ch => ({ chunk: state.paraFirstChunk.get(ch.pi), title: ch.title }))
    .filter(ch => Number.isInteger(ch.chunk));
  try {
    NATIVE.load(JSON.stringify({
      bookId: state.book.id,
      title: state.book.title,
      chunks: state.chunks.map(c => c.text),
      chapters,
      voice: p.voice,
      rate: p.rate,
      pitch: p.pitch,
    }), idx);
    state.nativeBookId = state.book.id;
    nativeApplyParams();
  } catch {
    toast('启动原生朗读失败,请重试', 3000);
  }
}

function nativeSyncNow() {
  if (!NATIVE_MODE || !state.book || !state.chunks.length) return;
  try {
    const s = JSON.parse(NATIVE.getState() || '{}');
    if (s.bookId !== state.book.id) return;
    if (Number.isInteger(s.index)) {
      const idx = clamp(s.index, 0, state.chunks.length - 1);
      if (idx !== state.idx) {
        state.idx = idx;
        els.readingEnd.hidden = true;
        setActive(idx, { scroll: false });
        updatePlayerUI();
      }
    }
    state.playing = !!s.playing;
    updatePlayButton();
  } catch {}
}

async function play() {
  if (!state.book || !state.chunks.length) return;
  if (state.playing) return;

  if (NATIVE_MODE && settings.engine === 'online') {
    if (!navigator.onLine) { toast('现在没有网络,在线语音用不了'); return; }
    if (state.idx >= state.chunks.length) state.idx = 0;
    if (state.nativeBookId !== state.book.id) {
      nativeLoadAt(state.idx);
      toast('正在准备声音…', 1600);
    } else {
      nativeApplyParams();
    }
    state.playing = true;
    state.playToken++;
    updatePlayButton();
    try { NATIVE.play(); } catch {}
    persistProgress();
    return;
  }

  if (settings.engine === 'system' && !systemSpeechSupported()) {
    settings.engine = 'online';
    saveSettings();
    updateVoiceUI();
    syncSettingsUI();
    toast('这个浏览器没有系统语音,已切换到在线语音');
  }
  if (settings.engine === 'system' && !state.voices.length) {
    state.voices = await loadVoices({ timeout: 2500 });
    state.voice = pickDefaultVoice(settings.voiceName);
    updateVoiceUI();
  }
  if (settings.engine === 'online' && !navigator.onLine) {
    toast('现在没有网络,在线语音用不了');
    return;
  }
  if (state.idx >= state.chunks.length) state.idx = 0;

  state.playing = true;
  state.playToken++;
  const token = state.playToken;
  updatePlayButton();
  requestWakeLock();
  startSleepClock();
  speakLoop(token);
}

function pause() {
  if (NATIVE_MODE && settings.engine === 'online') {
    try { NATIVE.pause(); } catch {}
    state.playing = false;
    state.playToken++;
    updatePlayButton();
    stopSleepClock();
    persistNow();
    return;
  }
  if (!state.playing) {
    if (state.systemEngine) state.systemEngine.cancel();
    return;
  }
  state.playing = false;
  state.playToken++;
  activeEngine().cancel();
  if (state.systemEngine) state.systemEngine.cancel();
  updatePlayButton();
  releaseWakeLock();
  stopSleepClock();
  persistNow();
}

function togglePlay() {
  if (state.playing) pause(); else play();
}

async function speakLoop(token) {
  while (state.playing && token === state.playToken && state.idx < state.chunks.length) {
    const chunk = state.chunks[state.idx];
    setActive(state.idx, { scroll: true });
    updatePlayerUI();
    updateMediaSessionState();
    persistProgress();
    try {
      if (settings.engine === 'online') {
        await getOnlineEngine().speak(chunk.text, {
          rate: settings.rate,
          pitch: settings.pitch,
          prefetch: state.chunks[state.idx + 1]?.text || null,
        });
      } else {
        await getSystemEngine().speak(chunk.text, {
          voice: state.voice || pickDefaultVoice(settings.voiceName),
          rate: settings.rate,
          pitch: settings.pitch,
        });
      }
    } catch (err) {
      if (token !== state.playToken) return;
      state.playing = false;
      updatePlayButton();
      releaseWakeLock();
      stopSleepClock();
      if (settings.engine === 'online') {
        toast('在线语音连接失败,请检查网络,或在设置里切换回系统语音', 4200);
      } else {
        toast(err?.message || '朗读出错了');
        els.voiceWarning.hidden = false;
        els.voiceWarningText.textContent = '系统语音没有出声。可以试试在线语音。';
      }
      return;
    }
    if (!state.playing || token !== state.playToken) return;

    // 睡眠:读完本章
    const next = state.chunks[state.idx + 1];
    if (state.sleep.mode === 'chapter' && next) {
      const until = state.sleep.untilChapterPi;
      if (until != null && next.pi >= until) {
        pause();
        clearSleep();
        toast('本章读完了,已停下');
        return;
      }
    }

    if (state.idx >= state.chunks.length - 1) {
      finishBook();
      return;
    }
    const breath = naturalPauseAfter(state.idx);
    if (breath) {
      await wait(breath);
      if (!state.playing || token !== state.playToken) return;
    }
    state.idx++;
    persistProgress();
    // 章节变化时更新标题
    const title = currentChapterTitle();
    if (title !== els.rChapter.textContent) {
      els.rChapter.textContent = title;
      setupMediaSession();
    }
    // 给每章之间一点呼吸
    if (state.chunks[state.idx].pi !== chunk.pi) {
      const prevP = state.content.paragraphs[chunk.pi];
      const nextP = state.content.paragraphs[state.chunks[state.idx].pi];
      if (prevP?.heading || nextP?.heading) await wait(260);
    }
  }
}

function naturalPauseAfter(i) {
  const cur = state.chunks[i], next = state.chunks[i + 1];
  if (!next) return 0;
  if (cur.pi !== next.pi) {
    const cp = state.content?.paragraphs?.[cur.pi];
    const np = state.content?.paragraphs?.[next.pi];
    if (cp?.heading || np?.heading) return 1250;
    return 700;
  }
  return 320;
}

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

function finishBook() {
  clearSleep();
  if (NATIVE_MODE) {
    try { NATIVE.stop(); } catch {}
    state.nativeBookId = null;
  }
  state.playing = false;
  state.playToken++;
  activeEngine().cancel();
  state.idx = state.chunks.length - 1;
  setActive(state.idx);
  updatePlayerUI();
  updatePlayButton();
  releaseWakeLock();
  stopSleepClock();
  els.readingEnd.hidden = false;
  const meta = state.book;
  if (meta) {
    meta.finished = true;
    meta.progress = { chunk: state.idx, percent: 100, updatedAt: Date.now() };
    meta.updatedAt = Date.now();
    updateBook(meta).catch(() => {});
  }
  updateMediaSessionState();
  toast('全书读完了');
}

function jumpTo(idx, { autoplay = null } = {}) {
  if (!state.chunks.length) return;
  idx = clamp(idx, 0, state.chunks.length - 1);

  if (NATIVE_MODE && settings.engine === 'online') {
    const wasPlaying = state.playing;
    const shouldPlay = autoplay === true || (autoplay === null && wasPlaying);
    state.idx = idx;
    els.readingEnd.hidden = true;
    setActive(idx);
    updatePlayerUI();
    els.rChapter.textContent = currentChapterTitle();
    persistProgress();
    if (state.nativeBookId === state.book.id) {
      try { NATIVE.seek(idx, shouldPlay); } catch {}
    } else if (shouldPlay) {
      nativeLoadAt(idx);
      try { NATIVE.play(); } catch {}
    }
    state.playing = shouldPlay;
    updatePlayButton();
    return;
  }
  const wasPlaying = state.playing;
  if (wasPlaying) {
    state.playToken++;
    activeEngine().cancel();
    if (state.systemEngine) state.systemEngine.cancel();
  }
  state.idx = idx;
  els.readingEnd.hidden = true;
  setActive(idx);
  updatePlayerUI();
  const title = currentChapterTitle();
  els.rChapter.textContent = title;
  setupMediaSession();
  persistProgress();

  if (autoplay === true || (autoplay === null && wasPlaying)) {
    state.playing = false;
    play();
  }
}

function nextChunk() { jumpTo(state.idx + 1); }
function prevChunk() { jumpTo(state.idx - 1); }

function handleTapPara(pi) {
  const first = state.paraFirstChunk.get(pi);
  if (first == null) return;
  if (state.playing && state.chunks[state.idx]?.pi === pi) {
    pause();
    return;
  }
  jumpTo(first, { autoplay: true });
}

/* ---------------- 播放器 UI ---------------- */

function updatePlayerUI() {
  const chunk = state.chunks[state.idx];
  if (!chunk) return;
  els.nowLine.textContent = chunk.text;
  els.progress.max = String(Math.max(0, state.chunks.length - 1));
  els.progress.value = String(state.idx);
  const pct = percentAt(state.idx);
  els.progress.style.setProperty('--pct', pct.toFixed(2) + '%');
  els.pPercent.textContent = Math.floor(pct) + '%';
  const remainChars = state.totalChars - (state.chunkStarts[state.idx] || 0);
  els.pRemain.textContent = `还剩${fmtDuration(remainChars / (4.2 * settings.rate))}`;
  els.rChapter.textContent = currentChapterTitle();
  updatePlayButton();
}

function updatePlayButton() {
  const use = els.playIcon.querySelector('use');
  use.setAttribute('href', state.playing ? '#i-pause' : '#i-play');
  $('#btn-play').setAttribute('aria-label', state.playing ? '暂停' : '播放');
}

function syncPlayerChips() {
  els.rateChip.textContent = settings.rate.toFixed(1) + '×';
  updateSleepChip();
  els.voiceChipLabel.textContent = settings.engine === 'online' ? '在线' : '声音';
}

/* ---------------- 进度保存 ---------------- */

function persistProgress() {
  if (!state.book) return;
  clearTimeout(state.persistTimer);
  state.persistTimer = setTimeout(persistNow, 700);
}

function persistNow() {
  clearTimeout(state.persistTimer);
  if (!state.book || !state.chunks.length) return;
  const meta = state.book;
  const pct = percentAt(state.idx);
  meta.progress = { chunk: state.idx, percent: Math.round(pct), updatedAt: Date.now() };
  meta.updatedAt = Date.now();
  meta.finished = pct >= 99.5;
  updateBook(meta).catch(() => {});
}

/* ---------------- 睡眠定时 ---------------- */

function openSleepMenu(anchor) {
  showPopover(els.popSleep, anchor);
  $$('#pop-sleep [data-sleep]').forEach(b => {
    const v = b.dataset.sleep;
    const active = (v === 'chapter' && state.sleep.mode === 'chapter') ||
      (v !== 'chapter' && v !== '0' && state.sleep.mode === 'minutes' && state.sleep.minutes === +v) ||
      (v === '0' && state.sleep.mode === 'off');
    b.classList.toggle('active', active);
  });
}

function setSleepChoice(value) {
  stopSleepClock();
  if (NATIVE_MODE && settings.engine === 'online') {
    if (value === '0') {
      try { NATIVE.clearSleep(); } catch {}
      state.sleep = { mode: 'off', remainSec: 0, untilChapterPi: null, minutes: 0 };
      toast('睡眠定时已关闭');
    } else if (value === 'chapter') {
      const pi = state.chunks[state.idx]?.pi ?? 0;
      const next = state.content?.chapters?.find(c => c.pi > pi);
      const nextChunk = next ? state.paraFirstChunk.get(next.pi) : null;
      try { NATIVE.setStopAt(Number.isInteger(nextChunk) ? nextChunk : -1); } catch {}
      state.sleep = { mode: 'chapter', remainSec: 0, untilChapterPi: next ? next.pi : null, minutes: 0 };
      toast(next ? '读完本章后暂停' : '读完这本书后暂停');
    } else {
      const m = +value;
      try { NATIVE.setSleepMinutes(m); } catch {}
      state.sleep = { mode: 'minutes', remainSec: m * 60, untilChapterPi: null, minutes: m };
      toast(`${m} 分钟后暂停`);
    }
    hidePopovers();
    updateSleepChip();
    return;
  }
  if (value === '0') {
    state.sleep = { mode: 'off', remainSec: 0, untilChapterPi: null, minutes: 0 };
    toast('睡眠定时已关闭');
  } else if (value === 'chapter') {
    const pi = state.chunks[state.idx]?.pi ?? 0;
    const next = state.content?.chapters?.find(c => c.pi > pi);
    state.sleep = { mode: 'chapter', remainSec: 0, untilChapterPi: next ? next.pi : null, minutes: 0 };
    toast(next ? '读完本章后暂停' : '读完这本书后暂停');
  } else {
    const m = +value;
    state.sleep = { mode: 'minutes', remainSec: m * 60, untilChapterPi: null, minutes: m };
    toast(`${m} 分钟后暂停`);
  }
  hidePopovers();
  updateSleepChip();
  if (state.playing) startSleepClock();
}

function startSleepClock() {
  stopSleepClock();
  if (NATIVE_MODE && settings.engine === 'online') return;
  if (state.sleep.mode !== 'minutes' || !state.playing) return;
  state.sleepTimer = setInterval(() => {
    if (!state.playing) return;
    state.sleep.remainSec--;
    if (state.sleep.remainSec <= 0) {
      pause();
      clearSleep();
      toast('睡眠时间到了,已暂停');
      return;
    }
    updateSleepChip();
  }, 1000);
}
function stopSleepClock() { if (state.sleepTimer) { clearInterval(state.sleepTimer); state.sleepTimer = null; } }

function clearSleep() {
  stopSleepClock();
  if (NATIVE_MODE) { try { NATIVE.clearSleep(); } catch {} }
  state.sleep = { mode: 'off', remainSec: 0, untilChapterPi: null, minutes: 0 };
  updateSleepChip();
}

function updateSleepChip() {
  if (state.sleep.mode === 'minutes') {
    const m = Math.max(1, Math.ceil(state.sleep.remainSec / 60));
    els.sleepChip.textContent = `${m} 分`;
    els.sleepChip.classList.add('active');
  } else if (state.sleep.mode === 'chapter') {
    els.sleepChip.textContent = '本章';
    els.sleepChip.classList.add('active');
  } else {
    els.sleepChip.textContent = '睡眠';
    els.sleepChip.classList.remove('active');
  }
}

/* ---------------- 屏幕常亮 ---------------- */

async function requestWakeLock() {
  if (NATIVE_MODE) return;
  if (!settings.keepAwake || !('wakeLock' in navigator) || state.wakeLock) return;
  try {
    state.wakeLock = await navigator.wakeLock.request('screen');
    state.wakeLock.addEventListener('release', () => { state.wakeLock = null; });
  } catch {}
}

function releaseWakeLock() {
  if (state.wakeLock) {
    try { state.wakeLock.release(); } catch {}
    state.wakeLock = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (state.playing) requestWakeLock();
  } else {
    persistNow();
  }
});

/* ---------------- 媒体会话 ---------------- */

function setupMediaSession() {
  if (NATIVE_MODE) return;
  if (!('mediaSession' in navigator) || !state.book) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: state.book.title,
      artist: currentChapterTitle() || '听页',
      album: '听页 · 文件朗读器',
      artwork: [{ src: new URL('icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }],
    });
    const set = (action, fn) => { try { navigator.mediaSession.setActionHandler(action, fn); } catch {} };
    set('play', () => play());
    set('pause', () => pause());
    set('nexttrack', () => nextChunk());
    set('previoustrack', () => prevChunk());
    set('seekforward', () => nextChunk());
    set('seekbackward', () => prevChunk());
    updateMediaSessionState();
  } catch {}
}

function updateMediaSessionState() {
  if (NATIVE_MODE) return;
  if (!('mediaSession' in navigator)) return;
  try { navigator.mediaSession.playbackState = state.playing ? 'playing' : 'paused'; } catch {}
}

/* ---------------- 目录 ---------------- */

function openToc() {
  if (!state.content) return;
  const chapters = state.content.chapters || [];
  els.tocList.replaceChildren();
  if (!chapters.length) {
    const p = document.createElement('div');
    p.className = 'toc-empty';
    p.textContent = '这本书没有识别到章节。直接在正文里点任意一段,就能从那里开始读。';
    els.tocList.appendChild(p);
  } else {
    const active = currentChapterIndex();
    chapters.forEach((ch, i) => {
      const first = state.paraFirstChunk.get(ch.pi);
      if (first == null) return;
      const btn = document.createElement('button');
      btn.className = 'toc-item' + (i === active ? ' active' : '');
      const num = document.createElement('span');
      num.className = 'toc-index';
      num.textContent = String(i + 1).padStart(2, '0');
      const t = document.createElement('span');
      t.className = 'toc-title';
      t.textContent = ch.title;
      const pct = document.createElement('span');
      pct.className = 'toc-pct';
      pct.textContent = Math.floor(percentAt(first)) + '%';
      btn.append(num, t, pct);
      btn.addEventListener('click', () => {
        closeSheets();
        jumpTo(first, { autoplay: true });
      });
      els.tocList.appendChild(btn);
    });
  }
  openSheet(els.sheetToc);
}

/* ---------------- 面板 / 弹层 ---------------- */

function openSheet(el) {
  closeSheets(false);
  hidePopovers();
  els.backdrop.hidden = false;
  el.hidden = false;
  if (el === els.sheetSettings) syncSettingsUI();
}

function closeSheets(hideBackdrop = true) {
  els.sheetToc.hidden = true;
  els.sheetSettings.hidden = true;
  if (hideBackdrop) els.backdrop.hidden = true;
}

function showPopover(pop, anchor) {
  hidePopovers(pop);
  closeSheets(false);
  els.backdrop.hidden = true;
  pop.hidden = false;
  requestAnimationFrame(() => {
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    let left = clamp(r.right - w, 12, window.innerWidth - w - 12);
    let top = r.top - h - 10;
    if (top < 12) top = r.bottom + 10;
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  });
}
function hidePopovers(except = null) {
  if (els.popRate !== except) els.popRate.hidden = true;
  if (els.popSleep !== except) els.popSleep.hidden = true;
  els.rateChip.classList.remove('active');
  if (els.popSleep === except || state.sleep.mode === 'off') els.sleepChip.classList.remove('active');
  else els.sleepChip.classList.add('active');
}

function askConfirm(title, desc, okText = '删除') {
  return new Promise(resolve => {
    $('#confirm-title').textContent = title;
    $('#confirm-desc').textContent = desc;
    $('#confirm-ok').textContent = okText;
    els.confirmModal.hidden = false;
    state.confirmResolver = resolve;
  });
}
function closeConfirm(result) {
  els.confirmModal.hidden = true;
  const r = state.confirmResolver;
  state.confirmResolver = null;
  if (r) r(result);
}

/* ---------------- 设置面板 ---------------- */

function syncSettingsUI() {
  const eng = $('#engine-select');
  if (eng) eng.value = settings.engine;
  updateVoiceUI();
  const ov = $('#online-voice-select');
  if (ov) ov.value = settings.onlineVoice || 'zh-CN-XiaoxiaoNeural';
  const vs = $('#voice-select');
  if (vs && state.voice) vs.value = state.voice.name;
  $('#rate-range').value = String(settings.rate);
  $('#rate-value').textContent = settings.rate.toFixed(1) + '×';
  $('#pitch-range').value = String(settings.pitch);
  $('#pitch-value').textContent = settings.pitch.toFixed(2);
  $('#font-range').value = String(settings.fontSize);
  $('#font-value').textContent = String(settings.fontSize);
  $('#line-range').value = String(settings.lineHeight);
  $('#line-value').textContent = settings.lineHeight.toFixed(1);
  $('#auto-scroll').checked = !!settings.autoScroll;
  $('#keep-awake').checked = !!settings.keepAwake;
  applyTheme();
}

async function previewVoice() {
  if (NATIVE_MODE && settings.engine === 'online') {
    if (state.playing) pause();
    const p = nativeVoiceParams();
    try { NATIVE.preview(SAMPLE_TEXT, p.voice, p.rate, p.pitch); } catch {}
    toast('正在准备试听…', 1600);
    return;
  }
  state.preview?.cancel();
  const wasPlaying = state.playing;
  if (wasPlaying) pause();
  try {
    if (settings.engine === 'online') {
      if (!navigator.onLine) { toast('现在没有网络'); return; }
      state.preview = new OnlineTTS();
      await state.preview.speak(SAMPLE_TEXT, { rate: settings.rate });
    } else {
      state.preview = new SystemTTS();
      await state.preview.speak(SAMPLE_TEXT, {
        voice: state.voice || pickDefaultVoice(settings.voiceName),
        rate: settings.rate,
        pitch: settings.pitch,
      });
    }
  } catch (e) {
    toast(e?.message || '试听失败');
  }
}

/* ---------------- 事件绑定 ---------------- */

function bindEvents() {
  // 导入
  $('#btn-import').addEventListener('click', () => els.fileInput.click());
  $('#btn-import-empty').addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', (e) => handleFiles(e.target.files));
  $('#import-close').addEventListener('click', hideImport);

  const libScroll = $('#lib-scroll');
  ['dragenter', 'dragover'].forEach(ev => libScroll.addEventListener(ev, (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }));
  libScroll.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
  });

  // 设置按钮
  $('#btn-settings').addEventListener('click', () => openSheet(els.sheetSettings));
  $('#btn-reader-settings').addEventListener('click', () => openSheet(els.sheetSettings));
  $('#btn-toc').addEventListener('click', openToc);
  $('#btn-back').addEventListener('click', showLibrary);
  $('#btn-use-online').addEventListener('click', () => {
    setEngine('online');
    if (!state.playing) play();
  });

  els.backdrop.addEventListener('click', () => closeSheets());
  $$('[data-close-sheet]').forEach(b => b.addEventListener('click', () => closeSheets()));

  // 播放器
  $('#btn-play').addEventListener('click', togglePlay);
  $('#btn-prev').addEventListener('click', prevChunk);
  $('#btn-next').addEventListener('click', nextChunk);
  els.progress.addEventListener('change', (e) => jumpTo(+e.target.value));
  els.text.addEventListener('click', (e) => {
    const el = e.target.closest('.para');
    if (el) handleTapPara(+el.dataset.pi);
  });
  els.text.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('para')) {
      e.preventDefault();
      handleTapPara(+e.target.dataset.pi);
    }
  });

  // 阅读时用户手动滚动 → 暂停自动滚动 7 秒
  ['wheel', 'touchmove'].forEach(ev => els.reading.addEventListener(ev, () => {
    state.autoScrollPauseUntil = Date.now() + 7000;
  }, { passive: true }));

  // 语速
  els.rateChip.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!els.popRate.hidden) { hidePopovers(); return; }
    openRateMenu();
  });
  $('#rate-options').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    setRate(+b.dataset.rate);
    hidePopovers();
  });

  // 睡眠
  els.sleepChip.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!els.popSleep.hidden) { hidePopovers(); return; }
    openSleepMenu(els.sleepChip);
  });
  $('#pop-sleep').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-sleep]');
    if (b) setSleepChoice(b.dataset.sleep);
  });

  // 声音 → 设置
  els.voiceChip.addEventListener('click', () => {
    openSheet(els.sheetSettings);
    setTimeout(() => $('#voice-select')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.popover') && !e.target.closest('.chip')) hidePopovers();
  });
  window.addEventListener('resize', hidePopovers);

  // 设置项
  $('#engine-select').addEventListener('change', (e) => setEngine(e.target.value));
  $('#voice-select').addEventListener('change', (e) => {
    const v = state.voices.find(x => x.name === e.target.value);
    if (v) {
      state.voice = v;
      settings.voiceName = v.name;
      saveSettings();
    }
  });
  $('#online-voice-select').addEventListener('change', (e) => {
    settings.onlineVoice = e.target.value;
    saveSettings();
    getOnlineEngine().setVoice(settings.onlineVoice);
    nativeApplyParams();
  });
  $('#rate-range').addEventListener('input', (e) => setRate(+e.target.value));
  $('#pitch-range').addEventListener('input', (e) => {
    settings.pitch = +e.target.value;
    $('#pitch-value').textContent = settings.pitch.toFixed(2);
    saveSettings();
    nativeApplyParams();
  });
  $('#font-range').addEventListener('input', (e) => {
    settings.fontSize = +e.target.value;
    $('#font-value').textContent = String(settings.fontSize);
    applyReadingStyle();
    saveSettings();
  });
  $('#line-range').addEventListener('input', (e) => {
    settings.lineHeight = +e.target.value;
    $('#line-value').textContent = settings.lineHeight.toFixed(1);
    applyReadingStyle();
    saveSettings();
  });
  $$('#theme-seg button').forEach(b => b.addEventListener('click', () => {
    settings.theme = b.dataset.themeChoice;
    saveSettings();
    applyTheme();
    if (!els.viewReader.hidden) requestAnimationFrame(() => setActive(state.idx, { scroll: false }));
  }));
  $('#auto-scroll').addEventListener('change', (e) => {
    settings.autoScroll = e.target.checked;
    saveSettings();
  });
  $('#keep-awake').addEventListener('change', (e) => {
    settings.keepAwake = e.target.checked;
    saveSettings();
    if (!settings.keepAwake) releaseWakeLock();
    else if (state.playing) requestWakeLock();
  });
  $('#btn-preview').addEventListener('click', previewVoice);
  $('#btn-refresh-voices').addEventListener('click', async () => {
    toast('正在重新检测…');
    await initVoices({ quiet: false });
    syncSettingsUI();
    toast(state.voices.length ? `检测到 ${state.voices.length} 个声音` : '没有检测到系统语音');
  });

  // 确认框
  $('#confirm-cancel').addEventListener('click', () => closeConfirm(false));
  $('#confirm-ok').addEventListener('click', () => closeConfirm(true));
  els.confirmModal.addEventListener('click', (e) => { if (e.target === els.confirmModal) closeConfirm(false); });

  // 键盘
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) return;
    if (e.key === 'Escape') {
      if (!els.popRate.hidden || !els.popSleep.hidden) return hidePopovers();
      if (!els.sheetSettings.hidden || !els.sheetToc.hidden) return closeSheets();
      if (!els.confirmModal.hidden) return closeConfirm(false);
      if (!els.viewReader.hidden) return showLibrary();
      return;
    }
    if (els.viewReader.hidden) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); nextChunk(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); prevChunk(); }
  });
}

function openRateMenu() {
  const opts = [0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.35, 1.5];
  const wrap = $('#rate-options');
  wrap.replaceChildren();
  for (const r of opts) {
    const b = document.createElement('button');
    b.dataset.rate = String(r);
    b.textContent = r.toFixed(1) + '×';
    if (Math.abs(settings.rate - r) < 0.03) b.classList.add('active');
    wrap.appendChild(b);
  }
  els.rateChip.classList.add('active');
  showPopover(els.popRate, els.rateChip);
}

function setRate(r) {
  settings.rate = clamp(r, 0.5, 2);
  saveSettings();
  syncPlayerChips();
  if (settings.engine === 'online') getOnlineEngine().rate = settings.rate;
  nativeApplyParams();
  updatePlayerUI();
}

/* ---------------- 初始化 ---------------- */

function installNativeHooks() {
  if (!NATIVE_MODE) return;
  window.__nativeSync = nativeSyncNow;
  window.__nativeOn = (type, data) => {
    const d = data || {};
    if (type === 'chunk') {
      if (!state.book || !state.chunks.length) return;
      const i = Number(d.index);
      if (!Number.isInteger(i) || i < 0 || i >= state.chunks.length) return;
      state.idx = i;
      els.readingEnd.hidden = true;
      setActive(i, { scroll: true });
      updatePlayerUI();
      persistProgress();
    } else if (type === 'state') {
      state.playing = !!d.playing;
      updatePlayButton();
    } else if (type === 'ended') {
      finishBook();
    } else if (type === 'error') {
      state.playing = false;
      updatePlayButton();
      toast(d.message || '在线语音连接失败', 4200);
    } else if (type === 'sleepEnd') {
      state.playing = false;
      updatePlayButton();
      clearSleep();
      toast('睡眠时间到了,已暂停');
    } else if (type === 'stopAt') {
      state.playing = false;
      updatePlayButton();
      clearSleep();
      toast('本章读完了,已停下');
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) nativeSyncNow();
  });
  const keepAwake = $('#keep-awake');
  if (keepAwake && keepAwake.closest('.row')) keepAwake.closest('.row').hidden = true;
  const lockHint = $('#lock-hint');
  if (lockHint) lockHint.textContent = '朗读由手机后台服务播放,锁屏后可以继续;不需要保持屏幕常亮。';
}

window.__androidBack = () => {
  if (!els.importModal.hidden) return true;
  if (!els.popRate.hidden || !els.popSleep.hidden) { hidePopovers(); return true; }
  if (!els.sheetSettings.hidden || !els.sheetToc.hidden) { closeSheets(); return true; }
  if (!els.confirmModal.hidden) { closeConfirm(false); return true; }
  if (!els.viewReader.hidden) { showLibrary(); return true; }
  return false;
};

async function init() {
  applyTheme();
  applyReadingStyle();
  installNativeHooks();
  bindEvents();
  syncPlayerChips();
  await initVoices();
  updateVoiceUI();
  try {
    await refreshLibrary();
  } catch (e) {
    toast('书架加载失败,请刷新页面');
  }
  // 预置一份欢迎书? 不,保持干净。
  if (!NATIVE_MODE && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();

/* 本机调试辅助(仅 localhost) */
if (['127.0.0.1', 'localhost', 'lvh.me'].includes(location.hostname)) {
  window.__tingshu = { state, get settings() { return settings; }, els };
}
