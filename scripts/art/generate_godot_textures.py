#!/usr/bin/env python3
"""
Generate crisp 32x32 / 64x64 pixel-art textures for Godot 4.7 3D surfaces.
Saves under godot/assets/textures/ for nearest-neighbor sampling in 3D materials.
"""

from __future__ import annotations

import os
import random
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "godot", "assets", "textures")
os.makedirs(OUT, exist_ok=True)


def rgb(h: str) -> tuple[int, int, int, int]:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)


def shade(c: tuple[int, int, int, int], f: float) -> tuple[int, int, int, int]:
    r, g, b, a = c
    return (max(0, min(255, int(r * f))), max(0, min(255, int(g * f))), max(0, min(255, int(b * f))), a)


def make_wood_floor() -> None:
    rng = random.Random(10)
    img = Image.new("RGBA", (64, 64))
    d = ImageDraw.Draw(img)
    base = rgb("#9C6B44")
    for row in range(8):
        y = row * 8
        c = shade(base, rng.uniform(0.92, 1.08))
        d.rectangle([0, y, 63, y + 7], fill=c)
        d.line([0, y + 7, 63, y + 7], fill=shade(c, 0.72))
        seam = ((row * 23) + 11) % 64
        d.line([seam, y, seam, y + 6], fill=shade(c, 0.78))
    img.save(os.path.join(OUT, "wood_floor.png"))


def make_parquet_floor() -> None:
    rng = random.Random(15)
    img = Image.new("RGBA", (64, 64))
    d = ImageDraw.Draw(img)
    base = rgb("#7A4E33")
    for r in range(4):
        for c in range(4):
            col = shade(base, rng.uniform(0.90, 1.10))
            x0, y0 = c * 16, r * 16
            d.rectangle([x0, y0, x0 + 15, y0 + 15], fill=col, outline=shade(base, 0.68))
    img.save(os.path.join(OUT, "parquet_floor.png"))


def make_marble_checker() -> None:
    rng = random.Random(18)
    img = Image.new("RGBA", (64, 64))
    d = ImageDraw.Draw(img)
    light, dark = rgb("#EAE5F0"), rgb("#3B3550")
    for r in range(2):
        for c in range(2):
            col = light if (r + c) % 2 == 0 else dark
            x0, y0 = c * 32, r * 32
            d.rectangle([x0, y0, x0 + 31, y0 + 31], fill=col)
            for _ in range(12):
                vx, vy = x0 + rng.randrange(28), y0 + rng.randrange(28)
                d.line([vx, vy, vx + 3, vy + 1], fill=shade(col, 0.92 if col == light else 1.25))
    img.save(os.path.join(OUT, "marble_checker.png"))


def make_terracotta_tile() -> None:
    rng = random.Random(22)
    img = Image.new("RGBA", (64, 64), rgb("#6E3D28"))
    d = ImageDraw.Draw(img)
    base = rgb("#B4643F")
    for r in range(4):
        for c in range(4):
            col = shade(base, rng.uniform(0.92, 1.08))
            d.rectangle([c * 16 + 1, r * 16 + 1, c * 16 + 14, r * 16 + 14], fill=col)
    img.save(os.path.join(OUT, "terracotta_tile.png"))


def make_carpet_sage() -> None:
    rng = random.Random(26)
    img = Image.new("RGBA", (64, 64), rgb("#2F5A45"))
    d = ImageDraw.Draw(img)
    for _ in range(200):
        d.point([rng.randrange(64), rng.randrange(64)], fill=shade(rgb("#2F5A45"), rng.uniform(0.9, 1.12)))
    for y in (16, 48):
        for x in (16, 48):
            d.rectangle([x - 1, y - 1, x + 1, y + 1], fill=rgb("#8EC8A4"))
    img.save(os.path.join(OUT, "carpet_sage.png"))


