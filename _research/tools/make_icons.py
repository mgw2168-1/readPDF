from PIL import Image, ImageDraw, ImageFont
import math, os
W = 512
img = Image.new('RGB', (W, W), '#8a4a2a')
px = img.load()
# diagonal gradient
c1 = (166, 97, 57); c2 = (109, 55, 31)
for y in range(W):
    for x in range(0, W, 2):
        t = min(1, max(0, (x * 0.7 + y) / (W * 1.7)))
        r = int(c1[0] * (1 - t) + c2[0] * t)
        g = int(c1[1] * (1 - t) + c2[1] * t)
        b = int(c1[2] * (1 - t) + c2[2] * t)
        px[x, y] = (r, g, b)
        if x + 1 < W: px[x + 1, y] = (r, g, b)
d = ImageDraw.Draw(img, 'RGBA')
# soft glow
d.ellipse((-120, -150, 420, 390), fill=(255, 235, 205, 26))
# subtle rounded inner border
d.rounded_rectangle((36, 36, W-36, W-36), radius=96, outline=(255, 243, 226, 40), width=2)
font = None
for path in ['/System/Library/Fonts/PingFang.ttc', '/System/Library/Fonts/Supplemental/Songti.ttc', '/System/Library/Fonts/STHeiti Medium.ttc']:
    if os.path.exists(path):
        try:
            font = ImageFont.truetype(path, 268, index=1)
            break
        except Exception:
            try:
                font = ImageFont.truetype(path, 268)
                break
            except Exception:
                pass
if font is None:
    raise SystemExit('no cjk font')
text = '听'
bbox = d.textbbox((0, 0), text, font=font)
tw, th = bbox[2]-bbox[0], bbox[3]-bbox[1]
tx = (W - tw)/2 - bbox[0]
ty = (W - th)/2 - bbox[1] - 14
d.text((tx, ty), text, font=font, fill=(251, 244, 231, 245))
# sound waves bottom right
cx, cy = 352, 380
for i, r in enumerate([34, 62, 90]):
    d.arc((cx-r, cy-r, cx+r, cy+r), start=-52, end=52, fill=(251, 244, 231, 110 - i*24), width=10)
img.save('app/icon-512.png')
img.resize((192, 192), Image.LANCZOS).save('app/icon-192.png')
img.resize((180, 180), Image.LANCZOS).save('app/apple-touch-icon.png')
print('icons ok')
