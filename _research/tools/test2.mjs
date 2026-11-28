import puppeteer from 'puppeteer-core';
import fs from 'fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const out = '/Users/mgw/Desktop/readPDF/_research/shots';
fs.mkdirSync(out, { recursive: true });
const errors = [], logs = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1280, height: 900, deviceScaleFactor: 1.5 },
});
const page = await browser.newPage();
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
page.on('console', m => { if (['error','warning'].includes(m.type())) logs.push(m.type().toUpperCase() + ': ' + m.text()); });

await page.goto('http://127.0.0.1:8124/', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 900));
await page.screenshot({ path: out + '/10-empty-v2.png' });

// import pdf
let input = await page.$('#file-input');
await input.uploadFile('/Users/mgw/Desktop/readPDF/_research/testdata/sample.pdf');
await page.waitForFunction(() => !document.getElementById('view-reader').hidden, { timeout: 20000 });
await new Promise(r => setTimeout(r, 1000));

const dbg = await page.evaluate(() => {
  const s = window.__tingshu.state;
  return {
    chunks: s.chunks.length,
    starts: s.chunkStarts,
    totalChars: s.totalChars,
    chapters: s.content.chapters.map(c => ({ title: c.title, pi: c.pi, chunk: s.paraFirstChunk.get(c.pi) })),
    idx: s.idx,
    pct: document.getElementById('p-percent').textContent,
    chunk2pct: s.chunkStarts[2] / s.totalChars * 100,
  };
});
console.log('debug:', JSON.stringify(dbg, null, 2));
await page.screenshot({ path: out + '/11-reader-v2.png' });

// jump to chapter 2 via toc, immediately inspect
await page.click('#btn-toc');
await new Promise(r => setTimeout(r, 300));
const tocCount = await page.evaluate(() => document.querySelectorAll('.toc-item').length);
const btns = await page.$$('.toc-item');
console.log('toc count:', tocCount);
if (btns[1]) {
  await btns[1].click();
  await new Promise(r => setTimeout(r, 150));
  console.log('after jump:', await page.evaluate(() => ({
    idx: window.__tingshu.state.idx,
    pct: document.getElementById('p-percent').textContent,
    start: window.__tingshu.state.chunkStarts[window.__tingshu.state.idx],
    total: window.__tingshu.state.totalChars,
    playing: window.__tingshu.state.playing,
  })));
  if (await page.evaluate(() => window.__tingshu.state.playing)) await page.click('#btn-play');
}

// online TTS test
await page.click('#btn-reader-settings');
await new Promise(r => setTimeout(r, 300));
await page.select('#engine-select', 'online');
await new Promise(r => setTimeout(r, 300));
await page.click('#sheet-settings [data-close-sheet]');
await new Promise(r => setTimeout(r, 200));
const before = await page.evaluate(() => window.__tingshu.state.idx);
await page.click('#btn-play');
await new Promise(r => setTimeout(r, 7000));
const onlineInfo = await page.evaluate(() => ({
  idx: window.__tingshu.state.idx,
  playing: window.__tingshu.state.playing,
  engine: window.__tingshu.settings.engine,
  now: document.getElementById('now-line').textContent.slice(0, 20),
  audioPaused: window.__tingshu.state.onlineEngine?.audio?.paused,
  audioTime: window.__tingshu.state.onlineEngine?.audio?.currentTime,
  err: window.__tingshu.state.onlineEngine?.audio?.error?.code,
}));
console.log('online TTS before idx:', before, 'after:', JSON.stringify(onlineInfo));
await page.screenshot({ path: out + '/12-online-play.png' });
if (await page.evaluate(() => window.__tingshu.state.playing)) await page.click('#btn-play');

// dark mode
await page.click('#btn-reader-settings');
await new Promise(r => setTimeout(r, 300));
await page.evaluate(() => document.querySelector('#theme-seg [data-theme-choice="dark"]').click());
await page.click('#sheet-settings [data-close-sheet]');
await new Promise(r => setTimeout(r, 400));
await page.screenshot({ path: out + '/13-reader-dark.png' });

// back and library dark
await page.click('#btn-back');
await new Promise(r => setTimeout(r, 500));
await page.screenshot({ path: out + '/14-library-dark.png' });

// mobile / tablet portrait
await page.setViewport({ width: 820, height: 1180, deviceScaleFactor: 1.5 });
await new Promise(r => setTimeout(r, 400));
await page.screenshot({ path: out + '/15-library-tablet.png' });
const cards = await page.$$('.book-card');
if (cards[0]) { await cards[0].click(); await new Promise(r => setTimeout(r, 800)); }
await page.screenshot({ path: out + '/16-reader-tablet.png' });

console.log('\n--- errors ---'); console.log(errors.join('\n') || 'none');
console.log('\n--- logs ---'); console.log(logs.slice(0,15).join('\n') || 'none');
await browser.close();
