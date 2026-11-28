import puppeteer from 'puppeteer-core';
const headed = process.argv[2] === 'headed';
const b = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: headed ? false : true,
  args: ['--no-sandbox','--autoplay-policy=no-user-gesture-required'],
  defaultViewport: { width: 900, height: 700 },
});
const p = await b.newPage();
if (process.argv[3]) {
  const ua = process.argv[3] === 'edge'
    ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36 Edg/155.0.0.0'
    : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
  await p.setUserAgent(ua);
  console.log('UA override', ua);
}
p.on('pageerror', e => console.log('PAGEERR', e.message));
const cdp = await p.createCDPSession();
await cdp.send('Network.enable');
cdp.on('Network.webSocketCreated', e => console.log('WS', e.url.slice(0,120)));
cdp.on('Network.webSocketHandshakeResponseReceived', e => console.log('WS resp', e.response.status));
cdp.on('Network.webSocketFrameError', e => console.log('WS frame err', e.errorMessage));
await p.goto('http://127.0.0.1:8124/tts-browser-test.html', {waitUntil:'networkidle0'});
const r = await p.evaluate(() => window.runTest());
console.log('result', r);
await new Promise(r=>setTimeout(r,1500));
console.log(await p.evaluate(() => document.getElementById('log').textContent));
await b.close();
