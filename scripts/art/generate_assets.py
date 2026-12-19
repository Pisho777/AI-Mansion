#!/usr/bin/env python3
"""
AI MANSION - Procedural pixel-art asset generator (Visual MVP / VMVP-009).

Generates the first official, replaceable art set under public/assets/ following
docs/Arte/AI-MANSION-ART-ASSET-SPECIFICATION.md:

  characters/spritesheets/<id>.png   48x64 frames, 4 columns, 11 base rows + 6 directional rows
  environment/tilesets/*.png         40x40 tiles, 8 columns
  environment/furniture/*.png        props anchored bottom-center
  environment/decoration/*.png       garden props anchored bottom-center
  environment/animations/*.png       small FX sheets (particles, lights)
  audio/*.wav                        basic SFX and ambient loops (22.05 kHz mono 16-bit)

Every output is deterministic (fixed seeds) so re-running the script reproduces
byte-identical art. Requires only Pillow (PIL).

Usage:  python scripts/art/generate_assets.py [--only characters|tiles|props|audio]
"""

from __future__ import annotations

import math
import os
import random
import struct
import sys
import wave
from typing import Callable

from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public", "assets")

FW, FH = 48, 64
COLS = 4
BASE_ROWS = ["idle", "walk", "run", "sit", "work", "talk", "read", "rest", "sleep", "drink", "interact"]
DIR_ROWS = ["idle_down", "idle_up", "idle_side", "walk_down", "walk_up", "walk_side"]
TILE = 40

Color = tuple[int, int, int, int]


# --------------------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------------------

def rgb(h: str, a: int = 255) -> Color:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def shade(c: Color, f: float) -> Color:
    r, g, b, a = c
    if f < 1:
        return (int(r * f), int(g * f), int(b * f), a)
    t = f - 1
    return (min(255, int(r + (255 - r) * t)), min(255, int(g + (255 - g) * t)), min(255, int(b + (255 - b) * t)), a)


def ensure_dir(path: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)


def save(img: Image.Image, rel: str) -> None:
    path = os.path.join(OUT, rel)
    ensure_dir(path)
    img.save(path, optimize=True)
    print(f"  wrote {rel} ({img.width}x{img.height})")


class Pix:
    """Tiny pixel canvas wrapper with clipping."""

    def __init__(self, w: int, h: int) -> None:
        self.img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.img)
        self.w, self.h = w, h

    def rect(self, x: int, y: int, w: int, h: int, c: Color) -> None:
        if w <= 0 or h <= 0:
            return
        self.d.rectangle([x, y, x + w - 1, y + h - 1], fill=c)

    def px(self, x: int, y: int, c: Color) -> None:
        if 0 <= x < self.w and 0 <= y < self.h:
            self.img.putpixel((x, y), c)

    def ellipse(self, x: int, y: int, w: int, h: int, c: Color) -> None:
        self.d.ellipse([x, y, x + w - 1, y + h - 1], fill=c)

    def poly(self, pts: list[tuple[int, int]], c: Color) -> None:
        self.d.polygon(pts, fill=c)

    def line(self, pts: list[tuple[int, int]], c: Color, width: int = 1) -> None:
        self.d.line(pts, fill=c, width=width)


def auto_outline(img: Image.Image, color: Color) -> Image.Image:
    """Add a 1px outer outline around every opaque pixel (classic pixel-art look)."""
    w, h = img.size
    src = img.load()
    out = img.copy()
    dst = out.load()
    for y in range(h):
        for x in range(w):
            if src[x, y][3] != 0:
                continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                nx, ny = x + dx, y + dy
                if 0 <= nx < w and 0 <= ny < h and src[nx, ny][3] > 128:
                    dst[x, y] = color
                    break
    return out


# --------------------------------------------------------------------------------------
# Characters
# --------------------------------------------------------------------------------------

CHARACTERS: dict[str, dict] = {
    # The Master (player). Not an AI agent - independent identity (VMVP-003).
    "master": {
        "style": "master",
        "hair": "#2E2438",
        "skin": "#F6D7C3",
        "eyes": "#C9A227",
        "outfit": "#2A1F3D",
        "primary": "#C9A227",
        "secondary": "#5B3A8C",
        "accent": "#F2E6C9",
        "outline": "#140F1F",
    },
    # Hermes - AI maid supervisor (matches PALETTE_PRESETS.hermes + maid_classic + headband).
    "hermes": {
        "style": "maid",
        "hair": "#E8C5D8",
        "skin": "#FFE3D3",
        "eyes": "#7C5CFF",
        "outfit": "#20223A",
        "primary": "#FF6B9D",
        "secondary": "#7C5CFF",
        "accent": "#FFD93D",
        "outline": "#1A1428",
    },
}


def draw_shadow(p: Pix) -> None:
    p.ellipse(13, 57, 22, 6, (10, 8, 20, 90))


def draw_legs_front(p: Pix, c: dict, lift_l: int, lift_r: int, seated: bool, stride: int = 0) -> None:
    trousers = rgb(c["outfit"]) if c["style"] == "master" else rgb(c["skin"])
    sock = rgb("#F5F5FA") if c["style"] == "maid" else shade(rgb(c["outfit"]), 0.8)
    shoe = rgb("#2A1E2E") if c["style"] == "maid" else rgb("#1B1424")
    if seated:
        p.rect(18, 53, 5, 4, sock)
        p.rect(25, 53, 5, 4, sock)
        p.rect(18, 57, 5, 2, shoe)
        p.rect(25, 57, 5, 2, shoe)
        return
    # left leg
    p.rect(19 - stride, 49, 4, 9 - lift_l, trousers if c["style"] == "master" else sock)
    p.rect(18 - stride, 58 - lift_l, 5, 2, shoe)
    # right leg
    p.rect(25 + stride, 49, 4, 9 - lift_r, trousers if c["style"] == "master" else sock)
    p.rect(25 + stride, 58 - lift_r, 5, 2, shoe)


def draw_body_front(p: Pix, c: dict, top: int, back: bool = False) -> None:
    outfit = rgb(c["outfit"])
    hi = shade(outfit, 1.25)
    lo = shade(outfit, 0.75)
    if c["style"] == "maid":
        # bodice
        p.rect(17, top, 14, 10, outfit)
        p.rect(17, top, 2, 10, hi)
        # flared skirt
        p.poly([(15, top + 9), (32, top + 9), (35, top + 18), (12, top + 18)], outfit)
        p.rect(12, top + 17, 24, 2, lo)
        # trims
        p.rect(12, top + 16, 24, 1, rgb(c["secondary"]))
        if not back:
            # apron
            p.poly([(19, top + 4), (28, top + 4), (30, top + 17), (17, top + 17)], rgb("#F7F5FB"))
            p.rect(19, top + 4, 10, 1, rgb("#DADAE8"))
            p.rect(17, top + 16, 14, 1, rgb("#DADAE8"))
            # collar + ribbon
            p.rect(20, top, 8, 2, rgb("#F7F5FB"))
            p.rect(22, top + 1, 4, 3, rgb(c["primary"]))
            p.px(21, top + 2, rgb(c["primary"]))
            p.px(26, top + 2, rgb(c["primary"]))
        else:
            # apron bow at the back
            p.rect(20, top + 8, 8, 3, rgb("#F7F5FB"))
            p.rect(23, top + 8, 2, 3, rgb("#DADAE8"))
    else:
        # master long coat
        p.rect(16, top, 16, 16, outfit)
        p.rect(16, top, 2, 16, hi)
        p.rect(30, top, 2, 16, lo)
        p.poly([(16, top + 15), (32, top + 15), (33, top + 19), (15, top + 19)], lo)
        if not back:
            # shirt + cravat
            p.poly([(21, top), (27, top), (24, top + 7)], rgb(c["accent"]))
            p.rect(23, top + 2, 2, 3, rgb(c["secondary"]))
            # gold buttons and trims
            for i in range(3):
                p.px(22, top + 8 + i * 3, rgb(c["primary"]))
                p.px(26, top + 8 + i * 3, rgb(c["primary"]))
            p.rect(16, top + 18, 17, 1, rgb(c["primary"]))
        else:
            p.rect(23, top + 6, 2, 13, lo)
            p.rect(16, top + 18, 17, 1, rgb(c["primary"]))
        # epaulettes
        p.rect(15, top, 3, 2, rgb(c["primary"]))
        p.rect(30, top, 3, 2, rgb(c["primary"]))


