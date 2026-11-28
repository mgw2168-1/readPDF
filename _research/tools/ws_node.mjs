import WebSocket from 'ws';
import { randomBytes } from 'crypto';
import { execSync } from 'child_process';
const vals = execSync(`/Users/mgw/Desktop/readPDF/_research/venv/bin/python -c "from edge_tts.drm import DRM; from edge_tts.constants import SEC_MS_GEC_VERSION, TRUSTED_CLIENT_TOKEN; print(DRM.generate_sec_ms_gec() + '|' + SEC_MS_GEC_VERSION + '|' + TRUSTED_CLIENT_TOKEN)"`).toString().trim().split('|');
const [token, version, clientToken] = vals;
const mode = process.argv[2] || 'full';
const cid = crypto.randomUUID().replace(/-/g,'');
const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${clientToken}&ConnectionId=${cid}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${version}`;
const headers = {
  'Pragma': 'no-cache', 'Cache-Control': 'no-cache',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
};
if (mode === 'full') headers['Origin'] = 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold';
if (mode !== 'noorigin') headers['Cookie'] = 'muid=' + randomBytes(16).toString('hex').toUpperCase() + ';';
if (mode === 'localhost') headers['Origin'] = 'http://127.0.0.1:8124';
console.log('mode', mode, 'token', token.slice(0,20), version);
const uaMode = process.argv[3] || 'edge';
if (uaMode === 'chrome') headers['User-Agent'] = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
if (uaMode === 'c143') headers['User-Agent'] = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.3650.75 Safari/537.36';
if (uaMode === 'c132') headers['User-Agent'] = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36';
if (uaMode === 'headless') headers['User-Agent'] = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.0.0 Safari/537.36';
console.log('URL', url);
console.log('HEADERS', JSON.stringify(headers));
const ws = new WebSocket(url, { headers, perMessageDeflate: process.argv[4] === 'deflate' });
let bytes = 0, msgs = [];
ws.on('open', () => {
  console.log('open');
  const stamp = new Date().toUTCString().replace('GMT','GMT+0000 (Coordinated Universal Time)');
  ws.send(`X-Timestamp:${stamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"true"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`);
  ws.send(`X-RequestId:${crypto.randomUUID().replace(/-/g,'')}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${stamp}Z\r\nPath:ssml\r\n\r\n<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'><voice name='zh-CN-XiaoxiaoNeural'><prosody pitch='-2Hz' rate='-8%' volume='+0%'>你好，欢迎使用听页。</prosody></voice></speak>`);
});
ws.on('message', (data, isBinary) => {
  if (isBinary) { bytes += data.length; return; }
  const s = data.toString();
  const p = (s.match(/Path:([^\r\n]+)/)||[])[1];
  msgs.push(p);
  if (p === 'turn.end') { console.log('turn.end bytes', bytes); ws.close(); }
});
ws.on('error', e => console.log('error', e.message));
ws.on('close', (code, reason) => { console.log('close', code, reason.toString(), 'msgs', msgs.join(','), 'bytes', bytes); process.exit(0); });
setTimeout(() => { console.log('timeout', msgs, bytes); process.exit(1); }, 20000);
