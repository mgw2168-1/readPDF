import { EdgeTTS } from '@andresaya/edge-tts';
const tts = new EdgeTTS();
try {
  await tts.synthesize('夜色渐深，窗外的风轻轻掠过树梢。这是一段来自 JavaScript 语音库的测试。', 'zh-CN-XiaoxiaoNeural', { rate: '-8%', pitch: '-2Hz' });
  await tts.toFile('/tmp/js_tts_test');
  console.log('ok', (await import('fs')).statSync('/tmp/js_tts_test.mp3').size);
} catch (e) {
  console.log('ERR', e?.message, e?.stack?.split('\n').slice(0,3).join('\n'));
}