def draw_arms_front(p: Pix, c: dict, top: int, l_off: int, r_off: int, l_up: bool = False, r_up: bool = False) -> None:
    sleeve = rgb(c["outfit"])
    skin = rgb(c["skin"])
    cuff = rgb("#F7F5FB") if c["style"] == "maid" else rgb(c["primary"])
    if l_up:
        p.rect(12, top - 4, 4, 9, sleeve)
        p.rect(12, top - 6, 4, 2, skin)
    else:
        p.rect(13, top + 1 + l_off, 4, 9, sleeve)
        p.rect(13, top + 9 + l_off, 4, 1, cuff)
        p.rect(13, top + 10 + l_off, 4, 2, skin)
    if r_up:
        p.rect(32, top - 4, 4, 9, sleeve)
        p.rect(32, top - 6, 4, 2, skin)
    else:
        p.rect(31, top + 1 + r_off, 4, 9, sleeve)
        p.rect(31, top + 9 + r_off, 4, 1, cuff)
        p.rect(31, top + 10 + r_off, 4, 2, skin)


def draw_head_front(p: Pix, c: dict, top: int, eyes: str = "open", mouth: str = "smile") -> None:
    hair = rgb(c["hair"])
    hair_hi = shade(hair, 1.2)
    hair_lo = shade(hair, 0.78)
    skin = rgb(c["skin"])
    if c["style"] == "maid":
        # long back hair
        p.rect(11, top + 4, 26, 26, hair_lo)
        p.rect(11, top + 28, 5, 6, hair_lo)
        p.rect(32, top + 28, 5, 6, hair_lo)
    # skull / hair volume
    p.ellipse(11, top, 26, 23, hair)
    # face
    p.ellipse(14, top + 6, 20, 17, skin)
    p.rect(15, top + 12, 18, 8, skin)
    # bangs (jagged)
    p.rect(13, top + 2, 22, 6, hair)
    for x in range(13, 35, 3):
        p.rect(x, top + 8, 2, 2 + (x % 2), hair)
    # side locks
    p.rect(12, top + 8, 3, 13 if c["style"] == "maid" else 8, hair)
    p.rect(33, top + 8, 3, 13 if c["style"] == "maid" else 8, hair)
    # highlight
    p.rect(17, top + 3, 8, 1, hair_hi)
    p.px(16, top + 4, hair_hi)
    # eyes
    ey = top + 13
    if eyes == "closed":
        p.rect(17, ey + 3, 4, 1, rgb("#3A2A3E"))
        p.rect(27, ey + 3, 4, 1, rgb("#3A2A3E"))
    else:
        for ex in (17, 27):
            p.rect(ex, ey, 4, 5, rgb("#1E1630"))
            p.rect(ex + 1, ey + 1, 2, 4, rgb(c["eyes"]))
            p.px(ex + 1, ey + 3, shade(rgb(c["eyes"]), 1.35))
            p.px(ex, ey, rgb("#FFFFFF"))
            p.px(ex + 2, ey + 1, rgb("#FFFFFF"))
    # blush
    p.rect(16, top + 19, 2, 1, (255, 138, 158, 200))
    p.rect(30, top + 19, 2, 1, (255, 138, 158, 200))
    # mouth
    if mouth == "open":
        p.rect(23, top + 19, 2, 2, rgb("#8E3B4E"))
    elif mouth == "smile":
        p.rect(23, top + 20, 2, 1, rgb("#B5566A"))
    # accessories
    if c["style"] == "maid":
        p.rect(14, top + 1, 20, 2, rgb("#FFFFFF"))
        for x in range(14, 34, 2):
            p.px(x, top, rgb("#FFFFFF"))
        p.rect(22, top, 4, 2, rgb(c["primary"]))
    else:
        p.rect(14, top + 1, 2, 1, hair_hi)


def draw_head_back(p: Pix, c: dict, top: int) -> None:
    hair = rgb(c["hair"])
    hair_lo = shade(hair, 0.8)
    if c["style"] == "maid":
        p.rect(11, top + 6, 26, 28, hair_lo)
        p.rect(13, top + 30, 22, 5, hair)
    p.ellipse(11, top, 26, 24, hair)
    p.rect(16, top + 4, 16, 1, shade(hair, 1.15))
    p.rect(23, top + 6, 2, 14, hair_lo)
    if c["style"] == "maid":
        p.rect(14, top + 1, 20, 2, rgb("#FFFFFF"))
        p.rect(21, top + 2, 6, 3, rgb(c["primary"]))
    else:
        p.rect(14, top + 18, 20, 4, hair_lo)


def draw_side(p: Pix, c: dict, frame: int, moving: bool, run: bool = False) -> None:
    """Right-facing profile view."""
    skin = rgb(c["skin"])
    hair = rgb(c["hair"])
    hair_lo = shade(hair, 0.78)
    outfit = rgb(c["outfit"])
    lo = shade(outfit, 0.75)
    bob = (-1 if frame % 2 == 0 else 0) if moving else (1 if frame in (1, 2) else 0)
    stride = [3, 0, -3, 0][frame] if moving else 0
    if run:
        stride *= 2
    top = 30 + bob
    shoe = rgb("#2A1E2E")
    leg = skin if c["style"] == "maid" else outfit
    sock = rgb("#F5F5FA") if c["style"] == "maid" else lo
    # back leg
    p.rect(22 - stride, 49, 4, 9, shade(sock if c["style"] == "maid" else leg, 0.85))
    p.rect(22 - stride, 58, 6, 2, shoe)
    # front leg
    p.rect(22 + stride, 49, 4, 9, sock if c["style"] == "maid" else leg)
    p.rect(22 + stride, 58, 6, 2, shoe)
    # body
    if c["style"] == "maid":
        p.rect(19, top, 11, 10, outfit)
        p.poly([(18, top + 9), (31, top + 9), (33, top + 18), (15, top + 18)], outfit)
        p.rect(15, top + 16, 18, 1, rgb(c["secondary"]))
        p.poly([(26, top + 4), (30, top + 4), (32, top + 17), (27, top + 17)], rgb("#F7F5FB"))
        p.rect(20, top + 8, 3, 3, rgb("#F7F5FB"))
    else:
        p.rect(18, top, 13, 16, outfit)
        p.poly([(18, top + 15), (31, top + 15), (30, top + 19), (16, top + 19)], lo)
        p.rect(28, top, 3, 7, rgb(c["accent"]))
        p.rect(18, top + 18, 13, 1, rgb(c["primary"]))
        p.rect(19, top, 3, 2, rgb(c["primary"]))
    # arm swinging
    swing = [-3, 0, 3, 0][frame] if moving else 0
    p.rect(23 + swing, top + 2, 4, 9, shade(outfit, 1.15))
    p.rect(23 + swing, top + 11, 4, 2, skin)
    # head (profile)
    ht = 8 + bob
    if c["style"] == "maid":
        p.rect(13, ht + 6, 14, 26, hair_lo)
    p.ellipse(13, ht, 24, 23, hair)
    p.ellipse(20, ht + 6, 15, 17, skin)
    p.rect(21, ht + 12, 13, 8, skin)
    p.rect(19, ht + 2, 16, 6, hair)
    for x in range(26, 35, 3):
        p.rect(x, ht + 8, 2, 2, hair)
    p.rect(14, ht + 6, 8, 14 if c["style"] == "maid" else 9, hair)
    # eye
    p.rect(29, ht + 13, 3, 5, rgb("#1E1630"))
    p.rect(30, ht + 14, 2, 4, rgb(c["eyes"]))
    p.px(29, ht + 13, rgb("#FFFFFF"))
    p.rect(30, ht + 19, 2, 1, (255, 138, 158, 200))
    p.px(33, ht + 20, rgb("#B5566A"))
    if c["style"] == "maid":
        p.rect(18, ht + 1, 14, 2, rgb("#FFFFFF"))
        p.rect(16, ht + 2, 4, 3, rgb(c["primary"]))


