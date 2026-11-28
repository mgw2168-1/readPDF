import puppeteer from 'puppeteer-core';
import { execSync } from 'child_process';

const PY = '/Users/mgw/Desktop/readPDF/_research/venv/bin/python';
const vals = execSync(`${PY} -c "from edge_tts.drm import DRM; from edge_tts.constants import SEC_MS_GEC_VERSION, TRUSTED_CLIENT_TOKEN; print(DRM.generate_sec_ms_gec() + '|' + SEC_MS_GEC_VERSION + '|' + TRUSTED_CLIENT_TOKEN)"`).toString().trim().split('|');
const [token, version, clientToken] = vals;
console.log('token:', token, 'version:', version);

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--no-proxy-server'],
});
const page = await browser.newPage();
await page.goto('http://127.0.0.1:8124/', { waitUntil: 'networkidle0' });

const res = await page.evaluate(async ({ token, version, clientToken }) => {
  const log = [];
  const cid = crypto.randomUUID().replace(/-/g, '');
  const rid = crypto.randomUUID().replace(/-/g, '');
  const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${clientToken}&ConnectionId=${cid}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${version}`;
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const chunks = [];
  const start = Date.now();
  const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'><voice name='zh-CN-XiaoxiaoNeural'><prosody pitch='-2Hz' rate='-8%' volume='+0%'>你好，欢迎使用听页。这是一段来自浏览器的测试语音。</prosody></voice></speak>`;
  const stamp = new Date().toUTCString().replace('GMT', 'GMT+0000 (Coordinated Universal Time)');

  const result = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ timeout: true, log }), 20000);
    ws.onopen = () => {
      log.push('open');
      ws.send(`X-Timestamp:${stamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"true"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`);
      ws.send(`X-RequestId:${rid}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${stamp}Z\r\nPath:ssml\r\n\r\n${ssml}`);
    };
    ws.onmessage = async (ev) => {
      if (typeof ev.data === 'string') {
        const path = (ev.data.match(/Path:([^\r\n]+)/) || [])[1];
        log.push('text:' + path);
        if (path === 'turn.end') {
          clearTimeout(timer);
          ws.close();
          resolve({ log, bytes: chunks.reduce((n, c) => n + c.byteLength, 0), count: chunks.length });
        }
        return;
      }
      const buf = new Uint8Array(ev.data);
      const dv = new DataView(ev.data);
      const headLen = dv.getUint16(0);
      let pos = 2;
      let headerEnd = -1;
      for (let i = 2; i < 2 + headLen - 1; i++) {
        if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) { headerEnd = i + 4; break; }
      }
      if (headerEnd < 0) headerEnd = 2 + headLen;
      const header = new TextDecoder().decode(buf.slice(2, headerEnd));
      const audio = buf.slice(headerEnd);
      if (header.includes('Path:audio')) {
        chunks.push(audio);
        log.push('audio:' + audio.byteLength);
      }
    };
    ws.onerror = (e) => { log.push('error'); };
    ws.onclose = (e) => {
      log.push('close:' + e.code + ':' + e.reason);
      if (chunks.length) {
        const total = chunks.reduce((n, c) => n + c.byteLength, 0);
        const merged = new Uint8Array(total);
        let o = 0;
        for (const c of chunks) { merged.set(c, o); o += c.byteLength; }
        resolve({ log, bytes: total, base64: btoa(String.fromCharCode(...merged.slice(0, 4000))), count: chunks.length, closeCode: e.code });
      } else {
        resolve({ log, closeCode: e.code, reason: e.reason });
      }
    };
  });
  return { ...result, ms: Date.now() - start };
}, { token, version, clientToken });

console.log(JSON.stringify(res, null, 2));
await browser.close();
