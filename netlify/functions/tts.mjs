/* 云端语音接口:一句话 → MP3。Netlify Functions(v1 格式,兼容性最好)。
 * 浏览器无需密钥;文本只用于这次合成。
 */
import { EdgeTTS } from '@andresaya/edge-tts';

const VOICES = new Set([
  'zh-CN-XiaoxiaoNeural',
  'zh-CN-XiaoyiNeural',
  'zh-CN-YunxiNeural',
  'zh-CN-YunjianNeural',
  'zh-CN-YunyangNeural',
]);
const DEFAULT_VOICE = 'zh-CN-XiaoxiaoNeural';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(status, obj) {
  return {
    statusCode: status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(obj),
  };
}
function clampStr(v, def, min, max) {
  const n = Number.parseInt(v ?? '', 10);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
}

export const handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS, body: '' };
  }
  if (event.httpMethod !== 'GET') {
    return json(405, { error: 'method not allowed' });
  }
  const q = event.queryStringParameters || {};
  const text = (q.text || '').trim();
  if (!text) return json(400, { error: 'text required' });
  if (text.length > 320) return json(413, { error: 'text too long' });

  const voice = VOICES.has(q.voice) ? q.voice : DEFAULT_VOICE;
  const rate = clampStr(q.rate, -8, -45, 45);
  const pitch = clampStr(q.pitch, -2, -15, 15);

  try {
    const tts = new EdgeTTS();
    await tts.synthesize(text, voice, { rate: `${rate}%`, pitch: `${pitch}Hz` });
    const bytes = tts.toBuffer();
    if (!bytes || !bytes.length) return json(502, { error: '没有生成音频' });
    return {
      statusCode: 200,
      headers: {
        ...CORS,
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=86400',
      },
      body: bytes.toString('base64'),
      isBase64Encoded: true,
    };
  } catch (err) {
    console.error('tts error:', err?.message || err);
    return json(502, { error: '语音服务暂时不可用' });
  }
};
