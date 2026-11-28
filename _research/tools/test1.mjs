import puppeteer from 'puppeteer-core';
import fs from 'fs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const out = '/Users/mgw/Desktop/readPDF/_research/shots';
fs.mkdirSync(out, { recursive: true });
const errors = [], logs = [];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1280, height: 900, deviceScaleFactor: 1.5 },
});
const page = await browser.newPage();
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
page.on('console', m => { if (['error','warning'].includes(m.type())) logs.push(m.type().toUpperCase() + ': ' + m.text()); });
page.on('requestfailed', r => logs.push('REQFAIL: ' + r.url() + ' ' + r.failure()?.errorText));

await page.goto('http://127.0.0.1:8124/', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1200));
console.log('title:', await page.title());
console.log('debug hook:', await page.evaluate(() => !!window.__tingshu));
console.log('voices:', await page.evaluate(() => window.__tingshu ? window.__tingshu.state.voices.length : -1));
console.log('empty visible:', await page.evaluate(() => !document.getElementById('empty-state').hidden));
await page.screenshot({ path: out + '/01-library-empty.png' });

// ---- import PDF ----
const input = await page.$('#file-input');
await input.uploadFile('/Users/mgw/Desktop/readPDF/_research/testdata/sample.pdf');
await page.waitForFunction(() => !document.getElementById('view-reader').hidden, { timeout: 20000 });
await new Promise(r => setTimeout(r, 800));
const info = await page.evaluate(() => {
  const s = window.__tingshu.state;
  return {
    title: document.getElementById('r-title').textContent,
    paras: s.content.paragraphs.length,
    headings: s.content.paragraphs.filter(p => p.heading).map(p => p.text),
    chunks: s.chunks.length,
    chapters: s.content.chapters.map(c => c.title),
    chars: s.totalChars,
    first5: s.content.paragraphs.slice(0, 5).map(p => p.text.slice(0, 50)),
    pct: document.getElementById('p-percent').textContent,
    activeText: document.querySelector('.para.active')?.textContent.slice(0, 40),
  };
});
console.log('PDF import:', JSON.stringify(info, null, 2));
await page.screenshot({ path: out + '/02-reader.png' });

// play attempt (may have no voices in headless)
await page.click('#btn-play');
await new Promise(r => setTimeout(r, 1500));
console.log('playing after click:', await page.evaluate(() => window.__tingshu.state.playing));
console.log('speech supported:', await page.evaluate(() => 'speechSynthesis' in window));
console.log('now line:', await page.evaluate(() => document.getElementById('now-line').textContent.slice(0, 30)));
await page.screenshot({ path: out + '/03-reader-play.png' });
if (await page.evaluate(() => window.__tingshu.state.playing)) await page.click('#btn-play');

// ---- settings ----
await page.click('#btn-reader-settings');
await new Promise(r => setTimeout(r, 500));
console.log('settings visible:', await page.evaluate(() => !document.getElementById('sheet-settings').hidden));
await page.screenshot({ path: out + '/04-settings.png' });
await page.click('#sheet-settings [data-close-sheet]');

// ---- toc ----
await page.click('#btn-toc');
await new Promise(r => setTimeout(r, 400));
console.log('toc items:', await page.evaluate(() => document.querySelectorAll('.toc-item').length));
await page.screenshot({ path: out + '/05-toc.png' });
await page.click('#sheet-toc [data-close-sheet]');

// jump to chapter 2 if exists
const tocBtns = await page.$$('.toc-item');
if (tocBtns.length > 1) {
  await page.click('#btn-toc');
  await new Promise(r => setTimeout(r, 300));
  const btns = await page.$$('.toc-item');
  await btns[1].click();
  await new Promise(r => setTimeout(r, 1200));
  console.log('after toc jump idx/percent:', await page.evaluate(() => [window.__tingshu.state.idx, document.getElementById('p-percent').textContent]));
  await page.screenshot({ path: out + '/06-reader-ch2.png' });
  if (await page.evaluate(() => window.__tingshu.state.playing)) await page.click('#btn-play');
}

// ---- back + reload persistence ----
await page.click('#btn-back');
await new Promise(r => setTimeout(r, 600));
console.log('library cards:', await page.evaluate(() => document.querySelectorAll('.book-card').length));
await page.screenshot({ path: out + '/07-library-one.png' });
await page.reload({ waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 800));
console.log('after reload cards:', await page.evaluate(() => document.querySelectorAll('.book-card').length));

// ---- import DOCX ----
const input2 = await page.$('#file-input');
await input2.uploadFile('/Users/mgw/Desktop/readPDF/_research/testdata/sample.docx');
await page.waitForFunction(() => !document.getElementById('view-reader').hidden && document.getElementById('r-title').textContent.length > 0, { timeout: 20000 });
await new Promise(r => setTimeout(r, 600));
const docx = await page.evaluate(() => {
  const s = window.__tingshu.state;
  return {
    title: document.getElementById('r-title').textContent,
    paras: s.content.paragraphs.length,
    headings: s.content.paragraphs.filter(p=>p.heading).map(p=>p.text),
    chapters: s.content.chapters.map(c=>c.title),
    first: s.content.paragraphs.slice(0,4).map(p=>p.text.slice(0,40)),
  };
});
console.log('DOCX import:', JSON.stringify(docx, null, 2));
await page.screenshot({ path: out + '/08-reader-docx.png' });
await page.click('#btn-back');
await new Promise(r => setTimeout(r, 500));
console.log('final cards:', await page.evaluate(() => document.querySelectorAll('.book-card').length));
await page.screenshot({ path: out + '/09-library-two.png' });

console.log('\n--- page errors ---'); console.log(errors.join('\n') || 'none');
console.log('\n--- console warn/error ---'); console.log(logs.slice(0,20).join('\n') || 'none');
await browser.close();
