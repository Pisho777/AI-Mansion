#!/usr/bin/env python3
"""
AI MANSION - Visual Novel portrait post-processing (VMVP-009).

Converts a chroma-key (#00FF00) illustration into an official VN portrait:
  * removes the green background into real alpha transparency (with despill),
  * fits the character into the 2:3 reference canvas (default 1024x1536),
  * keeps the feet/bottom anchored and a top safe margin,
  * writes a transparent PNG.

Usage:
  python scripts/art/process_portrait.py <input.(jpg|png)> <output.png> [--size 1024x1536]
"""

from __future__ import annotations

import os
import sys

from PIL import Image


def chroma_key(img: Image.Image) -> Image.Image:
    img = img.convert("RGBA")
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b, _ = px[x, y]
            # greenness: how much green dominates the other channels
            dom = g - max(r, b)
            if dom > 70 and g > 120:
                px[x, y] = (0, 0, 0, 0)
            elif dom > 25:
                # soft edge: partial alpha + despill
                a = max(0, min(255, int(255 * (1 - (dom - 25) / 45))))
                g2 = max(r, b)
                px[x, y] = (r, g2, b, a)
            elif dom > 0:
                px[x, y] = (r, max(r, b) + dom // 3, b, 255)
    return img


def fit_canvas(img: Image.Image, size: tuple[int, int], top_margin: float = 0.03) -> Image.Image:
    bbox = img.getbbox()
    if bbox:
        img = img.crop(bbox)
    tw, th = size
    max_h = int(th * (1 - top_margin))
    scale = min(tw * 0.96 / img.width, max_h / img.height)
    nw, nh = max(1, int(img.width * scale)), max(1, int(img.height * scale))
    img = img.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new("RGBA", size, (0, 0, 0, 0))
    canvas.alpha_composite(img, ((tw - nw) // 2, th - nh))
    return canvas


def main() -> None:
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    src, dst = sys.argv[1], sys.argv[2]
    size = (1024, 1536)
    if "--size" in sys.argv:
        w, h = sys.argv[sys.argv.index("--size") + 1].lower().split("x")
        size = (int(w), int(h))
    img = Image.open(src)
    keyed = chroma_key(img)
    out = fit_canvas(keyed, size)
    os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
    out.save(dst, optimize=True)
    alpha = out.getchannel("A")
    transparent = sum(1 for a in alpha.getdata() if a == 0) / (size[0] * size[1])
    print(f"wrote {dst} {out.size} transparent={transparent:.1%}")


if __name__ == "__main__":
    main()
