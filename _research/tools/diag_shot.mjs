import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-sandbox','--autoplay-policy=no-user-gesture-required'], defaultViewport: {width: 900, height: 1200, deviceScaleFactor: 1}});
const p = await b.newPage();
p.on('pageerror', e => console.log('ERR', e.message));
await p.goto('http://192.168.3.14:8123/', {waitUntil:'networkidle0'});
await new Promise(r=>setTimeout(r,2500));
console.log(await p.evaluate(() => ({
  voices: speechSynthesis.getVoices().length,
  zh: speechSynthesis.getVoices().filter(v=>/^zh/i.test(v.lang)).length,
  dots: {env: document.getElementById('d-env').className, tts: document.getElementById('d-tts').className},
  verdict: document.getElementById('verdict').textContent,
})));
await p.screenshot({path:'/Users/mgw/Desktop/readPDF/_research/shots/20-diag.png', fullPage:false});
await b.close();
