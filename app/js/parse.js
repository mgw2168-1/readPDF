/* 文件解析:PDF / DOCX / TXT / Markdown → 段落数组
 * 全部在本机完成,文件不上传。
 */
import * as pdfjs from '../vendor/pdf.min.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;

const CJK = /[぀-ヿ㐀-䶿一-鿿豈-﫿]/;
const CJK_END = /[　-〿぀-ヿ㐀-䶿一-鿿豈-﫿]$/;
const CJK_START = /^[　-〿぀-ヿ㐀-䶿一-鿿豈-﫿]/;
const TERMINAL = /[。!?！?…；;：:”’」』】〉》\)\]]$/;

const HEADING_RE = [
  /^第[一二三四五六七八九十百千零〇两0-9]{1,6}[章节回卷篇部集]/,
  /^(序章|序言|序|前言|引言|导言|后记|附录|尾声|楔子|目录|结语|致谢)(\s|$)/,
  /^(chapter|part|section|preface|prologue|epilogue|appendix)\b/i,
  /^(Chapter|Part)\s+[IVXLC0-9]/,
  /^[一二三四五六七八九十]{1,3}[、．.]\s*\S/,
  /^\d{1,2}(\.\d{1,2}){0,2}\s+[^\d\s]/,
  /^[#]{1,6}\s+\S/,
];

export function cleanText(s) {
  if (!s) return '';
  const t = String(s).normalize('NFKC');
  return t
    .replace(/\r\n?/g, '\n')
    .replace(/[​-‍﻿­]/g, '')
    .replace(/ /g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function looksLikeHeading(text, opts = {}) {
  const t = text.trim();
  if (!t || t.length > 46) return false;
  if (/[。!?！?;；]$/.test(t)) return false;
  if (opts.markdown && /^#{1,6}\s+/.test(t)) return true;
  return HEADING_RE.some(re => re.test(t));
}

/* ---------------- PDF ---------------- */

export async function parsePdf(file, onProgress) {
  const buf = await file.arrayBuffer();
  let pdf;
  try {
    pdf = await pdfjs.getDocument({
      data: buf,
      isEvalSupported: false,
      useSystemFonts: true,
    }).promise;
  } catch (err) {
    if (err?.name === 'PasswordException') {
      throw new Error('这个 PDF 设置了密码,暂时无法读取。请先在电脑上去掉密码再导入。');
    }
    throw new Error('PDF 读取失败:' + (err?.message || '文件可能已损坏'));
  }

  const pageCount = pdf.numPages;
  const pages = [];
  const meta = await pdf.getMetadata().catch(() => ({}));
  let totalChars = 0;

  for (let i = 1; i <= pageCount; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent({ normalizeWhitespace: false });
    const lines = buildLines(content.items);
    pages.push(lines);
    totalChars += lines.reduce((n, l) => n + l.text.length, 0);
    onProgress?.(i, pageCount);
    if (i % 8 === 0) await new Promise(r => setTimeout(r));
  }
  await pdf.destroy?.();

  if (totalChars < pageCount * 8) {
    throw new Error('这份 PDF 里几乎没有文字,可能是扫描版(图片)。扫描版需要 OCR 才能朗读,目前还不支持。');
  }

  const repeated = findRepeatedMargins(pages, pageCount);
  const paragraphs = [];

  for (let p = 0; p < pages.length; p++) {
    const lines = pages[p].filter(l => {
      if (isPageNumber(l.text)) return false;
      const norm = normalizeMargin(l.text);
      return !(repeated.has(norm) && l.text.trim().length < 80);
    });
    for (const raw of assembleParagraphs(lines)) {
      const text = cleanText(raw.text);
      if (text) paragraphs.push({ text, page: p + 1, heading: !!raw.heading });
    }
  }

  if (!paragraphs.length) throw new Error('没有从这份 PDF 中提取到可朗读的文字。');

  let title = pickPdfTitle(meta, file.name);
  if (!title) {
    const firstHeading = paragraphs.slice(0, 4).find(p =>
      p.heading && p.text.length <= 30 &&
      !/^(第[一二三四五六七八九十百千零〇两0-9]{1,6}[章节回卷篇部集]|目录|前言|序|引言|后记|附录)/.test(p.text));
    title = firstHeading ? firstHeading.text : stripExt(file.name);
  }
  return finishBook(paragraphs, {
    title, format: 'pdf', pageCount, chars: totalChars,
  });
}

function buildLines(items) {
  const raw = [];
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    if (!it.str.trim()) continue;
    const t = it.transform || [1, 0, 0, 1, 0, 0];
    const x = t[4];
    const y = t[5];
    const h = Math.hypot(t[2], t[3]) || Math.abs(it.height) || 10;
    const w = typeof it.width === 'number' ? it.width : 0;
    raw.push({ str: it.str.normalize('NFKC'), x, y, w, h });
  }
  if (!raw.length) return [];

  raw.sort((a, b) => (Math.abs(b.y - a.y) > 0.5 ? b.y - a.y : a.x - b.x));
  const lines = [];
  for (const item of raw) {
    const tol = Math.max(2, (item.h || 10) * 0.38);
    const line = lines[lines.length - 1];
    if (line && Math.abs(line.y - item.y) <= tol) {
      line.items.push(item);
      line.y = (line.y * (line.items.length - 1) + item.y) / line.items.length;
      line.h = Math.max(line.h, item.h);
    } else {
      lines.push({ y: item.y, h: item.h, items: [item] });
    }
  }

  const out = [];
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    let text = '';
    let x0 = null, x1 = null, prevEnd = null, prevCharW = 6;
    for (const it of line.items) {
      const s = it.str;
      if (!s) continue;
      if (x0 === null) x0 = it.x;
      if (prevEnd !== null) {
        const gap = it.x - prevEnd;
        const needSpace = gap > Math.max(2.5, prevCharW * 0.55);
        if (needSpace && !/\s$/.test(text) && !/^\s/.test(s)) {
          text += ' ';
        }
      }
      text += s;
      const charW = it.w / Math.max(1, s.length);
      prevCharW = charW || prevCharW;
      prevEnd = it.x + (it.w || 0);
      x1 = prevEnd;
    }
    text = text.replace(/[ \t]{2,}/g, ' ').trim();
    if (!text) continue;
    out.push({
      text, x0: x0 ?? 0, x1: x1 ?? 0, y: line.y, h: line.h || 10,
    });
  }
  return out;
}

function findRepeatedMargins(pages, pageCount) {
  const counts = new Map();
  for (const lines of pages) {
    const cands = [...lines.slice(0, 2), ...lines.slice(-2)];
    for (const l of cands) {
      const n = normalizeMargin(l.text);
      if (!n || n.length > 70) continue;
      counts.set(n, (counts.get(n) || 0) + 1);
    }
  }
  const threshold = Math.max(3, Math.ceil(pageCount * 0.32));
  const repeated = new Set();
  for (const [n, c] of counts) if (c >= threshold) repeated.add(n);
  return repeated;
}

function normalizeMargin(s) {
  return s.trim().toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');
}

function isPageNumber(s) {
  const t = s.trim();
  if (/^[-–—·\s]*(第\s*)?\d{1,4}\s*(页|\/|共\s*\d+\s*页)?[-–—·\s]*$/.test(t) && t.length <= 18) return true;
  if (/^page\s+\d+( \/ \d+)?$/i.test(t)) return true;
  return false;
}

function assembleParagraphs(lines) {
  if (!lines.length) return [];
  lines = [...lines].sort((a, b) => b.y - a.y);
  const heights = lines.map(l => l.h).sort((a, b) => a - b);
  const medH = heights[Math.floor(heights.length / 2)] || 10;

  const gaps = [];
  for (let i = 1; i < lines.length; i++) {
    const g = lines[i - 1].y - lines[i].y;
    if (g > 1) gaps.push(g);
  }
  gaps.sort((a, b) => a - b);
  const medGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : medH * 1.2;

  const lefts = new Map();
  for (const l of lines) {
    if (l.text.length < 12) continue;
    const key = Math.round(l.x0 / 2) * 2;
    lefts.set(key, (lefts.get(key) || 0) + 1);
  }
  let bodyLeft = Infinity, best = 0;
  for (const [x, c] of lefts) if (c > best) { best = c; bodyLeft = x; }
  if (!isFinite(bodyLeft)) bodyLeft = Math.min(...lines.map(l => l.x0));
  const bodyRight = Math.max(...lines.map(l => l.x1));

  const paras = [];
  let cur = null, prev = null;
  const startPara = (line) => ({ text: line.text, x0: line.x0, maxH: line.h, lines: 1 });

  for (const line of lines) {
    if (!cur) { cur = startPara(line); prev = line; continue; }
    const gap = prev.y - line.y;
    const fontChange = Math.abs(line.h - prev.h) > Math.max(1.5, medH * 0.16);
    const indented = line.x0 > bodyLeft + Math.max(3, medH * 1.1);
    const bigGap = gap > medGap * 1.3 && gap > medH * 1.15;
    const prevEndsSentence = TERMINAL.test(prev.text.slice(-1));
    const prevShort = prevEndsSentence && prev.text.length < 26;
    const shortLineGap = prevEndsSentence && (bodyRight - prev.x1) > medH * 2.5 && gap > medGap * 1.05;
    const headingBreak = fontChange && (prev.text.length < 80 || line.text.length < 80);

    if (bigGap || indented || prevShort || shortLineGap || headingBreak) {
      paras.push(cur);
      cur = startPara(line);
    } else {
      cur.text = joinText(cur.text, line.text);
      cur.maxH = Math.max(cur.maxH, line.h);
      cur.lines++;
    }
    prev = line;
  }
  if (cur) paras.push(cur);

  for (const p of paras) {
    p.heading = (p.maxH > medH * 1.28 && p.text.length <= 80 && !TERMINAL.test(p.text.slice(-1))) ||
      looksLikeHeading(p.text);
  }
  return paras;
}

function joinText(a, b) {
  a = a.replace(/\s+$/g, ''); b = b.replace(/^\s+/g, '');
  if (!a) return b;
  if (!b) return a;
  if (/[A-Za-z]-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
  const aEnd = a.slice(-1), bStart = b.slice(0, 1);
  if (CJK_END.test(aEnd) || CJK_START.test(bStart)) return a + b;
  if (/[A-Za-z0-9,.;:!?%)\]}"']$/.test(aEnd) && /^[A-Za-z0-9("'[]/.test(bStart)) return a + ' ' + b;
  return a + b;
}

function pickPdfTitle(meta, filename) {
  const t = meta?.info?.Title;
  if (typeof t !== 'string') return '';
  const v = t.trim();
  if (!v || v.length > 120) return '';
  if (/^(untitled|无标题|未命名|document\d*)$/i.test(v)) return '';
  if (/\.(pdf|html?|docx?|txt|md|rtf)$/i.test(v)) return '';
  return v;
}

/* ---------------- DOCX ---------------- */

export async function parseDocx(file, onProgress) {
  if (!window.mammoth) throw new Error('DOCX 解析组件未加载,请刷新页面重试。');
  onProgress?.(1, 2);
  const arrayBuffer = await file.arrayBuffer();
  let result;
  try {
    result = await window.mammoth.convertToHtml(
      { arrayBuffer },
      { includeDefaultStyleMap: true }
    );
  } catch (err) {
    throw new Error('Word 文档读取失败:' + (err?.message || '文件可能已损坏'));
  }
  onProgress?.(2, 2);
  if (!result.value) throw new Error('没有从这份 Word 文档中读到文字。');

  const doc = new DOMParser().parseFromString(result.value, 'text/html');
  const paragraphs = [];
  const nodes = doc.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,pre');
  for (const el of nodes) {
    if (el.tagName === 'P' && el.closest('li')) continue;
    if (el.closest('table') && el.tagName === 'P') continue;
    let text = cleanText(el.textContent || '');
    if (!text) continue;
    const isHeading = /^H[1-6]$/.test(el.tagName) || looksLikeHeading(text);
    if (isHeading) text = cleanText(text.replace(/^#{1,6}\s*/, ''));
    paragraphs.push({ text, page: 0, heading: isHeading });
  }

  if (!paragraphs.length) throw new Error('没有从这份 Word 文档中读到文字。');
  return finishBook(paragraphs, {
    title: stripExt(file.name), format: 'docx',
    pageCount: 0, chars: paragraphs.reduce((n, p) => n + p.text.length, 0),
  });
}

/* ---------------- TXT / MD ---------------- */

export async function parseText(file, onProgress) {
  const buf = await file.arrayBuffer();
  onProgress?.(1, 1);
  const text = decodeText(buf);
  if (!text.trim()) throw new Error('文件是空的。');

  const isMd = /\.(md|markdown)$/i.test(file.name);
  const blocks = text.split(/\n\s*\n+/);
  const paragraphs = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    let buf2 = [];
    const flush = () => {
      if (!buf2.length) return;
      let t = cleanText(buf2.join(isMd ? '\n' : ' '));
      if (!t) { buf2 = []; return; }
      const isHeading = looksLikeHeading(t, { markdown: isMd });
      if (isHeading) t = t.replace(/^#{1,6}\s*/, '').trim();
      paragraphs.push({ text: t, page: 0, heading: isHeading });
      buf2 = [];
    };
    for (const line of lines) {
      const l = line.trim();
      if (!l) continue;
      if (isMd && /^#{1,6}\s+/.test(l)) { flush(); buf2.push(l); flush(); continue; }
      if (looksLikeHeading(l)) { flush(); buf2.push(l); flush(); continue; }
      buf2.push(l);
      if (buf2.join(' ').length > 1200) flush();
    }
    flush();
  }

  if (!paragraphs.length) throw new Error('没有读到可用文字。');
  return finishBook(paragraphs, {
    title: stripExt(file.name), format: isMd ? 'md' : 'txt',
    pageCount: 0, chars: paragraphs.reduce((n, p) => n + p.text.length, 0),
  });
}

export function decodeText(buf) {
  const u8 = new Uint8Array(buf);
  if (u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(u8.subarray(3));
  }
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder('utf-16le').decode(u8);
  if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder('utf-16be').decode(u8);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch {
    try { return new TextDecoder('gb18030').decode(u8); }
    catch { return new TextDecoder('utf-8').decode(u8); }
  }
}

/* ---------------- 收尾:标题、章节 ---------------- */

function finishBook(paragraphs, info) {
  // 清理异常短的碎片:与相邻段合并
  const merged = [];
  for (const p of paragraphs) {
    const prev = merged[merged.length - 1];
    if (prev && !prev.heading && !p.heading && p.text.length <= 2 &&
        /^[\p{P}\p{S}]+$/u.test(p.text)) {
      prev.text = joinText(prev.text, p.text);
      continue;
    }
    merged.push(p);
  }

  for (const p of merged) {
    if (!p.heading && looksLikeHeading(p.text)) p.heading = true;
  }

  const chapters = [];
  merged.forEach((p, i) => {
    if (p.heading) chapters.push({ title: p.text.slice(0, 60), pi: i });
  });

  if (chapters.length && chapters[0].pi === 0 && chapters[0].title.trim() === (info.title || '').trim()) {
    chapters.shift();
  }

  if (!chapters.length && info.pageCount > 1) {
    // 没有识别到章节时,用页码做目录(每 5 页一个节点)
    let lastPage = 0;
    merged.forEach((p, i) => {
      if (p.page && (p.page === 1 || p.page - lastPage >= 5)) {
        chapters.push({ title: `第 ${p.page} 页`, pi: i });
        lastPage = p.page;
      }
    });
  }

  return {
    title: info.title || '未命名',
    format: info.format,
    pageCount: info.pageCount || 0,
    chars: info.chars || merged.reduce((n, p) => n + p.text.length, 0),
    paragraphs: merged,
    chapters,
  };
}

function stripExt(name) {
  return (name || '未命名').replace(/\.[^.]+$/, '').trim() || '未命名';
}

/* ---------------- 入口 ---------------- */

export async function parseFile(file, onProgress) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') return parsePdf(file, (a, b) => onProgress?.(`正在解析 PDF… ${a}/${b} 页`, a / b));
  if (ext === 'docx') return parseDocx(file, (a, b) => onProgress?.('正在解析 Word 文档…', a / b));
  if (ext === 'doc') throw new Error('旧版 .doc 格式暂不支持。请用 Word / WPS 另存为 .docx 后再导入。');
  if (ext === 'txt' || ext === 'md' || ext === 'markdown') return parseText(file, (a, b) => onProgress?.('正在读取文本…', a / b));
  if (ext === 'epub') throw new Error('暂不支持 EPUB。可以先换成 PDF 或 Word 导入。');
  throw new Error(`不支持 .${ext || '未知'} 格式。目前支持 PDF、DOCX、TXT、Markdown。`);
}