def make_stone_wall() -> None:
    rng = random.Random(20)
    img = Image.new("RGBA", (64, 64))
    d = ImageDraw.Draw(img)
    # Neoclassical ivory/champagne paneling with aged gold chair rail & walnut dado
    upper = rgb("#EDE3D2")
    d.rectangle([0, 0, 63, 41], fill=upper)
    # Subtle classical plaster panel molding
    d.rectangle([6, 6, 57, 36], outline=rgb("#D2C3AB"), width=1)
    d.rectangle([8, 8, 55, 34], outline=rgb("#F7EFE2"), width=1)
    for _ in range(70):
        d.point([rng.randrange(64), rng.randrange(42)], fill=shade(upper, rng.uniform(0.96, 1.03)))
    d.rectangle([0, 42, 63, 44], fill=rgb("#C9A227"))  # aged gold chair rail
    d.rectangle([0, 45, 63, 61], fill=rgb("#D9CCB8"))  # ivory dado wainscot
    d.rectangle([6, 48, 57, 58], outline=rgb("#B9A88F"), width=1)
    d.rectangle([0, 62, 63, 63], fill=rgb("#6E543E"))  # walnut baseboard
    img.save(os.path.join(OUT, "wall_interior.png"))


def make_marble_cream() -> None:
    rng = random.Random(51)
    img = Image.new("RGBA", (64, 64), rgb("#EDE4D3"))
    d = ImageDraw.Draw(img)
    for r in range(2):
        for c in range(2):
            x0, y0 = c * 32, r * 32
            col = shade(rgb("#F2EAE0"), rng.uniform(0.96, 1.03))
            d.rectangle([x0, y0, x0 + 30, y0 + 30], fill=col)
            d.line([x0, y0 + 31, x0 + 31, y0 + 31], fill=rgb("#CBBBA3"))
            d.line([x0 + 31, y0, x0 + 31, y0 + 31], fill=rgb("#CBBBA3"))
            for _ in range(8):
                vx, vy = x0 + rng.randrange(24), y0 + rng.randrange(24)
                d.line([vx, vy, vx + 5, vy + 2], fill=rgb("#DFD2BE"))
    img.save(os.path.join(OUT, "marble_cream.png"))


def make_marble_medallion() -> None:
    img = Image.new("RGBA", (128, 128), rgb("#EFE6D5"))
    d = ImageDraw.Draw(img)
    d.ellipse([6, 6, 121, 121], fill=rgb("#D8C39E"), outline=rgb("#B8913B"), width=3)
    d.ellipse([16, 16, 111, 111], fill=rgb("#6E1B30"), outline=rgb("#D4AF37"), width=2)
    d.ellipse([30, 30, 97, 97], fill=rgb("#F5EFE2"), outline=rgb("#B8913B"), width=2)
    d.ellipse([48, 48, 79, 79], fill=rgb("#1F4E5F"), outline=rgb("#D4AF37"), width=2)
    # Cardinal gold rays
    d.line([64, 10, 64, 117], fill=rgb("#D4AF37"), width=2)
    d.line([10, 64, 117, 64], fill=rgb("#D4AF37"), width=2)
    img.save(os.path.join(OUT, "marble_medallion.png"))


def make_walnut_parquet() -> None:
    rng = random.Random(62)
    img = Image.new("RGBA", (64, 64), rgb("#3E2517"))
    d = ImageDraw.Draw(img)
    base = rgb("#5C3724")
    for r in range(4):
        for c in range(4):
            x0, y0 = c * 16, r * 16
            col = shade(base, rng.uniform(0.88, 1.12))
            d.rectangle([x0 + 1, y0 + 1, x0 + 14, y0 + 14], fill=col)
            d.rectangle([x0 + 3, y0 + 3, x0 + 12, y0 + 12], outline=shade(col, 0.80))
    img.save(os.path.join(OUT, "walnut_parquet.png"))


def make_rug_burgundy() -> None:
    img = Image.new("RGBA", (64, 64), rgb("#5F1627"))
    d = ImageDraw.Draw(img)
    d.rectangle([3, 3, 60, 60], outline=rgb("#D4AF37"), width=2)
    d.rectangle([7, 7, 56, 56], fill=rgb("#7D1E35"), outline=rgb("#B8913B"), width=1)
    d.ellipse([18, 18, 45, 45], fill=rgb("#5F1627"), outline=rgb("#D4AF37"), width=2)
    d.ellipse([27, 27, 36, 36], fill=rgb("#D4AF37"))
    img.save(os.path.join(OUT, "rug_burgundy.png"))