def render_frame(c: dict, row: str, frame: int) -> Image.Image:
    p = Pix(FW, FH)
    outline = rgb(c["outline"])
    seated = row in ("sit", "work", "read", "rest")
    drop = 5 if seated else 0

    if row == "sleep":
        # lying under a blanket with floating Zzz
        p.rect(6, 44, 36, 13, rgb("#3B3F6B"))
        p.rect(6, 44, 36, 2, rgb("#5C6299"))
        p.rect(30, 40, 14, 6, rgb("#ECECF5"))
        p.ellipse(29, 34, 15, 13, rgb(c["hair"]))
        p.ellipse(31, 37, 11, 9, rgb(c["skin"]))
        p.rect(33, 41, 3, 1, rgb("#3A2A3E"))
        img = auto_outline(p.img, outline)
        zp = Pix(FW, FH)
        zy = 26 - frame * 3
        z = rgb("#A78BFF")
        zp.rect(34, zy, 5, 1, z)
        zp.px(37, zy + 1, z)
        zp.px(36, zy + 2, z)
        zp.px(35, zy + 3, z)
        zp.rect(34, zy + 4, 5, 1, z)
        base = Pix(FW, FH)
        base.ellipse(6, 54, 38, 6, (10, 8, 20, 70))
        base.img.alpha_composite(img)
        base.img.alpha_composite(zp.img)
        return base.img

    if row in ("walk", "run", "walk_side", "idle_side"):
        moving = row != "idle_side"
        draw_side(p, c, frame, moving, run=(row == "run"))
    elif row in ("idle_up", "walk_up"):
        moving = row == "walk_up"
        bob = (-1 if frame % 2 == 0 else 0) if moving else (1 if frame in (1, 2) else 0)
        lift_l = 2 if moving and frame == 0 else 0
        lift_r = 2 if moving and frame == 2 else 0
        draw_legs_front(p, c, lift_l, lift_r, False)
        draw_body_front(p, c, 31 + bob, back=True)
        sw = [-2, 0, 2, 0][frame] if moving else 0
        draw_arms_front(p, c, 31 + bob, sw, -sw)
        draw_head_back(p, c, 8 + bob)
    else:
        moving = row == "walk_down"
        bob_idle = 1 if frame in (1, 2) else 0
        bob = (-1 if frame % 2 == 0 else 0) if moving else (bob_idle if row in ("idle", "idle_down", "talk") else 0)
        lift_l = 2 if moving and frame == 0 else 0
        lift_r = 2 if moving and frame == 2 else 0
        draw_legs_front(p, c, lift_l, lift_r, seated)
        top = 31 + bob + drop
        draw_body_front(p, c, top)
        sw = [-2, 0, 2, 0][frame] if moving else 0
        if row == "work":
            draw_arms_front(p, c, top, -2 if frame % 2 == 0 else 0, 0 if frame % 2 == 0 else -2)
        elif row == "interact":
            draw_arms_front(p, c, top, 0, 0, r_up=frame in (1, 2))
        elif row == "talk":
            draw_arms_front(p, c, top, 0, -2 if frame % 2 == 0 else 0)
        else:
            draw_arms_front(p, c, top, sw, -sw)
        blink = frame == 3 and row in ("idle", "idle_down", "rest")
        eyes = "closed" if blink or row == "rest" else "open"
        mouth = "open" if row == "talk" and frame % 2 == 0 else "smile"
        draw_head_front(p, c, 8 + bob + drop, eyes=eyes, mouth=mouth)

    img = auto_outline(p.img, outline)

    # Props drawn after outline so they stay crisp
    fx = Pix(FW, FH)
    top = 31 + drop
    if row == "drink":
        cup_y = top + 6 - (2 if frame in (1, 2) else 0)
        fx.rect(31, cup_y, 6, 6, rgb("#FFFFFF"))
        fx.rect(32, cup_y, 4, 2, rgb("#8B5A2B"))
        fx.rect(37, cup_y + 1, 1, 3, rgb("#FFFFFF"))
        if frame % 2 == 0:
            fx.px(33, cup_y - 2, (255, 255, 255, 150))
            fx.px(34, cup_y - 4, (255, 255, 255, 110))
    elif row == "read":
        fx.rect(17, top + 7, 14, 8, rgb("#E8DCC8"))
        fx.rect(23, top + 7, 2, 8, rgb("#7C5CFF"))
        fx.rect(18, top + 9 + (frame % 2), 4, 1, rgb("#9C8E78"))
        fx.rect(26, top + 9 + ((frame + 1) % 2), 4, 1, rgb("#9C8E78"))
    elif row == "work":
        fx.rect(15, top + 12, 18, 3, rgb("#2B2F4A"))
        fx.rect(16, top + 12, 16, 1, rgb("#60A5FA") if frame % 2 == 0 else rgb("#93C5FD"))
    elif row == "talk":
        col = rgb(c["accent"]) if frame % 2 == 0 else rgb("#FFFFFF")
        fx.rect(38, 8, 4, 4, col)
        fx.px(37, 12, col)
    elif row == "interact" and frame in (1, 2):
        fx.px(34, top - 9, rgb(c["accent"]))
        fx.px(36, top - 11, rgb("#FFFFFF"))

    base = Pix(FW, FH)
    draw_shadow(base)
    base.img.alpha_composite(img)
    base.img.alpha_composite(fx.img)
    return base.img


def build_spritesheet(cid: str, rows: list[str]) -> Image.Image:
    c = CHARACTERS[cid]
    sheet = Image.new("RGBA", (FW * COLS, FH * len(rows)), (0, 0, 0, 0))
    for r, row in enumerate(rows):
        for f in range(COLS):
            sheet.alpha_composite(render_frame(c, row, f), (f * FW, r * FH))
    return sheet


def gen_characters() -> None:
    print("[characters]")
    rows = BASE_ROWS + DIR_ROWS
    for cid in CHARACTERS:
        save(build_spritesheet(cid, rows), f"characters/spritesheets/{cid}.png")


# --------------------------------------------------------------------------------------
# Tiles (40x40, 8 columns)
# --------------------------------------------------------------------------------------

def noise_fill(p: Pix, x0: int, y0: int, w: int, h: int, base: Color, rng: random.Random, var: float = 0.08, density: float = 0.35) -> None:
    p.rect(x0, y0, w, h, base)
    for _ in range(int(w * h * density)):
        x = x0 + rng.randrange(w)
        y = y0 + rng.randrange(h)
        p.px(x, y, shade(base, 1 + rng.uniform(-var, var) * 2))


def tile_grass(p: Pix, ox: int, oy: int, rng: random.Random, variant: int) -> None:
    base = [rgb("#4E8A3E"), rgb("#4A833B"), rgb("#538F42"), rgb("#4E8A3E")][variant]
    noise_fill(p, ox, oy, TILE, TILE, base, rng, 0.06, 0.4)
    for _ in range(10 + variant * 4):
        x = ox + rng.randrange(TILE - 1)
        y = oy + rng.randrange(TILE - 3)
        p.px(x, y, shade(base, 1.25))
        p.px(x, y + 1, shade(base, 1.12))
        p.px(x + 1, y + 2, shade(base, 0.82))
    if variant == 3:
        for _ in range(7):
            x = ox + rng.randrange(2, TILE - 2)
            y = oy + rng.randrange(2, TILE - 2)
            col = rng.choice([rgb("#FFF3B0"), rgb("#FFFFFF"), rgb("#F8B4D9"), rgb("#C9B6FF")])
            p.px(x, y, col)
            p.px(x + 1, y, shade(col, 0.85))


def tile_cobble(p: Pix, ox: int, oy: int, rng: random.Random, base_hex: str = "#B9AE9C") -> None:
    base = rgb(base_hex)
    p.rect(ox, oy, TILE, TILE, shade(base, 0.72))
    y = 0
    row = 0
    while y < TILE:
        h = 9 if row % 2 == 0 else 10
        x = -5 if row % 2 else 0
        while x < TILE:
            w = rng.choice([9, 10, 12])
            col = shade(base, rng.uniform(0.92, 1.08))
            p.rect(ox + max(0, x + 1), oy + y + 1, min(w - 2, TILE - max(0, x + 1)), min(h - 2, TILE - y - 1), col)
            p.rect(ox + max(0, x + 1), oy + y + 1, min(w - 2, TILE - max(0, x + 1)), 1, shade(col, 1.12))
            x += w
        y += h
        row += 1


