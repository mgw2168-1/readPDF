#!/usr/bin/env python3
"""本地神经网络语音服务(开发/局域网测试用)。
把文字交给微软 Edge 神经网络语音,返回 MP3。仅监听局域网。
"""
import asyncio
import hashlib
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

import edge_tts

PORT = int(os.environ.get('TTS_PORT', '8125'))
CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'tts_cache')
os.makedirs(CACHE_DIR, exist_ok=True)

VOICES = {
    'zh-CN-XiaoxiaoNeural': '晓晓 · 温暖女声',
    'zh-CN-XiaoyiNeural': '晓伊 · 轻快女声',
    'zh-CN-YunxiNeural': '云希 · 温和男声',
    'zh-CN-YunjianNeural': '云健 · 沉稳男声',
    'zh-CN-YunyangNeural': '云扬 · 新闻男声',
}
DEFAULT_VOICE = 'zh-CN-XiaoxiaoNeural'
SEM = threading.Semaphore(4)


async def synthesize(text: str, voice: str, rate: int, pitch: int) -> bytes:
    comm = edge_tts.Communicate(
        text,
        voice,
        rate=f'{rate:+d}%',
        pitch=f'{pitch:+d}Hz',
        boundary='SentenceBoundary',
    )
    buf = bytearray()
    async for chunk in comm.stream():
        if chunk.get('type') == 'audio':
            buf.extend(chunk['data'])
    return bytes(buf)


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    server_version = 'TingYeTTS/1.0'

    def log_message(self, fmt, *args):
        sys.stdout.write('%s - %s\n' % (self.log_date_time_string(), fmt % args))
        sys.stdout.flush()

    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Max-Age', '86400')

    def _json(self, code, obj):
        import json
        data = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self._cors()
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        if u.path in ('/health', '/'):
            return self._json(200, {'ok': True, 'voices': list(VOICES)})
        if u.path != '/tts':
            return self._json(404, {'error': 'not found'})

        q = parse_qs(u.query)
        text = (q.get('text') or [''])[0].strip()
        voice = (q.get('voice') or [DEFAULT_VOICE])[0]
        try:
            rate = int((q.get('rate') or ['-8'])[0])
        except ValueError:
            rate = -8
        try:
            pitch = int((q.get('pitch') or ['-2'])[0])
        except ValueError:
            pitch = -2
        rate = max(-50, min(50, rate))
        pitch = max(-20, min(20, pitch))

        if not text:
            return self._json(400, {'error': 'empty text'})
        if len(text) > 600:
            text = text[:600]
        if voice not in VOICES:
            voice = DEFAULT_VOICE

        key = hashlib.sha1(f'{voice}|{rate}|{pitch}|{text}'.encode('utf-8')).hexdigest()
        path = os.path.join(CACHE_DIR, key + '.mp3')
        if os.path.exists(path):
            with open(path, 'rb') as f:
                data = f.read()
        else:
            try:
                with SEM:
                    data = asyncio.run(synthesize(text, voice, rate, pitch))
            except Exception as e:  # noqa: BLE001
                sys.stderr.write('synth error: %r\n' % (e,))
                return self._json(502, {'error': '语音服务暂时不可用'})
            if not data:
                return self._json(502, {'error': '没有生成音频'})
            tmp = path + '.part'
            with open(tmp, 'wb') as f:
                f.write(data)
            os.replace(tmp, path)

        self.send_response(200)
        self.send_header('Content-Type', 'audio/mpeg')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'public, max-age=86400')
        self._cors()
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass


if __name__ == '__main__':
    print(f'TTS server listening on http://0.0.0.0:{PORT}', flush=True)
    ThreadingHTTPServer(('0.0.0.0', PORT), Handler).serve_forever()
