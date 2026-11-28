import puppeteer from 'puppeteer-core';
import { execSync } from 'child_process';

const PY = '/Users/mgw/Desktop/readPDF/_research/venv/bin/python';
const vals = execSync(`${PY} -c "from edge_tts.drm import DRM; from edge_tts.constants import SEC_MS_GEC_VERSION, TRUSTED_CLIENT_TOKEN; print(DRM.generate_sec_ms_gec() + '|' + SEC_MS_GEC_VERSION + '|' + TRUSTED_CLIENT_TOKEN)"`).toString().trim().split('|');
const [token, version, clientToken] = vals;

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--no-proxy-server'],
});
console.log('browser:', await browser.version());
const page = await browser.newPage();
const cdp = await page.createCDPSession();
await cdp.send('Network.enable');
cdp.on('Network.webSocketCreated', e => console.log('WS created', e.url.slice(0, 120)));
cdp.on('Network.webSocketWillSendHandshakeRequest', e => console.log('WS handshake req', JSON.stringify(e.request.headers, null, 1)));
cdp.on('Network.webSocketHandshakeResponseReceived', e => {
  console.log('WS handshake resp', e.response.status, e.response.statusText, JSON.stringify(e.response.headers));
});
cdp.on('Network.webSocketClosed', e => console.log('WS closed', JSON.stringify(e)));
cdp.on('Network.webSocketFrameError', e => console.log('WS frame error', JSON.stringify(e)));

await page.goto('http://127.0.0.1:8124/', { waitUntil: 'networkidle0' });
const res = await page.evaluate(({ token, version, clientToken }) => new Promise((resolve) => {
  const cid = crypto.randomUUID().replace(/-/g, '');
  const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${clientToken}&ConnectionId=${cid}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${version}`;
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const log = [];
  ws.onopen = () => { log.push('open'); resolve({ log, state: 'open' }); };
  ws.onerror = () => log.push('error');
  ws.onclose = (e) => resolve({ log, code: e.code, reason: e.reason });
  setTimeout(() => resolve({ log, state: 'timeout' }), 8000);
}), { token, version, clientToken });
console.log('result:', res);
await new Promise(r => setTimeout(r, 800));
await browser.close();
