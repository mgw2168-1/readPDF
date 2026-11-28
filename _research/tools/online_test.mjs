import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1280, height: 900, deviceScaleFactor: 1.5 },
});
const page = await browser.newPage();
const errs = [], logs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (['error','warning'].includes(m.type())) logs.push(m.text()); });
await page.goto('http://127.0.0.1:8124/', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 700));
const input = await page.$('#file-input');
await input.uploadFile('/Users/mgw/Desktop/readPDF/_research/testdata/sample.pdf');
await page.waitForFunction(() => !document.getElementById('view-reader').hidden, { timeout: 20000 });
await new Promise(r => setTimeout(r, 500));

await page.click('#btn-reader-settings');
await new Promise(r => setTimeout(r, 400));
await page.select('#engine-select', 'online');
await new Promise(r => setTimeout(r, 400));
await page.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/21-settings-online.png' });
await page.click('#sheet-settings [data-close-sheet]');
await new Promise(r => setTimeout(r, 200));

await page.click('#btn-play');
const states = [];
for (let i = 0; i < 20; i++) {
  await new Promise(r => setTimeout(r, 1000));
  states.push(await page.evaluate(() => ({
    idx: window.__tingshu.state.idx,
    playing: window.__tingshu.state.playing,
    now: document.getElementById('now-line').textContent.slice(0, 10),
    aTime: window.__tingshu.state.onlineEngine?.audio?.currentTime,
    aPaused: window.__tingshu.state.onlineEngine?.audio?.paused,
    err: window.__tingshu.state.onlineEngine?.audio?.error?.code,
  })));
  if (!states[states.length-1].playing) break;
}
console.log(states.map((s,i)=>`${i+1}s idx=${s.idx} playing=${s.playing} t=${s.aTime?.toFixed?.(2)} paused=${s.aPaused} err=${s.err} ${s.now}`).join('\n'));
console.log('errors', errs, 'logs', logs.slice(0,10));
await page.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/22-online-reading.png' });
if (states.at(-1)?.playing) await page.click('#btn-play');
await browser.close();
