"""Regenerates godot/assets/textures/grass_warm.png from grass.png (VIS-AFK-01).

Textures are local assets (*.png is git-ignored), so this recolor is kept as a
script: a warmer spring green instead of the raw neon green of grass.png.
Run: python scripts/art/make_grass_warm.py
"""
from pathlib import Path

from PIL import Image

TEX = Path(__file__).resolve().parents[2] / "godot" / "assets" / "textures"

im = Image.open(TEX / "grass.png").convert("RGB")
r, g, b = im.split()
r = r.point(lambda v: min(255, int(v * 1.22 + 8)))
g = g.point(lambda v: min(255, int(v * 0.95 + 6)))
b = b.point(lambda v: int(v * 0.92 + 4))
Image.merge("RGB", (r, g, b)).save(TEX / "grass_warm.png")
print("wrote", TEX / "grass_warm.png")
