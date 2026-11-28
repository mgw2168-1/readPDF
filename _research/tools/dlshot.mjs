import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--no-proxy-server'],
  defaultViewport: { width: 900, height: 1400, deviceScaleFactor: 1 },
});
const p = await b.newPage();
await p.goto('http://127.0.0.1:8130/', { waitUntil: 'networkidle0' });
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/90-download-page.png', fullPage: true });
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
await p.screenshot({ path: '/Users/mgw/Desktop/readPDF/_research/shots/91-download-phone.png', fullPage: true });
await b.close();