def make_rug_emerald() -> None:
    img = Image.new("RGBA", (64, 64), rgb("#184535"))
    d = ImageDraw.Draw(img)
    d.rectangle([3, 3, 60, 60], outline=rgb("#D4AF37"), width=2)
    d.rectangle([7, 7, 56, 56], fill=rgb("#225E48"), outline=rgb("#E6D2A2"), width=1)
    d.ellipse([19, 19, 44, 44], fill=rgb("#184535"), outline=rgb("#D4AF37"), width=2)
    img.save(os.path.join(OUT, "rug_emerald.png"))


def make_wall_library_wood() -> None:
    rng = random.Random(77)
    img = Image.new("RGBA", (64, 64), rgb("#4A2B1B"))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 63, 41], fill=rgb("#5E3823"))
    d.rectangle([5, 5, 58, 36], outline=rgb("#3B2113"), width=2)
    d.rectangle([0, 42, 63, 44], fill=rgb("#C9A227"))
    d.rectangle([0, 45, 63, 63], fill=rgb("#3B2113"))
    for _ in range(50):
        d.point([rng.randrange(64), rng.randrange(42)], fill=shade(rgb("#5E3823"), rng.uniform(0.92, 1.08)))
    img.save(os.path.join(OUT, "wall_library_wood.png"))


def make_water_glow() -> None:
    rng = random.Random(88)
    img = Image.new("RGBA", (32, 32), rgb("#2E8BC0"))
    for _ in range(110):
        x, y = rng.randrange(32), rng.randrange(32)
        img.putpixel((x, y), shade(rgb("#76D7EA"), rng.uniform(0.85, 1.15)))
    img.save(os.path.join(OUT, "water_glow.png"))


def make_stone_exterior() -> None:
    rng = random.Random(35)
    img = Image.new("RGBA", (64, 64), rgb("#9E9384"))
    d = ImageDraw.Draw(img)
    base = rgb("#C8BEB0")
    for r in range(4):
        off = 8 if r % 2 else 0
        for c in range(-1, 4):
            col = shade(base, rng.uniform(0.93, 1.07))
            d.rectangle([c * 16 + off + 1, r * 16 + 1, c * 16 + off + 14, r * 16 + 14], fill=col)
    img.save(os.path.join(OUT, "stone_exterior.png"))


def make_rug() -> None:
    img = Image.new("RGBA", (64, 64), rgb("#7A1F3D"))
    d = ImageDraw.Draw(img)
    d.rectangle([4, 4, 59, 59], outline=rgb("#C9A227"), width=2)
    d.rectangle([8, 8, 55, 55], fill=rgb("#9C2C52"))
    d.ellipse([20, 20, 43, 43], outline=rgb("#C9A227"), width=2)
    img.save(os.path.join(OUT, "rug_crimson.png"))


def make_grass() -> None:
    rng = random.Random(30)
    img = Image.new("RGBA", (32, 32), rgb("#4A843B"))
    for _ in range(180):
        x, y = rng.randrange(32), rng.randrange(32)
        img.putpixel((x, y), shade(rgb("#4A843B"), rng.uniform(0.86, 1.16)))
    img.save(os.path.join(OUT, "grass.png"))


def make_cobble() -> None:
    rng = random.Random(40)
    img = Image.new("RGBA", (32, 32), rgb("#7E7568"))
    d = ImageDraw.Draw(img)
    for r in range(4):
        off = 4 if r % 2 else 0
        for c in range(-1, 5):
            col = shade(rgb("#B8AE9C"), rng.uniform(0.9, 1.1))
            d.rectangle([c * 8 + off + 1, r * 8 + 1, c * 8 + off + 6, r * 8 + 6], fill=col)
    img.save(os.path.join(OUT, "cobble.png"))


if __name__ == "__main__":
    make_wood_floor()
    make_parquet_floor()
    make_marble_checker()
    make_terracotta_tile()
    make_carpet_sage()
    make_stone_wall()
    make_stone_exterior()
    make_rug()
    make_grass()
    make_cobble()
    make_marble_cream()
    make_marble_medallion()
    make_walnut_parquet()
    make_rug_burgundy()
    make_rug_emerald()
    make_wall_library_wood()
    make_water_glow()
    print("All 17 Godot pixel-art textures generated.")
