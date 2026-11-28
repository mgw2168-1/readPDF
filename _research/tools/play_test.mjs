import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox','--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 1200, height: 900 },
});
const page = await browser.newPage();
page.on('pageerror', e => console.log('PAGEERROR', e.message));
page.on('console', m => { if (m.type()==='error') console.log('CONSOLE', m.text()); });
await page.goto('http://127.0.0.1:8124/', { waitUntil: 'networkidle0' });
await new Promise(r=>setTimeout(r,600));
const input = await page.$('#file-input');
await input.uploadFile('/Users/mgw/Desktop/readPDF/_research/testdata/sample.pdf');
await page.waitForFunction(() => !document.getElementById('view-reader').hidden, {timeout:20000});
await new Promise(r=>setTimeout(r,500));
await page.evaluate(() => { window.__log = []; const s = speechSynthesis; });
console.log('voices zh:', await page.evaluate(() => speechSynthesis.getVoices().filter(v=>/^zh/i.test(v.lang)).length));
await page.click('#btn-play');
for (let i=0;i<7;i++) {
  await new Promise(r=>setTimeout(r,1000));
  console.log(i+1, await page.evaluate(() => ({
    idx: window.__tingshu.state.idx,
    playing: window.__tingshu.state.playing,
    speaking: speechSynthesis.speaking,
    pending: speechSynthesis.pending,
    pct: document.getElementById('p-percent').textContent,
    now: document.getElementById('now-line').textContent.slice(0,12),
  })));
}
await page.click('#btn-play');
await new Promise(r=>setTimeout(r,300));
console.log('paused', await page.evaluate(() => ({playing: window.__tingshu.state.playing, speaking: speechSynthesis.speaking, idx: window.__tingshu.state.idx})));
// resume
await page.click('#btn-play');
await new Promise(r=>setTimeout(r,2500));
console.log('resumed', await page.evaluate(() => ({playing: window.__tingshu.state.playing, idx: window.__tingshu.state.idx})));
await page.click('#btn-next');
await new Promise(r=>setTimeout(r,1200));
console.log('next', await page.evaluate(() => ({playing: window.__tingshu.state.playing, idx: window.__tingshu.state.idx})));
await page.click('#btn-prev');
await new Promise(r=>setTimeout(r,1200));
console.log('prev', await page.evaluate(() => ({playing: window.__tingshu.state.playing, idx: window.__tingshu.state.idx})));
await page.click('#btn-play');
await browser.close();
