import puppeteer from 'puppeteer-core';

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
page.on('response', async (r) => {
  const u = r.url();
  if (u.includes('baidu') || u.includes('sample.mp3')) {
    console.log('RESP', r.status(), r.headers()['content-type'], u.slice(0, 140));
  }
});
page.on('requestfailed', (r) => console.log('FAILED', r.url().slice(0, 100), r.failure()?.errorText));

await page.goto('http://127.0.0.1:8123/', { waitUntil: 'networkidle0' });

const res = await page.evaluate(async () => {
  const text = encodeURIComponent('夜色渐深，窗外的风轻轻掠过树梢。');
  const urls = {
    local: 'http://127.0.0.1:8123/sample.mp3',
    baidu: 'https://fanyi.baidu.com/gettts?lan=zh&source=web&spd=4&text=' + text,
    baiduNoRef: 'https://fanyi.baidu.com/gettts?lan=zh&source=web&spd=4&text=' + text,
  };
  const out = {};
  for (const [k, u] of Object.entries(urls)) {
    out[k] = await new Promise((resolve) => {
      const a = new Audio();
      if (k === 'baiduNoRef') a.referrerPolicy = 'no-referrer';
      let done = false;
      const finish = (extra) => {
        if (done) return; done = true;
        try { a.pause(); } catch {}
        resolve({ ...extra, err: a.error?.code, net: a.networkState, ready: a.readyState });
      };
      a.onplaying = () => setTimeout(() => finish({ event: 'playing', time: a.currentTime }), 800);
      a.onerror = () => finish({ event: 'error', msg: a.error?.message });
      a.onloadedmetadata = () => finish({ event: 'metadata', duration: a.duration });
      a.src = u;
      a.play().catch(e => finish({ event: 'play-rejected', msg: e.message }));
      setTimeout(() => finish({ event: 'timeout' }), 8000);
    });
  }
  return out;
});
console.log(JSON.stringify(res, null, 2));

const fetchInfo = await page.evaluate(async () => {
  const text = encodeURIComponent('夜色渐深，窗外的风轻轻掠过树梢。');
  const u = 'https://fanyi.baidu.com/gettts?lan=zh&source=web&spd=4&text=' + text;
  try {
    const r = await fetch(u, { referrerPolicy: 'no-referrer' });
    const b = await r.arrayBuffer();
    return { ok: r.ok, status: r.status, type: r.headers.get('content-type'), len: b.byteLength };
  } catch (e) { return { error: e.message }; }
});
console.log('fetch:', JSON.stringify(fetchInfo));
await browser.close();
