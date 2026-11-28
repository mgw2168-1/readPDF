#!/usr/bin/env python3
"""Probe whether the Edge Read Aloud service honors SSML styles and breaks."""
import asyncio
import hashlib
import os
import time
import uuid
from xml.sax.saxutils import escape

import ssl

import aiohttp
import certifi
import edge_tts
from edge_tts.constants import WSS_URL, SEC_MS_GEC_VERSION, WSS_HEADERS
from edge_tts.drm import DRM

SSL_CTX = ssl.create_default_context(cafile=certifi.where())

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ssml_samples')
os.makedirs(OUT, exist_ok=True)

TEXT = ('夜色渐深,窗外的风轻轻掠过树梢。屋子里只亮着一盏旧台灯,灯罩的边缘泛出温润的黄色。'
        '桌上的书翻到一半,纸页被风掀起一角,又慢慢落回去。她坐在那里,没有急着往下读,'
        '只是听了一会儿风的声音。')


def date_to_string():
    return time.strftime('%a %b %d %Y %H:%M:%S GMT+0000 (Coordinated Universal Time)', time.gmtime())


def ssml(text, voice='zh-CN-XiaoxiaoNeural', rate='-10%', pitch='-2Hz', style=None, degree='1.2',
         breaks=False):
    body = escape(text)
    if breaks:
        body = body.replace('。', '。<break time="520ms"/>').replace(';', ';<break time="360ms"/>')
    prosody = f'<prosody rate="{rate}" pitch="{pitch}" volume="+0%">{body}</prosody>'
    if style:
        inner = f'<mstts:express-as style="{style}" styledegree="{degree}">{prosody}</mstts:express-as>'
    else:
        inner = prosody
    return (
        "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' "
        "xmlns:mstts='https://www.w3.org/2001/mstts' xml:lang='zh-CN'>"
        f"<voice name='{voice}'>{inner}</voice></speak>"
    )


async def synth(name, **kw):
    connect_id = uuid.uuid4().hex
    request_id = uuid.uuid4().hex
    url = (f'{WSS_URL}&ConnectionId={connect_id}&Sec-MS-GEC={DRM.generate_sec_ms_gec()}'
           f'&Sec-MS-GEC-Version={SEC_MS_GEC_VERSION}')
    headers = DRM.headers_with_muid(WSS_HEADERS)
    audio = bytearray()
    async with aiohttp.ClientSession() as session:
        try:
            async with session.ws_connect(url, headers=headers, compress=15, timeout=30, ssl=SSL_CTX) as ws:
                await ws.send_str(
                    f'X-Timestamp:{date_to_string()}\r\n'
                    'Content-Type:application/json; charset=utf-8\r\n'
                    'Path:speech.config\r\n\r\n'
                    '{"context":{"synthesis":{"audio":{"metadataoptions":'
                    '{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"true"},'
                    '"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n'
                )
                await ws.send_str(
                    f'X-RequestId:{request_id}\r\n'
                    'Content-Type:application/ssml+xml\r\n'
                    f'X-Timestamp:{date_to_string()}Z\r\n'
                    'Path:ssml\r\n\r\n' + ssml(TEXT, **kw)
                )
                async for msg in ws:
                    if msg.type == aiohttp.WSMsgType.TEXT:
                        if 'Path:turn.end' in msg.data:
                            break
                    elif msg.type == aiohttp.WSMsgType.BINARY:
                        head_len = int.from_bytes(msg.data[:2], 'big')
                        headers_len = 2 + head_len
                        head = msg.data[2:headers_len].decode('utf-8', 'ignore')
                        if 'Path:audio' in head:
                            audio.extend(msg.data[2 + head_len:])
                    elif msg.type in (aiohttp.WSMsgType.ERROR, aiohttp.WSMsgType.CLOSED):
                        break
        except Exception as e:
            print(f'{name}: ERROR {e!r}')
            return None
    data = bytes(audio)
    path = os.path.join(OUT, name + '.mp3')
    with open(path, 'wb') as f:
        f.write(data)
    print(f'{name:28s} bytes={len(data):7d} md5={hashlib.md5(data).hexdigest()[:10]}')
    return data


async def main():
    variants = {
        '01_plain': {},
        '02_slow': {'rate': '-18%'},
        '03_gentle': {'style': 'gentle', 'degree': '1.2', 'rate': '-12%'},
        '04_gentle_strong': {'style': 'gentle', 'degree': '1.8', 'rate': '-15%'},
        '05_affectionate': {'style': 'affectionate', 'degree': '1.5', 'rate': '-12%'},
        '06_calm': {'style': 'calm', 'degree': '1.4', 'rate': '-12%'},
        '07_poetry': {'style': 'poetry-reading', 'degree': '1.3', 'rate': '-12%'},
        '08_breaks': {'breaks': True, 'rate': '-12%'},
        '09_gentle_breaks': {'style': 'gentle', 'degree': '1.4', 'breaks': True, 'rate': '-12%'},
        '10_yunxi': {'voice': 'zh-CN-YunxiNeural', 'rate': '-10%'},
    }
    for name, kw in variants.items():
        await synth(name, **kw)
        await asyncio.sleep(0.4)


if __name__ == '__main__':
    asyncio.run(main())
