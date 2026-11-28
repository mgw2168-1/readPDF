#!/usr/bin/env python3
import asyncio
import os
import ssl
import time
import uuid
from xml.sax.saxutils import escape

import aiohttp
import certifi
from edge_tts.constants import WSS_URL, SEC_MS_GEC_VERSION, WSS_HEADERS
from edge_tts.drm import DRM

SSL_CTX = ssl.create_default_context(cafile=certifi.where())
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ssml_samples')
os.makedirs(OUT, exist_ok=True)
TEXT = '夜色渐深,窗外的风轻轻掠过树梢。屋子里只亮着一盏旧台灯,灯罩的边缘泛出温润的黄色。'


def dts():
    return time.strftime('%a %b %d %Y %H:%M:%S GMT+0000 (Coordinated Universal Time)', time.gmtime())


def build(inner, ns='https://www.w3.org/2001/mstts', voice='zh-CN-XiaoxiaoNeural', lang='zh-CN'):
    return (f"<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' "
            f"xmlns:mstts='{ns}' xml:lang='{lang}'><voice name='{voice}'>{inner}</voice></speak>")


async def synth(name, ssml):
    url = (f'{WSS_URL}&ConnectionId={uuid.uuid4().hex}&Sec-MS-GEC={DRM.generate_sec_ms_gec()}'
           f'&Sec-MS-GEC-Version={SEC_MS_GEC_VERSION}')
    headers = DRM.headers_with_muid(WSS_HEADERS)
    audio = bytearray()
    texts = []
    async with aiohttp.ClientSession() as session:
        try:
            async with session.ws_connect(url, headers=headers, compress=15, timeout=30, ssl=SSL_CTX) as ws:
                await ws.send_str(f'X-Timestamp:{dts()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n'
                                  '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"true"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n')
                await ws.send_str(f'X-RequestId:{uuid.uuid4().hex}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:{dts()}Z\r\nPath:ssml\r\n\r\n' + ssml)
                async for msg in ws:
                    if msg.type == aiohttp.WSMsgType.TEXT:
                        path = ''
                        for line in msg.data.split('\r\n'):
                            if line.startswith('Path:'):
                                path = line[5:]
                        texts.append(path)
                        if path == 'turn.end':
                            break
                    elif msg.type == aiohttp.WSMsgType.BINARY:
                        head_len = int.from_bytes(msg.data[:2], 'big')
                        hlen = 2 + head_len
                        head = msg.data[2:hlen].decode('utf-8', 'ignore')
                        if 'Path:audio' in head:
                            audio.extend(msg.data[hlen:])
        except Exception as e:
            print(f'{name:30s} ERROR {e!r}')
            return
    data = bytes(audio)
    if data:
        with open(os.path.join(OUT, name + '.mp3'), 'wb') as f:
            f.write(data)
    print(f'{name:30s} bytes={len(data):7d} msgs={",".join(texts)}')


async def main():
    t = escape(TEXT)
    cases = {
        'p_prosody': build(f"<prosody rate='-10%' pitch='-2Hz'>{t}</prosody>"),
        'p_style_https': build(f"<mstts:express-as style='gentle' styledegree='1.2'><prosody rate='-10%'>{t}</prosody></mstts:express-as>"),
        'p_style_http': build(f"<mstts:express-as style='gentle' styledegree='1.2'><prosody rate='-10%'>{t}</prosody></mstts:express-as>", ns='http://www.w3.org/2001/mstts'),
        'p_break': build(f"<prosody rate='-10%'>{t.replace('。','。<break time='+chr(34)+'600ms'+chr(34)+'/>')}</prosody>"),
        'p_break_strength': build(f"<prosody rate='-10%'>{t.replace('。','。<break strength='+chr(34)+'medium'+chr(34)+'/>')}</prosody>"),
        'p_silence': build(f"<prosody rate='-10%'>{t}</prosody>"),
        'p_multilingual': build(f"<prosody rate='-10%'>{t}</prosody>", voice='zh-CN-XiaoxiaoMultilingualNeural'),
        'p_hd': build(f"<prosody rate='-10%'>{t}</prosody>", voice='zh-CN-Xiaoxiao:DragonHDLatestNeural'),
        'p_yunxi_style': build(f"<mstts:express-as style='chat'><prosody rate='-10%'>{t}</prosody></mstts:express-as>", voice='zh-CN-YunxiNeural'),
        'p_sad': build(f"<mstts:express-as style='sad'><prosody rate='-10%'>{t}</prosody></mstts:express-as>"),
    }
    for n, s in cases.items():
        await synth(n, s)
        await asyncio.sleep(0.4)


asyncio.run(main())
