"""Generates the AI MANSION app icon (build-resources/icon.ico + icon.png).
Original artwork drawn procedurally: a gabled mansion silhouette with lit windows."""
from PIL import Image, ImageDraw, ImageFilter
import os, sys

S = 1024
root = os.path.join(os.path.dirname(__file__), '..', '..')
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# background: rounded square with vertical gradient
bg = Image.new('RGBA', (S, S))
bd = ImageDraw.Draw(bg)
for y in range(S):
    t = y / S
    r = int(32 + (14 - 32) * t); g = int(20 + (12 - 20) * t); b = int(64 + (34 - 64) * t)
    bd.line([(0, y), (S, y)], fill=(r, g, b, 255))
mask = Image.new('L', (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([24, 24, S - 24, S - 24], radius=200, fill=255)
img.paste(bg, (0, 0), mask)

# moon glow
glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
ImageDraw.Draw(glow).ellipse([640, 150, 860, 370], fill=(255, 217, 61, 140))
glow = glow.filter(ImageFilter.GaussianBlur(40))
img = Image.alpha_composite(img, glow)
d = ImageDraw.Draw(img)
d.ellipse([680, 190, 820, 330], fill=(255, 236, 170, 255))

gold = (232, 190, 92, 255)
dark = (24, 16, 44, 255)
# main body
d.rectangle([250, 500, 774, 820], fill=gold)
# central gable + tower
d.polygon([(220, 510), (512, 300), (804, 510)], fill=gold)
d.rectangle([452, 230, 572, 420], fill=gold)
d.polygon([(436, 240), (512, 150), (588, 240)], fill=gold)
# side wings
d.rectangle([170, 600, 260, 820], fill=gold)
d.rectangle([764, 600, 854, 820], fill=gold)
d.polygon([(160, 610), (215, 545), (270, 610)], fill=gold)
d.polygon([(754, 610), (809, 545), (864, 610)], fill=gold)
# ground
d.rectangle([140, 820, 884, 850], fill=(200, 150, 70, 255))

lit = (255, 107, 157, 255)
win = (255, 240, 200, 255)
for x in (300, 400, 584, 684):
    d.rounded_rectangle([x, 560, x + 50, 640], radius=10, fill=win)
    d.rounded_rectangle([x, 680, x + 50, 760], radius=10, fill=dark if x in (400, 684) else win)
d.rounded_rectangle([487, 280, 537, 350], radius=12, fill=lit)
# door
d.rounded_rectangle([462, 690, 562, 820], radius=40, fill=dark)
d.ellipse([532, 750, 546, 764], fill=gold)

out_png = os.path.join(root, 'build-resources', 'icon.png')
img.resize((512, 512), Image.LANCZOS).save(out_png)
img.save(os.path.join(root, 'build-resources', 'icon.ico'),
         sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
os.makedirs(os.path.join(root, 'public', 'assets'), exist_ok=True)
img.resize((256, 256), Image.LANCZOS).save(os.path.join(root, 'public', 'assets', 'icon.png'))
print('icon written')