def tile_plaza(p: Pix, ox: int, oy: int) -> None:
    a = rgb("#D8CFC0")
    b = rgb("#C6BBA8")
    for j in range(2):
        for i in range(2):
            col = a if (i + j) % 2 == 0 else b
            p.rect(ox + i * 20, oy + j * 20, 20, 20, col)
            p.rect(ox + i * 20, oy + j * 20, 20, 1, shade(col, 1.08))
            p.rect(ox + i * 20, oy + j * 20 + 19, 20, 1, shade(col, 0.85))


def tile_flowerbed(p: Pix, ox: int, oy: int, rng: random.Random, colors: list[str]) -> None:
    noise_fill(p, ox, oy, TILE, TILE, rgb("#5A3D2B"), rng, 0.08, 0.5)
    for _ in range(26):
        x = ox + rng.randrange(1, TILE - 3)
        y = oy + rng.randrange(1, TILE - 3)
        p.rect(x, y + 2, 1, 2, rgb("#3F7A35"))
        col = rgb(rng.choice(colors))
        p.rect(x - 1, y, 3, 2, col)
        p.px(x, y, shade(col, 1.3))


def tile_water(p: Pix, ox: int, oy: int, rng: random.Random) -> None:
    noise_fill(p, ox, oy, TILE, TILE, rgb("#3C7FB0"), rng, 0.05, 0.3)
    for _ in range(6):
        x = ox + rng.randrange(2, TILE - 8)
        y = oy + rng.randrange(2, TILE - 2)
        p.rect(x, y, rng.randrange(3, 7), 1, rgb("#8FC6EA"))


def tile_hedge(p: Pix, ox: int, oy: int, rng: random.Random) -> None:
    noise_fill(p, ox, oy, TILE, TILE, rgb("#2F6B33"), rng, 0.1, 0.55)
    for _ in range(18):
        x = ox + rng.randrange(TILE - 3)
        y = oy + rng.randrange(TILE - 3)
        p.rect(x, y, 3, 2, rgb("#3F8743"))
    p.rect(ox, oy + TILE - 4, TILE, 4, rgb("#214D25"))


def tile_wall_stone(p: Pix, ox: int, oy: int, rng: random.Random, base_hex: str = "#C9BFAF") -> None:
    base = rgb(base_hex)
    p.rect(ox, oy, TILE, TILE, shade(base, 0.8))
    for j in range(4):
        off = 0 if j % 2 == 0 else 10
        for i in range(-1, 3):
            x = ox + i * 20 + off
            col = shade(base, rng.uniform(0.94, 1.06))
            x0 = max(ox, x + 1)
            x1 = min(ox + TILE, x + 19)
            if x1 > x0:
                p.rect(x0, oy + j * 10 + 1, x1 - x0, 8, col)
                p.rect(x0, oy + j * 10 + 1, x1 - x0, 1, shade(col, 1.08))


def tile_window(p: Pix, ox: int, oy: int, rng: random.Random) -> None:
    tile_wall_stone(p, ox, oy, rng)
    p.rect(ox + 8, oy + 4, 24, 32, rgb("#E6D9B8"))
    p.rect(ox + 10, oy + 6, 20, 28, rgb("#2C3E66"))
    p.rect(ox + 10, oy + 6, 20, 10, rgb("#3D5A8F"))
    p.rect(ox + 19, oy + 6, 2, 28, rgb("#E6D9B8"))
    p.rect(ox + 10, oy + 19, 20, 2, rgb("#E6D9B8"))
    p.rect(ox + 12, oy + 8, 3, 6, rgb("#7FA7DF"))
    p.rect(ox + 6, oy + 34, 28, 3, rgb("#A89A80"))


def tile_door(p: Pix, ox: int, oy: int, half: str) -> None:
    p.rect(ox, oy, TILE, TILE, rgb("#B8AC98"))
    x0 = ox + (6 if half == "L" else 0)
    p.rect(x0, oy + 2, 34, 38, rgb("#5A3420"))
    p.rect(x0 + 3, oy + 5, 28, 14, rgb("#6E4128"))
    p.rect(x0 + 3, oy + 22, 28, 16, rgb("#6E4128"))
    p.rect(x0 + 3, oy + 5, 28, 1, rgb("#8A5636"))
    if half == "L":
        p.rect(ox + 36, oy + 22, 2, 4, rgb("#E2B84C"))
        p.rect(ox + 39, oy + 2, 1, 38, rgb("#2E1A10"))
    else:
        p.rect(ox + 2, oy + 22, 2, 4, rgb("#E2B84C"))
    p.rect(ox, oy, TILE, 3, rgb("#D7C7A6"))


def tile_roof(p: Pix, ox: int, oy: int, rng: random.Random, edge: bool) -> None:
    base = rgb("#4A3F6B")
    p.rect(ox, oy, TILE, TILE, shade(base, 0.8))
    for j in range(5):
        off = 0 if j % 2 == 0 else 5
        for i in range(-1, 5):
            x = ox + i * 10 + off
            col = shade(base, rng.uniform(0.92, 1.08))
            x0 = max(ox, x)
            x1 = min(ox + TILE, x + 9)
            if x1 > x0:
                p.rect(x0, oy + j * 8, x1 - x0, 7, col)
                p.rect(x0, oy + j * 8 + 6, x1 - x0, 1, shade(col, 0.7))
    if edge:
        p.rect(ox, oy + TILE - 6, TILE, 6, rgb("#D7C7A6"))
        p.rect(ox, oy + TILE - 6, TILE, 1, rgb("#F0E3C5"))
        p.rect(ox, oy + TILE - 1, TILE, 1, rgb("#8C7E66"))


def tile_steps(p: Pix, ox: int, oy: int) -> None:
    for j in range(4):
        col = shade(rgb("#D2C6B2"), 1 - j * 0.05)
        p.rect(ox, oy + j * 10, TILE, 10, col)
        p.rect(ox, oy + j * 10, TILE, 2, shade(col, 1.1))
        p.rect(ox, oy + j * 10 + 9, TILE, 1, shade(col, 0.75))


def tile_wood(p: Pix, ox: int, oy: int, rng: random.Random, base_hex: str) -> None:
    base = rgb(base_hex)
    for j in range(5):
        off = rng.randrange(0, 30)
        col = shade(base, rng.uniform(0.93, 1.07))
        p.rect(ox, oy + j * 8, TILE, 8, col)
        p.rect(ox, oy + j * 8 + 7, TILE, 1, shade(col, 0.72))
        p.rect(ox + (off % TILE), oy + j * 8, 1, 7, shade(col, 0.8))
        for _ in range(4):
            gx = ox + rng.randrange(TILE)
            p.px(gx, oy + j * 8 + rng.randrange(1, 6), shade(col, 0.9))


def tile_parquet(p: Pix, ox: int, oy: int, rng: random.Random) -> None:
    base = rgb("#8A5A3B")
    p.rect(ox, oy, TILE, TILE, shade(base, 0.7))
    for j in range(4):
        for i in range(4):
            col = shade(base, rng.uniform(0.9, 1.1))
            if (i + j) % 2 == 0:
                p.rect(ox + i * 10 + 1, oy + j * 10 + 1, 8, 4, col)
                p.rect(ox + i * 10 + 1, oy + j * 10 + 5, 8, 4, shade(col, 0.95))
            else:
                p.rect(ox + i * 10 + 1, oy + j * 10 + 1, 4, 8, col)
                p.rect(ox + i * 10 + 5, oy + j * 10 + 1, 4, 8, shade(col, 0.95))


def tile_marble(p: Pix, ox: int, oy: int, rng: random.Random) -> None:
    a = rgb("#E9E4EE")
    b = rgb("#3A3550")
    for j in range(2):
        for i in range(2):
            col = a if (i + j) % 2 == 0 else b
            p.rect(ox + i * 20, oy + j * 20, 20, 20, col)
            for _ in range(5):
                x = ox + i * 20 + rng.randrange(18)
                y = oy + j * 20 + rng.randrange(18)
                p.rect(x, y, 2, 1, shade(col, 0.9 if col == a else 1.25))
    p.rect(ox, oy, TILE, 1, (255, 255, 255, 60))


