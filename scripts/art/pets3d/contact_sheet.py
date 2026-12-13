"""Joins preview renders into one labelled sheet: contact_sheet.py out.png cols img1 img2 ..."""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

out, cols, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f).convert("RGB") for f in files]
w, h = ims[0].size
rows = (len(ims) + cols - 1) // cols
sheet = Image.new("RGB", (w * cols, (h + 18) * rows), (40, 40, 44))
d = ImageDraw.Draw(sheet)
for i, (f, im) in enumerate(zip(files, ims)):
    x, y = (i % cols) * w, (i // cols) * (h + 18)
    sheet.paste(im.resize((w, h)), (x, y + 18))
    d.text((x + 4, y + 3), Path(f).stem, fill=(235, 235, 235))
sheet.save(out)
print("SHEET", out, sheet.size)
