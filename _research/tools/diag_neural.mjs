import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const p = await b.newPage();
p.on('pageerror', e => console.log('ERR', e.message));
await p.goto('http://192.168.3.14:8123/', { waitUntil: 'networkidle0' });
await new Promise(r => setTimeout(r, 1500));
await p.evaluate(() => testNeural());
await new Promise(r => setTimeout(r, 6000));
console.log(await p.evaluate(() => ({
  log: document.getElementById('onlineLog').innerText,
  dot: document.getElementById('d-online').className,
})));
await b.close();
