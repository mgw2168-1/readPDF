import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless:true, args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const p = await b.newPage();
p.on('pageerror', e=>console.log('ERR', e.message));
await p.goto('http://192.168.3.14:8123/lab.html', {waitUntil:'networkidle0'});
for (const key of ['x1','x2','y1','xb']) {
  const sel = `#item-${key} .play`;
  await p.click(sel);
  await p.waitForFunction(k => {
    const el = document.querySelector('#item-'+k+' .state');
    return el && (el.textContent.includes('完成') || el.textContent.includes('失败'));
  }, {timeout: 60000}, key);
  console.log(key, await p.evaluate(k => document.querySelector('#item-'+k+' .state').textContent, key));
}
await b.close();
