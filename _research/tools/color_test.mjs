import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-sandbox'], defaultViewport: { width: 1280, height: 900, deviceScaleFactor: 1.5 } });
const p = await b.newPage();
await p.goto('http://127.0.0.1:8124/', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 600));
const input = await p.$('#file-input');
await input.uploadFile('/Users/mgw/Desktop/readPDF/_research/testdata/sample.pdf');
await p.waitForFunction(() => !document.getElementById('view-reader').hidden, { timeout: 20000 });
await new Promise(r => setTimeout(r, 600));
const colors = () => p.evaluate(() => {
  const el = document.querySelector('.para.active');
  const mark = el?.querySelector('mark');
  return {
    theme: document.documentElement.dataset.theme,
    activeColor: el ? getComputedStyle(el).color : null,
    markColor: mark ? getComputedStyle(mark).color : null,
    markBg: mark ? getComputedStyle(mark).backgroundColor : null,
    otherColor: document.querySelectorAll('.para')[3] ? getComputedStyle(document.querySelectorAll('.para')[3]).color : null,
    bodyColor: getComputedStyle(document.body).color,
    htmlData: document.documentElement.getAttribute('data-theme'),
  };
});
console.log('initial', await colors());
await p.click('#btn-reader-settings');
await new Promise(r => setTimeout(r, 300));
await p.evaluate(() => document.querySelector('#theme-seg [data-theme-choice="dark"]').click());
await new Promise(r => setTimeout(r, 200));
console.log('dark after 200ms', await colors());
await new Promise(r => setTimeout(r, 1500));
console.log('dark after 1.7s', await colors());
await p.click('#sheet-settings [data-close-sheet]');
await new Promise(r => setTimeout(r, 800));
console.log('dark after close', await colors());
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/23-dark-color.png' });
// force re-render active
await p.evaluate(() => { const s = window.__tingshu.state; s.idx = s.idx; window.dispatchEvent(new Event('resize')); });
await new Promise(r => setTimeout(r, 300));
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/24-dark-color2.png' });
await b.close();