def tile_carpet(p: Pix, ox: int, oy: int, rng: random.Random, base_hex: str, pattern_hex: str) -> None:
    base = rgb(base_hex)
    noise_fill(p, ox, oy, TILE, TILE, base, rng, 0.04, 0.4)
    pat = rgb(pattern_hex)
    for cx, cy in ((10, 10), (30, 30)):
        p.px(ox + cx, oy + cy - 3, pat)
        p.rect(ox + cx - 1, oy + cy - 2, 3, 1, pat)
        p.rect(ox + cx - 3, oy + cy, 7, 1, pat)
        p.rect(ox + cx - 1, oy + cy + 2, 3, 1, pat)
        p.px(ox + cx, oy + cy + 3, pat)


def tile_terracotta(p: Pix, ox: int, oy: int, rng: random.Random) -> None:
    base = rgb("#B4643F")
    p.rect(ox, oy, TILE, TILE, shade(base, 0.7))
    for j in range(4):
        for i in range(4):
            col = shade(base, rng.uniform(0.92, 1.08))
            p.rect(ox + i * 10 + 1, oy + j * 10 + 1, 9, 9, col)
            p.px(ox + i * 10 + 2, oy + j * 10 + 2, shade(col, 1.15))


def tile_lab(p: Pix, ox: int, oy: int, rng: random.Random) -> None:
    base = rgb("#5F7A8A")
    p.rect(ox, oy, TILE, TILE, shade(base, 0.75))
    for j in range(2):
        for i in range(2):
            col = shade(base, rng.uniform(0.95, 1.05))
            p.rect(ox + i * 20 + 1, oy + j * 20 + 1, 18, 18, col)
    p.rect(ox + 19, oy, 2, TILE, rgb("#00BCD4", 90))
    p.rect(ox, oy + 19, TILE, 2, rgb("#00BCD4", 60))


def tile_wall_top(p: Pix, ox: int, oy: int, rng: random.Random) -> None:
    noise_fill(p, ox, oy, TILE, TILE, rgb("#2A2238"), rng, 0.06, 0.3)
    p.rect(ox, oy, TILE, 2, rgb("#3A3050"))


def tile_wall_face(p: Pix, ox: int, oy: int, rng: random.Random, window: bool = False) -> None:
    # wallpaper (violet damask) + wooden wainscot
    noise_fill(p, ox, oy, TILE, 26, rgb("#5B4A7A"), rng, 0.04, 0.25)
    for x in range(0, TILE, 10):
        p.rect(ox + x + 4, oy + 6, 2, 2, rgb("#7A68A0"))
        p.rect(ox + x + 4, oy + 16, 2, 2, rgb("#7A68A0"))
    p.rect(ox, oy + 26, TILE, 2, rgb("#C9A227"))
    p.rect(ox, oy + 28, TILE, 12, rgb("#4A2E20"))
    p.rect(ox, oy + 28, TILE, 1, rgb("#6B4430"))
    p.rect(ox, oy + 39, TILE, 1, rgb("#24150E"))
    if window:
        p.rect(ox + 9, oy + 2, 22, 22, rgb("#E6D9B8"))
        p.rect(ox + 11, oy + 4, 18, 18, rgb("#2C3E66"))
        p.rect(ox + 11, oy + 4, 18, 7, rgb("#4A6FA8"))
        p.rect(ox + 19, oy + 4, 2, 18, rgb("#E6D9B8"))


def tile_threshold(p: Pix, ox: int, oy: int) -> None:
    p.rect(ox, oy, TILE, TILE, rgb("#7A5236"))
    p.rect(ox, oy, TILE, 3, rgb("#C9A227"))
    p.rect(ox, oy + TILE - 3, TILE, 3, rgb("#C9A227"))
    for x in range(4, TILE, 8):
        p.rect(ox + x, oy + 6, 4, TILE - 12, rgb("#8A6040"))


def tile_mat(p: Pix, ox: int, oy: int, rng: random.Random) -> None:
    tile_marble(p, ox, oy, rng)
    p.rect(ox + 4, oy + 8, 32, 24, rgb("#7A1F3D"))
    p.rect(ox + 6, oy + 10, 28, 20, rgb("#9C2C52"))
    p.rect(ox + 6, oy + 10, 28, 1, rgb("#C9A227"))
    p.rect(ox + 6, oy + 29, 28, 1, rgb("#C9A227"))


def tile_stone_floor(p: Pix, ox: int, oy: int, rng: random.Random) -> None:
    tile_cobble(p, ox, oy, rng, "#CFC6B8")


GARDEN_TILES: list[Callable[[Pix, int, int, random.Random], None]] = [
    lambda p, x, y, r: tile_grass(p, x, y, r, 0),  # 0
    lambda p, x, y, r: tile_grass(p, x, y, r, 1),  # 1
    lambda p, x, y, r: tile_grass(p, x, y, r, 2),  # 2
    lambda p, x, y, r: tile_grass(p, x, y, r, 3),  # 3 grass with tiny flowers
    lambda p, x, y, r: tile_cobble(p, x, y, r),  # 4 cobble path
    lambda p, x, y, r: tile_plaza(p, x, y),  # 5 plaza
    lambda p, x, y, r: noise_fill(p, x, y, TILE, TILE, rgb("#6B4A33"), r, 0.08, 0.5),  # 6 soil
    lambda p, x, y, r: tile_water(p, x, y, r),  # 7 water
    lambda p, x, y, r: tile_flowerbed(p, x, y, r, ["#E84A5F", "#FF6B9D", "#FFB3C1"]),  # 8 red bed
    lambda p, x, y, r: tile_flowerbed(p, x, y, r, ["#7C5CFF", "#A78BFF", "#C9B6FF"]),  # 9 violet bed
    lambda p, x, y, r: tile_flowerbed(p, x, y, r, ["#FFD93D", "#FFB86B", "#FFF3B0"]),  # 10 yellow bed
    lambda p, x, y, r: tile_flowerbed(p, x, y, r, ["#FF6B9D", "#7C5CFF", "#FFD93D", "#FFFFFF"]),  # 11 mixed
    lambda p, x, y, r: tile_hedge(p, x, y, r),  # 12 hedge
    lambda p, x, y, r: tile_cobble(p, x, y, r, "#9E9384"),  # 13 dark stone border
    lambda p, x, y, r: tile_steps(p, x, y),  # 14 steps
    lambda p, x, y, r: tile_grass(p, x, y, r, 1),  # 15 (spare grass)
    lambda p, x, y, r: tile_wall_stone(p, x, y, r),  # 16 facade wall
    lambda p, x, y, r: tile_window(p, x, y, r),  # 17 facade window
    lambda p, x, y, r: tile_door(p, x, y, "L"),  # 18 door left
    lambda p, x, y, r: tile_door(p, x, y, "R"),  # 19 door right
    lambda p, x, y, r: tile_roof(p, x, y, r, False),  # 20 roof
    lambda p, x, y, r: tile_roof(p, x, y, r, True),  # 21 roof edge
    lambda p, x, y, r: tile_wall_stone(p, x, y, r, "#A99D89"),  # 22 plinth
    lambda p, x, y, r: tile_wall_stone(p, x, y, r, "#E2D8C6"),  # 23 column
]

INTERIOR_TILES: list[Callable[[Pix, int, int, random.Random], None]] = [
    lambda p, x, y, r: tile_wood(p, x, y, r, "#B98A5E"),  # 0 light wood
    lambda p, x, y, r: tile_wood(p, x, y, r, "#7A4E33"),  # 1 dark wood
    lambda p, x, y, r: tile_marble(p, x, y, r),  # 2 marble checker
    lambda p, x, y, r: tile_carpet(p, x, y, r, "#7A1F3D", "#C9A227"),  # 3 red carpet
    lambda p, x, y, r: tile_carpet(p, x, y, r, "#3E2F6B", "#A78BFF"),  # 4 violet carpet
    lambda p, x, y, r: tile_terracotta(p, x, y, r),  # 5 cafe terracotta
    lambda p, x, y, r: tile_lab(p, x, y, r),  # 6 lab floor
    lambda p, x, y, r: tile_carpet(p, x, y, r, "#2F5A45", "#9ED8B0"),  # 7 lounge green carpet
    lambda p, x, y, r: tile_wall_top(p, x, y, r),  # 8 wall top (mass)
    lambda p, x, y, r: tile_wall_face(p, x, y, r, False),  # 9 wall face
    lambda p, x, y, r: tile_wall_face(p, x, y, r, True),  # 10 wall face + window
    lambda p, x, y, r: tile_threshold(p, x, y),  # 11 doorway threshold
    lambda p, x, y, r: tile_carpet(p, x, y, r, "#6B5A2E", "#F2E6C9"),  # 12 gold rug
    lambda p, x, y, r: tile_parquet(p, x, y, r),  # 13 library parquet
    lambda p, x, y, r: tile_mat(p, x, y, r),  # 14 entrance mat
    lambda p, x, y, r: tile_stone_floor(p, x, y, r),  # 15 entrance stone
]


