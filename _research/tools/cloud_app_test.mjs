import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--no-proxy-server'],
  defaultViewport: { width: 1280, height: 900, deviceScaleFactor: 1.3 },
});
const p = await b.newPage();
const errs = [];
const reqs = [];
p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
p.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
p.on('request', r => { if (r.url().includes('/api/tts')) reqs.push(r.url().slice(0, 80)); });
await p.goto('http://lvh.me:8126/', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1000));
console.log('engine default:', await p.evaluate(() => window.__tingshu?.settings.engine || 'no debug'));
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/40-cloud-library.png' });

const input = await p.$('#file-input');
await input.uploadFile('/Users/mgw/Desktop/readPDF/_research/testdata/sample.pdf');
await p.waitForFunction(() => !document.getElementById('view-reader').hidden, { timeout: 20000 });
await new Promise(r => setTimeout(r, 600));
console.log('engine in reader:', await p.evaluate(() => window.__tingshu.settings.engine));
console.log('voice warning hidden:', await p.evaluate(() => document.getElementById('voice-warning').hidden));
await p.click('#btn-play');
const states = [];
for (let i = 0; i < 12; i++) {
  await new Promise(r => setTimeout(r, 1000));
  states.push(await p.evaluate(() => ({
    idx: window.__tingshu.state.idx,
    playing: window.__tingshu.state.playing,
    now: document.getElementById('now-line').textContent.slice(0, 12),
    t: window.__tingshu.state.onlineEngine?.audio?.currentTime,
  })));
}
console.log(states.map((s, i) => `${i + 1}s idx=${s.idx} playing=${s.playing} t=${s.t?.toFixed?.(2)} ${s.now}`).join('\n'));
console.log('tts requests:', reqs.length, reqs.slice(0, 3));
console.log('errors:', errs);
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/41-cloud-reading.png' });
if (states.at(-1)?.playing) await p.click('#btn-play');
await p.click('#btn-back');
await new Promise(r => setTimeout(r, 500));
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/42-cloud-shelf.png' });
await b.close();
