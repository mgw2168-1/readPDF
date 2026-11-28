import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox','--autoplay-policy=no-user-gesture-required','--no-proxy-server'],
  defaultViewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
});
const p = await b.newPage();
p.on('pageerror', e => console.log('ERR', e.message));
await p.goto('http://lvh.me:8126/', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 800));
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/50-phone-empty.png' });
const input = await p.$('#file-input');
await input.uploadFile('/Users/mgw/Desktop/readPDF/_research/testdata/sample.pdf');
await p.waitForFunction(() => !document.getElementById('view-reader').hidden, { timeout: 20000 });
await new Promise(r => setTimeout(r, 700));
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/51-phone-reader.png' });
await p.click('#btn-play');
await new Promise(r => setTimeout(r, 7000));
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/52-phone-playing.png' });
console.log('state', await p.evaluate(() => ({ idx: window.__tingshu.state.idx, playing: window.__tingshu.state.playing })));
await p.click('#btn-play');
await p.click('#btn-reader-settings');
await new Promise(r => setTimeout(r, 500));
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/53-phone-settings.png' });
await p.click('#sheet-settings [data-close-sheet]');
await p.click('#btn-back');
await new Promise(r => setTimeout(r, 500));
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/54-phone-library.png' });
await b.close();
