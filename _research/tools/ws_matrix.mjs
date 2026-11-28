import WebSocket from 'ws';
import { execSync } from 'child_process';
import { randomBytes } from 'crypto';
const vals = execSync(`/Users/mgw/Desktop/readPDF/_research/venv/bin/python -c "from edge_tts.drm import DRM; from edge_tts.constants import SEC_MS_GEC_VERSION, TRUSTED_CLIENT_TOKEN; print(DRM.generate_sec_ms_gec() + '|' + SEC_MS_GEC_VERSION + '|' + TRUSTED_CLIENT_TOKEN)"`).toString().trim().split('|');
const [token, version, clientToken] = vals;
const [originMode='none', cookieMode='no'] = process.argv.slice(2);
const cid = crypto.randomUUID().replace(/-/g,'');
const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${clientToken}&ConnectionId=${cid}&Sec-MS-GEC=${token}&Sec-MS-GEC-Version=${version}`;
const headers = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  'Cache-Control': 'no-cache',
  'Pragma': 'no-cache',
};
if (originMode !== 'none') headers['Origin'] = originMode === 'localhost' ? 'http://127.0.0.1:8124' : originMode === 'null' ? 'null' : 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold';
if (cookieMode === 'yes') headers['Cookie'] = 'muid=' + randomBytes(16).toString('hex').toUpperCase() + ';';
console.log('URL', url);
console.log('HEADERS', JSON.stringify(headers));
const ws = new WebSocket(url, { headers, perMessageDeflate: process.argv[4] === 'deflate' });
let opened = false, bytes = 0, timer;
ws.on('open', () => { opened = true; console.log('OPEN'); const stamp = new Date().toUTCString().replace('GMT','GMT+0000 (Coordinated Universal Time)'); ws.send(`X-Timestamp:${stamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"true"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`); ws.send(`X-RequestId:${crypto.randomUUID().replace(/-/g,'')}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${stamp}Z\r\nPath:ssml\r\n\r\n<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'><voice name='zh-CN-XiaoxiaoNeural'><prosody pitch='-2Hz' rate='-8%' volume='+0%'>你好，欢迎使用听页。</prosody></voice></speak>`); });
ws.on('message', (d, isBin) => { if (isBin) bytes += d.length; else if (d.toString().includes('Path:turn.end')) ws.close(); });
ws.on('unexpected-response', (req, res) => { console.log('HTTP', res.statusCode, res.statusMessage); res.resume(); process.exit(0); });
ws.on('error', e => console.log('ERR', e.message));
ws.on('close', (c) => { console.log('CLOSE', c, 'bytes', bytes); process.exit(0); });
timer = setTimeout(() => { console.log('TIMEOUT opened=', opened); process.exit(1); }, 15000);