def build_tileset(tiles: list[Callable], seed: int) -> Image.Image:
    rows = math.ceil(len(tiles) / 8)
    p = Pix(8 * TILE, rows * TILE)
    for i, fn in enumerate(tiles):
        rng = random.Random(seed * 1000 + i)
        fn(p, (i % 8) * TILE, (i // 8) * TILE, rng)
    return p.img


def gen_tiles() -> None:
    print("[tilesets]")
    save(build_tileset(GARDEN_TILES, 7), "environment/tilesets/garden.png")
    save(build_tileset(INTERIOR_TILES, 11), "environment/tilesets/mansion-interior.png")


# --------------------------------------------------------------------------------------
# Props (anchored bottom-center)
# --------------------------------------------------------------------------------------

def outlined(p: Pix, color: str = "#1A1428") -> Image.Image:
    return auto_outline(p.img, rgb(color))


def prop_tree(variant: int) -> Image.Image:
    rng = random.Random(100 + variant)
    p = Pix(88, 120)
    p.ellipse(18, 108, 52, 10, (10, 8, 20, 80))
    trunk = rgb("#6B4A33")
    p.rect(38, 74, 12, 40, trunk)
    p.rect(38, 74, 3, 40, shade(trunk, 1.2))
    p.rect(47, 74, 3, 40, shade(trunk, 0.75))
    p.rect(34, 108, 20, 5, shade(trunk, 0.9))
    greens = [rgb("#2F6B33"), rgb("#3F8743"), rgb("#4E9A4A"), rgb("#6BB35F")] if variant == 0 else [rgb("#3A5F2E"), rgb("#4C7A3A"), rgb("#5E9446"), rgb("#86B85A")]
    blobs = [(44, 40, 34), (28, 52, 24), (60, 52, 24), (44, 22, 24), (30, 30, 20), (58, 30, 20)]
    for layer, col in enumerate(greens):
        for bx, by, br in blobs:
            r = br - layer * 5
            if r <= 2:
                continue
            p.ellipse(bx - r + layer * 2 - 2, by - r - layer * 2, r * 2, int(r * 1.7), col)
    for _ in range(40):
        x = rng.randrange(14, 74)
        y = rng.randrange(6, 74)
        if p.img.getpixel((x, y))[3]:
            p.px(x, y, shade(greens[3], 1.15))
    if variant == 1:
        for _ in range(9):
            x = rng.randrange(20, 68)
            y = rng.randrange(14, 66)
            if p.img.getpixel((x, y))[3]:
                p.rect(x, y, 2, 2, rgb("#FFB3C1"))
    return outlined(p)


def prop_bush(color_hex: str = "#3F8743", flowers: str | None = None) -> Image.Image:
    rng = random.Random(len(color_hex) + (7 if flowers else 0))
    p = Pix(44, 34)
    p.ellipse(4, 26, 36, 7, (10, 8, 20, 70))
    base = rgb(color_hex)
    p.ellipse(2, 10, 22, 20, shade(base, 0.85))
    p.ellipse(18, 8, 24, 22, shade(base, 0.9))
    p.ellipse(9, 3, 26, 22, base)
    p.ellipse(13, 5, 14, 9, shade(base, 1.2))
    if flowers:
        for _ in range(9):
            x = rng.randrange(6, 38)
            y = rng.randrange(5, 24)
            if p.img.getpixel((x, y))[3]:
                p.rect(x, y, 2, 2, rgb(flowers))
    return outlined(p)


def prop_fountain() -> Image.Image:
    p = Pix(128, 104)
    p.ellipse(6, 84, 116, 18, (10, 8, 20, 70))
    stone = rgb("#D8CFC0")
    p.ellipse(8, 54, 112, 44, shade(stone, 0.8))
    p.ellipse(8, 50, 112, 44, stone)
    p.ellipse(16, 56, 96, 32, rgb("#3C7FB0"))
    p.ellipse(24, 60, 60, 14, rgb("#5A9BCB"))
    p.rect(56, 26, 16, 40, stone)
    p.rect(56, 26, 4, 40, shade(stone, 1.1))
    p.ellipse(40, 18, 48, 16, stone)
    p.ellipse(46, 20, 36, 9, rgb("#5A9BCB"))
    p.rect(62, 4, 4, 18, rgb("#9ED0F0"))
    p.rect(58, 8, 2, 12, rgb("#9ED0F0", 180))
    p.rect(68, 8, 2, 12, rgb("#9ED0F0", 180))
    return outlined(p)


def prop_bench() -> Image.Image:
    p = Pix(96, 52)
    p.ellipse(6, 44, 84, 7, (10, 8, 20, 70))
    wood = rgb("#8A5A3B")
    metal = rgb("#2E2A3A")
    p.rect(8, 6, 80, 6, wood)
    p.rect(8, 14, 80, 6, shade(wood, 0.95))
    p.rect(6, 26, 84, 8, shade(wood, 1.08))
    p.rect(6, 33, 84, 2, shade(wood, 0.7))
    for x in (10, 82):
        p.rect(x, 4, 4, 42, metal)
    p.rect(8, 6, 80, 1, shade(wood, 1.2))
    return outlined(p)


def prop_lamp() -> Image.Image:
    p = Pix(28, 92)
    p.ellipse(4, 86, 20, 5, (10, 8, 20, 70))
    metal = rgb("#2E2A3A")
    p.rect(12, 18, 4, 70, metal)
    p.rect(8, 84, 12, 4, metal)
    p.rect(6, 4, 16, 14, metal)
    p.rect(8, 6, 12, 10, rgb("#FFE9A8"))
    p.rect(9, 7, 4, 4, rgb("#FFF8DC"))
    p.rect(4, 2, 20, 3, metal)
    p.rect(12, 0, 4, 2, rgb("#C9A227"))
    return outlined(p)


def prop_statue() -> Image.Image:
    p = Pix(44, 84)
    p.ellipse(4, 78, 36, 6, (10, 8, 20, 70))
    stone = rgb("#E2DCD2")
    p.rect(8, 58, 28, 22, shade(stone, 0.85))
    p.rect(8, 58, 28, 3, stone)
    p.rect(16, 26, 12, 32, stone)
    p.ellipse(15, 12, 14, 16, stone)
    p.rect(10, 30, 6, 20, shade(stone, 0.9))
    p.rect(28, 22, 6, 12, shade(stone, 0.9))
    p.rect(30, 8, 3, 16, rgb("#C9A227"))
    return outlined(p)


def prop_pot_plant(size: int = 1) -> Image.Image:
    p = Pix(36, 56)
    p.ellipse(6, 50, 24, 5, (10, 8, 20, 70))
    pot = rgb("#B4643F")
    p.poly([(9, 36), (27, 36), (24, 52), (12, 52)], pot)
    p.rect(8, 34, 20, 4, shade(pot, 1.15))
    leaf = rgb("#3F8743")
    for (x, y, w, h) in ((4, 14, 14, 20), (18, 12, 14, 22), (10, 2, 16, 26)):
        p.ellipse(x, y, w, h, leaf)
    p.ellipse(13, 6, 7, 10, shade(leaf, 1.25))
    return outlined(p)


# Interior furniture -----------------------------------------------------------------------

def prop_desk_computer(screen_hex: str = "#60A5FA") -> Image.Image:
    p = Pix(100, 76)
    p.ellipse(6, 68, 88, 7, (10, 8, 20, 70))
    wood = rgb("#6B4430")
    p.rect(4, 36, 92, 12, wood)
    p.rect(4, 36, 92, 2, shade(wood, 1.2))
    p.rect(8, 48, 84, 18, shade(wood, 0.8))
    p.rect(10, 50, 22, 14, shade(wood, 0.9))
    p.rect(68, 50, 22, 14, shade(wood, 0.9))
    p.rect(19, 56, 4, 2, rgb("#C9A227"))
    p.rect(77, 56, 4, 2, rgb("#C9A227"))
    # monitor
    p.rect(30, 6, 40, 28, rgb("#1E1B2E"))
    p.rect(32, 8, 36, 22, rgb(screen_hex))
    p.rect(34, 10, 18, 2, (255, 255, 255, 170))
    p.rect(34, 14, 26, 2, (255, 255, 255, 110))
    p.rect(34, 18, 12, 2, (255, 255, 255, 110))
    p.rect(46, 34, 8, 4, rgb("#1E1B2E"))
    # keyboard + mug
    p.rect(34, 38, 30, 4, rgb("#2E2A3A"))
    p.rect(76, 32, 7, 7, rgb("#F7F5FB"))
    return outlined(p)


def prop_table(top_hex: str = "#8A5A3B", w: int = 88, cloth: str | None = None) -> Image.Image:
    p = Pix(w, 60)
    p.ellipse(4, 52, w - 8, 7, (10, 8, 20, 70))
    top = rgb(top_hex)
    p.rect(4, 18, w - 8, 18, top)
    p.rect(4, 18, w - 8, 2, shade(top, 1.2))
    p.rect(4, 34, w - 8, 4, shade(top, 0.7))
    if cloth:
        p.rect(10, 16, w - 20, 20, rgb(cloth))
        p.rect(10, 34, w - 20, 3, shade(rgb(cloth), 0.8))
    for x in (8, w - 14):
        p.rect(x, 36, 6, 18, shade(top, 0.65))
    # cups / books
    p.rect(w // 2 - 10, 14, 6, 6, rgb("#F7F5FB"))
    p.rect(w // 2 + 4, 15, 10, 4, rgb("#7C5CFF"))
    return outlined(p)


def prop_bookshelf() -> Image.Image:
    rng = random.Random(42)
    p = Pix(144, 96)
    p.ellipse(6, 88, 132, 7, (10, 8, 20, 70))
    wood = rgb("#5A3420")
    p.rect(2, 4, 140, 86, wood)
    p.rect(2, 4, 140, 4, shade(wood, 1.25))
    for shelf in range(4):
        y = 12 + shelf * 19
        p.rect(6, y, 132, 16, shade(wood, 0.6))
        x = 8
        while x < 134:
            bw = rng.choice([4, 5, 6, 7])
            bh = rng.randrange(10, 16)
            col = rgb(rng.choice(["#7A1F3D", "#3E2F6B", "#2F5A45", "#C9A227", "#4C6EF5", "#B4643F", "#E8DCC8"]))
            p.rect(x, y + 16 - bh, bw, bh, col)
            p.rect(x, y + 16 - bh, 1, bh, shade(col, 1.2))
            x += bw + rng.choice([0, 1])
        p.rect(4, y + 16, 136, 3, shade(wood, 1.1))
    return outlined(p)


def prop_sofa(color_hex: str = "#2F7A55") -> Image.Image:
    p = Pix(124, 64)
    p.ellipse(6, 56, 112, 7, (10, 8, 20, 70))
    c = rgb(color_hex)
    p.rect(6, 6, 112, 26, shade(c, 0.85))
    p.rect(6, 6, 112, 3, shade(c, 1.15))
    p.rect(2, 22, 120, 22, c)
    p.rect(2, 22, 120, 2, shade(c, 1.2))
    p.rect(2, 22, 12, 30, shade(c, 0.8))
    p.rect(110, 22, 12, 30, shade(c, 0.8))
    p.rect(14, 26, 47, 14, shade(c, 1.08))
    p.rect(63, 26, 47, 14, shade(c, 1.08))
    p.rect(2, 44, 120, 6, shade(c, 0.65))
    p.rect(20, 10, 14, 12, rgb("#F2E6C9"))
    p.rect(90, 10, 14, 12, rgb("#C9A227"))
    return outlined(p)


def prop_bed() -> Image.Image:
    p = Pix(104, 84)
    p.ellipse(6, 76, 92, 7, (10, 8, 20, 70))
    wood = rgb("#5A3420")
    p.rect(4, 2, 96, 22, wood)
    p.rect(4, 2, 96, 3, shade(wood, 1.25))
    p.rect(8, 20, 88, 52, rgb("#ECECF5"))
    p.rect(8, 36, 88, 36, rgb("#3E2F6B"))
    p.rect(8, 36, 88, 3, rgb("#A78BFF"))
    p.rect(14, 24, 32, 12, rgb("#FFFFFF"))
    p.rect(58, 24, 32, 12, rgb("#FFFFFF"))
    p.rect(4, 70, 96, 8, wood)
    return outlined(p)


def prop_coffee_machine() -> Image.Image:
    p = Pix(60, 80)
    p.ellipse(4, 72, 52, 7, (10, 8, 20, 70))
    counter = rgb("#6B4430")
    p.rect(2, 44, 56, 30, counter)
    p.rect(2, 44, 56, 3, shade(counter, 1.25))
    metal = rgb("#B8BCC8")
    p.rect(12, 6, 36, 40, metal)
    p.rect(12, 6, 36, 4, shade(metal, 1.15))
    p.rect(16, 14, 28, 10, rgb("#2E2A3A"))
    p.rect(18, 16, 8, 2, rgb("#00C853"))
    p.rect(24, 28, 12, 10, rgb("#1E1B2E"))
    p.rect(26, 36, 8, 6, rgb("#F7F5FB"))
    p.rect(27, 36, 6, 2, rgb("#8B5A2B"))
    p.rect(40, 30, 4, 4, rgb("#E84A5F"))
    return outlined(p)


def prop_emblem() -> Image.Image:
    p = Pix(76, 80)
    p.ellipse(4, 70, 68, 9, (10, 8, 20, 70))
    stone = rgb("#3A3550")
    p.ellipse(4, 44, 68, 30, shade(stone, 0.8))
    p.ellipse(4, 40, 68, 30, stone)
    p.ellipse(12, 44, 52, 20, rgb("#7C5CFF"))
    p.rect(32, 10, 12, 40, rgb("#E9E4EE"))
    p.poly([(38, 0), (48, 12), (38, 24), (28, 12)], rgb("#A78BFF"))
    p.poly([(38, 4), (44, 12), (38, 20), (32, 12)], rgb("#E3D9FF"))
    return outlined(p)


def prop_cabinet_lab() -> Image.Image:
    p = Pix(64, 84)
    p.ellipse(4, 76, 56, 7, (10, 8, 20, 70))
    body = rgb("#3A4A5C")
    p.rect(4, 4, 56, 74, body)
    p.rect(4, 4, 56, 3, shade(body, 1.25))
    for i in range(5):
        y = 10 + i * 13
        p.rect(8, y, 48, 10, rgb("#1E2833"))
        for k in range(6):
            col = rgb("#00BCD4") if (i + k) % 3 else rgb("#00C853")
            p.px(12 + k * 7, y + 4, col)
    return outlined(p)


def prop_piano() -> Image.Image:
    p = Pix(104, 72)
    p.ellipse(6, 64, 92, 7, (10, 8, 20, 70))
    black = rgb("#1B1424")
    p.rect(4, 4, 96, 40, black)
    p.rect(4, 4, 96, 3, shade(black, 1.8))
    p.rect(8, 38, 88, 10, rgb("#F7F5FB"))
    for x in range(10, 94, 6):
        p.rect(x, 38, 3, 6, black)
    p.rect(8, 48, 6, 18, black)
    p.rect(90, 48, 6, 18, black)
    p.rect(40, 10, 24, 14, rgb("#E8DCC8"))
    return outlined(p)


def prop_rug() -> Image.Image:
    p = Pix(160, 96)
    p.rect(0, 0, 160, 96, rgb("#7A1F3D", 235))
    p.rect(6, 6, 148, 84, rgb("#9C2C52", 235))
    p.rect(6, 6, 148, 2, rgb("#C9A227"))
    p.rect(6, 88, 148, 2, rgb("#C9A227"))
    p.rect(6, 6, 2, 84, rgb("#C9A227"))
    p.rect(152, 6, 2, 84, rgb("#C9A227"))
    p.ellipse(56, 26, 48, 44, rgb("#C9A227"))
    p.ellipse(62, 32, 36, 32, rgb("#7A1F3D"))
    return p.img


def prop_chandelier() -> Image.Image:
    p = Pix(56, 40)
    gold = rgb("#C9A227")
    p.rect(26, 0, 4, 12, gold)
    p.ellipse(8, 10, 40, 14, gold)
    p.ellipse(12, 12, 32, 8, shade(gold, 0.8))
    for x in (10, 20, 30, 40):
        p.rect(x + 2, 4, 3, 8, rgb("#FFF3B0"))
        p.px(x + 3, 2, rgb("#FFFFFF"))
    return outlined(p)


def fx_glow(size: int, color: tuple[int, int, int]) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    cx = cy = (size - 1) / 2
    maxd = size / 2
    px = img.load()
    for y in range(size):
        for x in range(size):
            d = math.hypot(x - cx, y - cy) / maxd
            if d < 1:
                a = int(255 * (1 - d) ** 2)
                px[x, y] = (color[0], color[1], color[2], a)
    return img


def fx_particles() -> Image.Image:
    # 4 frames of 8x8: leaf, sparkle, firefly, steam
    p = Pix(32, 8)
    p.rect(1, 3, 5, 2, rgb("#6BB35F"))
    p.px(3, 2, rgb("#86B85A"))
    p.px(12, 1, rgb("#FFFFFF"))
    p.rect(11, 3, 3, 1, rgb("#FFF3B0"))
    p.px(12, 2, rgb("#FFF3B0"))
    p.px(12, 4, rgb("#FFF3B0"))
    p.rect(19, 3, 2, 2, rgb("#FFF59D"))
    p.px(18, 3, (255, 245, 157, 120))
    p.px(21, 4, (255, 245, 157, 120))
    p.rect(26, 2, 4, 4, (255, 255, 255, 140))
    return p.img


def gen_props() -> None:
    print("[props]")
    save(prop_tree(0), "environment/decoration/tree-oak.png")
    save(prop_tree(1), "environment/decoration/tree-blossom.png")
    save(prop_bush(), "environment/decoration/bush.png")
    save(prop_bush("#3F8743", "#FF6B9D"), "environment/decoration/bush-roses.png")
    save(prop_bush("#4E7A3A", "#FFD93D"), "environment/decoration/bush-yellow.png")
    save(prop_fountain(), "environment/decoration/fountain.png")
    save(prop_bench(), "environment/decoration/bench.png")
    save(prop_lamp(), "environment/decoration/lamp-post.png")
    save(prop_statue(), "environment/decoration/statue.png")
    save(prop_pot_plant(), "environment/decoration/pot-plant.png")
    save(prop_desk_computer("#60A5FA"), "environment/furniture/desk-computer.png")
    save(prop_desk_computer("#4ECDC4"), "environment/furniture/desk-computer-lab.png")
    save(prop_table(), "environment/furniture/table.png")
    save(prop_table("#B4643F", 88, "#F2E6C9"), "environment/furniture/cafe-table.png")
    save(prop_bookshelf(), "environment/furniture/bookshelf.png")
    save(prop_sofa(), "environment/furniture/sofa.png")
    save(prop_bed(), "environment/furniture/bed.png")
    save(prop_coffee_machine(), "environment/furniture/coffee-machine.png")
    save(prop_emblem(), "environment/furniture/emblem.png")
    save(prop_cabinet_lab(), "environment/furniture/lab-cabinet.png")
    save(prop_piano(), "environment/furniture/piano.png")
    save(prop_rug(), "environment/furniture/rug.png")
    save(prop_chandelier(), "environment/furniture/chandelier.png")
    save(fx_glow(128, (255, 220, 150)), "environment/animations/light-glow.png")
    save(fx_particles(), "environment/animations/particles.png")


# --------------------------------------------------------------------------------------
# Audio (22.05 kHz, mono, 16-bit PCM WAV)
# --------------------------------------------------------------------------------------

SR = 22050


def write_wav(rel: str, samples: list[float]) -> None:
    path = os.path.join(OUT, rel)
    ensure_dir(path)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        frames = b"".join(struct.pack("<h", int(max(-1.0, min(1.0, s)) * 32000)) for s in samples)
        w.writeframes(frames)
    print(f"  wrote {rel} ({len(samples) / SR:.2f}s)")


def env(i: int, n: int, attack: float = 0.01, release: float = 0.3) -> float:
    t = i / n
    if t < attack:
        return t / attack
    return max(0.0, 1 - (t - attack) / max(1e-6, release)) if t > 1 - release else 1.0


def sfx_step() -> list[float]:
    rng = random.Random(1)
    n = int(SR * 0.09)
    out, lp = [], 0.0
    for i in range(n):
        lp += (rng.uniform(-1, 1) - lp) * 0.18
        out.append(lp * 0.9 * math.exp(-i / (SR * 0.02)))
    return out


def sfx_click() -> list[float]:
    n = int(SR * 0.08)
    return [0.35 * math.sin(2 * math.pi * (880 + 440 * (i / n)) * i / SR) * math.exp(-i / (SR * 0.02)) for i in range(n)]


def sfx_door() -> list[float]:
    rng = random.Random(3)
    n = int(SR * 0.6)
    out, lp = [], 0.0
    for i in range(n):
        t = i / SR
        lp += (rng.uniform(-1, 1) - lp) * 0.05
        creak = 0.18 * math.sin(2 * math.pi * (140 + 60 * math.sin(t * 9)) * t) * math.exp(-t * 4)
        thud = 0.7 * lp * math.exp(-max(0, t - 0.42) * 30) if t > 0.42 else 0
        out.append(creak + thud)
    return out


def sfx_chime() -> list[float]:
    n = int(SR * 0.5)
    out = []
    for i in range(n):
        t = i / SR
        out.append(0.25 * (math.sin(2 * math.pi * 1046 * t) + 0.6 * math.sin(2 * math.pi * 1568 * t)) * math.exp(-t * 6))
    return out


def _seamless(out: list[float], fade: int) -> list[float]:
    """Loop without a seam: the tail fades out under the head. Equal-power, because the two
    parts are unrelated noise."""
    n = len(out)
    for i in range(fade):
        a = i / fade
        out[i] = out[i] * math.sin(a * math.pi / 2) + out[n - fade + i] * math.cos(a * math.pi / 2)
    return out[: n - fade]


def ambient_garden() -> list[float]:
    rng = random.Random(5)
    n = SR * 8
    out = [0.0] * n
    lp = 0.0
    for i in range(n):
        lp += (rng.uniform(-1, 1) - lp) * 0.012
        sway = 0.5 + 0.5 * math.sin(2 * math.pi * i / n * 2)
        out[i] = lp * 0.35 * (0.6 + 0.4 * sway)
    # seamless loop crossfade
    fade = int(SR * 0.3)
    for i in range(fade):
        a = i / fade
        out[i] = out[i] * a + out[n - fade + i] * (1 - a)
    return out[: n - fade]


def ambient_interior() -> list[float]:
    rng = random.Random(9)
    n = SR * 8
    out = [0.0] * n
    lp = 0.0
    for i in range(n):
        lp += (rng.uniform(-1, 1) - lp) * 0.004
        out[i] = lp * 0.25
    # No clock tick here: a room tone is heard everywhere at once, so a tick in it belongs to
    # no object (AUDIO-AMBIENT-01). A clock that ticks must be a 3D source on the clock.
    out = _seamless(out, int(SR * 0.4))
    # 7.6 s hold a whole number of 60 Hz turns: the hum closes on itself.
    return [s + 0.025 * math.sin(2 * math.pi * 60 * i / SR) for i, s in enumerate(out)]


def gen_audio() -> None:
    print("[audio]")
    write_wav("audio/sfx/step.wav", sfx_step())
    write_wav("audio/sfx/click.wav", sfx_click())
    write_wav("audio/sfx/door.wav", sfx_door())
    write_wav("audio/sfx/chime.wav", sfx_chime())
    write_wav("audio/ambient/garden.wav", ambient_garden())
    write_wav("audio/ambient/interior_quiet.wav", ambient_interior())


def main() -> None:
    only = None
    if "--only" in sys.argv:
        only = sys.argv[sys.argv.index("--only") + 1]
    print(f"AI MANSION asset generator -> {OUT}")
    if only in (None, "characters"):
        gen_characters()
    if only in (None, "tiles"):
        gen_tiles()
    if only in (None, "props"):
        gen_props()
    if only in (None, "audio"):
        gen_audio()
    print("done.")


if __name__ == "__main__":
    main()
