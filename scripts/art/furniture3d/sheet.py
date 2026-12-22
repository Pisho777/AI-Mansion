"""Contact sheet: python sheet.py <out.png> <columns> <a.png> [b.png ...]"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

out, cols, files = sys.argv[1], int(sys.argv[2]), [Path(f) for f in sys.argv[3:]]
S = 420
rows = -(-len(files) // cols)
sheet = Image.new("RGB", (cols * S, rows * (S + 22)), "white")
d = ImageDraw.Draw(sheet)
for i, f in enumerate(files):
    x, y = i % cols * S, i // cols * (S + 22)
    if f.exists():
        im = Image.open(f).convert("RGB")
        im.thumbnail((S, S))
        sheet.paste(im, (x, y))
    d.text((x + 6, y + S + 4), f"{f.parent.name}/{f.stem}", fill="black")
sheet.save(out)
