"""Labels, frame and compass of the world map, version 2.
Usage: legendas_v2.py <render.png> <log with LBL lines> <out.jpg>"""
import sys, re, math
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance
src, log, out = sys.argv[1:4]
P = {m[0]: (float(m[1]), float(m[2])) for m in re.findall(r'LBL (\w+) \(([-\d.]+), ([-\d.]+)\)', open(log).read())}
im = ImageEnhance.Contrast(Image.open(src).convert('RGB')).enhance(1.05)
W, H = im.size
F = 'C:/Windows/Fonts/'
f = lambda n, s: ImageFont.truetype(F + n, s)
ink, brown, gold, par = (62, 38, 20), (104, 70, 38), (150, 100, 48), (248, 233, 200)
sh = Image.new('RGBA', im.size, (0, 0, 0, 0)); ds = ImageDraw.Draw(sh)
ov = Image.new('RGBA', im.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
def tag(key, title, sub, cx, cy):
    """cx, cy: centre of the label, in 1600 x 1000 units."""
    x, y = P[key]; cx *= 2; cy *= 2
    ft, fs = f('georgiab.ttf', 45), f('georgiai.ttf', 29)
    w = max(d.textlength(title, ft), d.textlength(sub, fs)) + 64; h = 108
    b = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
    d.line([(x, y), (cx, cy)], fill=ink + (255,), width=11); d.line([(x, y), (cx, cy)], fill=par + (255,), width=6)
    d.ellipse([x - 14, y - 14, x + 14, y + 14], fill=par + (255,), outline=ink + (255,), width=4)
    ds.rounded_rectangle([b[0] + 4, b[1] + 10, b[2] + 4, b[3] + 12], 24, fill=(10, 20, 5, 150))
    d.rounded_rectangle(b, 24, fill=par + (255,), outline=gold + (255,), width=6)
    d.text((cx, cy - 21), title, ink, ft, anchor='mm'); d.text((cx, cy + 27), sub, brown, fs, anchor='mm')
tag('mirante', 'Mirante', 'no alto da colina', 345, 92)
tag('casa', 'Mansão', 'sede principal', 245, 205)
tag('jardins', 'Jardins', 'área de convivência', 128, 425)
tag('entrada', 'Entrada', 'acesso principal', 215, 690)
tag('cachoeira', 'Cachoeira', 'em cascata, dividida em duas', 1390, 110)
tag('rio', 'Rio', 'separa os dois setores', 850, 250)
tag('ponte', 'Ponte de Pedra', 'liga a mansão ao escritório', 1010, 480)
tag('sede', 'Escritório', 'centro de operações', 1455, 430)
tag('quiosque', 'Quiosque', 'à beira do lago', 1165, 830)
tag('lago', 'Lago e Píer', 'lazer e contemplação', 660, 880)
im = Image.alpha_composite(im.convert('RGBA'), sh.filter(ImageFilter.GaussianBlur(7)))
im = Image.alpha_composite(im, ov).convert('RGB')
# Frame with notched corners.
S2 = Image.new('L', im.size, 0); q = ImageDraw.Draw(S2)
def notched(dr, m, r, **k):
    pts = []
    for cx, cy, a0 in ((m, m, 90), (W - m, m, 180), (W - m, H - m, 270), (m, H - m, 360)):
        for i in range(13):
            a = math.radians(a0 - i * 7.5)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts
q.polygon(notched(q, 48, 58), fill=255)
im = Image.composite(im, Image.new('RGB', im.size, (246, 231, 200)), S2); d = ImageDraw.Draw(im)
for m, r, c, w in ((48, 58, ink, 8), (32, 54, gold, 5), (16, 50, ink, 3)):
    p = notched(d, m, r); d.line(p + [p[0], p[1]], fill=c, width=w, joint='curve')
# Title with a small drawing of the house.
t, s = 'Nosso Mundo', 'AI Mansion · Mapa Principal (v2)'
ft, fs = f('georgiab.ttf', 84), f('georgiai.ttf', 37)
tw = max(d.textlength(t, ft), d.textlength(s, fs)); x0, y0, w, h = 110, H - 300, tw + 290, 190
d.rounded_rectangle([x0, y0, x0 + w, y0 + h], 34, fill=par, outline=gold, width=8)
d.rounded_rectangle([x0 + 14, y0 + 14, x0 + w - 14, y0 + h - 14], 24, outline=(196, 156, 98), width=2)
hx, hy = x0 + 122, y0 + 150
def poly(*p): d.polygon([(hx + a, hy - b) for a, b in p], fill=ink)
poly((-72, 0), (72, 0), (72, 52), (-72, 52)); poly((-84, 50), (-52, 84), (-20, 50)); poly((20, 50), (52, 84), (84, 50))
poly((-28, 0), (28, 0), (28, 78), (-28, 78)); poly((-38, 76), (0, 118), (38, 76))
for a in (-60, -42, 42, 60):
    d.rectangle([hx + a - 5, hy - 38, hx + a + 5, hy - 18], fill=par)
d.rectangle([hx - 9, hy - 30, hx + 9, hy], fill=par); d.ellipse([hx - 9, hy - 82, hx + 9, hy - 64], fill=par)
d.text((x0 + 230 + tw / 2, y0 + 72), t, ink, ft, anchor='mm'); d.text((x0 + 230 + tw / 2, y0 + 142), s, brown, fs, anchor='mm')
# Compass, turned like the camera (yaw 24, pitch 48).
cx, cy, R = W - 250, H - 250, 104
d.ellipse([cx - R - 34, cy - R - 34, cx + R + 34, cy + R + 34], fill=par, outline=gold, width=8)
d.ellipse([cx - R - 20, cy - R - 20, cx + R + 20, cy + R + 20], outline=(196, 156, 98), width=2)
y, k = math.radians(24), math.sin(math.radians(48))
def pr(a):
    X, Z = math.sin(a), -math.cos(a)
    return X * math.cos(y) - Z * math.sin(y), (X * math.sin(y) + Z * math.cos(y)) * k
for i, n in enumerate('NLSO'):
    a = math.pi / 2 * i; u, v = pr(a), pr(a + math.pi / 2)
    tip = (cx + u[0] * R * .74, cy + u[1] * R * .74)
    for sg, c in ((1, (160, 44, 34) if n == 'N' else ink), (-1, (205, 105, 85) if n == 'N' else (172, 138, 96))):
        d.polygon([tip, (cx, cy), (cx + v[0] * 19 * sg, cy + v[1] * 19 * sg)], fill=c)
    d.text((cx + u[0] * R * 1.0, cy + u[1] * R * 1.0), n, ink, f('georgiab.ttf', 34), anchor='mm')
im.save(out, quality=92)
