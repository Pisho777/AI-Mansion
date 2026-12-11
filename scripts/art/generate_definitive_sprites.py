#!/usr/bin/env python3
"""
AI MANSION - Definitive 80x96 (960x3936, 41x12) Spritesheet, Metadata & Preview Generator.
Generates master/ and hermes/ under godot/assets/characters/ following
docs/arte/AI-MANSION-DEFINITIVE-SPRITE-SPECIFICATION.md v1.0.

Specs:
  * Frame: 80 x 96 px, RGBA transparent PNG
  * Grid: 12 columns x 41 rows = 960 x 3936 px (no margins, no spacing)
  * Anchor: (40, 88) feet contact point
  * No baked-in ground shadows, no baked-in furniture
  * Distinct drawn frames for all 8 directions (no horizontal mirroring)
  * Full 41-animation JSON metadata + labeled preview.png
"""

from __future__ import annotations

import json
import math
import os
import shutil
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_CHAR = os.path.join(ROOT, "godot", "assets", "characters")
PORTRAIT_SRC = os.path.join(ROOT, "public", "assets", "characters", "portraits", "hermes", "idle.png")

FW, FH = 80, 96
COLS, ROWS = 12, 41
ANCHOR_X, ANCHOR_Y = 40, 88

# (row, id, frame_count, fps, type, extra)
ANIM_SPECS = [
    (0, "idle_south", 6, 5, "loop", {}),
    (1, "idle_north", 6, 5, "loop", {}),
    (2, "idle_northeast", 6, 5, "loop", {}),
    (3, "idle_east", 6, 5, "loop", {}),
    (4, "idle_southeast", 6, 5, "loop", {}),
    (5, "idle_southwest", 6, 5, "loop", {}),
    (6, "idle_west", 6, 5, "loop", {}),
    (7, "idle_northwest", 6, 5, "loop", {}),
    (8, "idle_taunt", 8, 6, "one_shot", {"return_to_previous_state": True}),
    (9, "walk_north", 8, 10, "loop", {}),
    (10, "walk_northeast", 8, 10, "loop", {}),
    (11, "walk_east", 8, 10, "loop", {}),
    (12, "walk_southeast", 8, 10, "loop", {}),
    (13, "walk_south", 8, 10, "loop", {}),
    (14, "walk_southwest", 8, 10, "loop", {}),
    (15, "walk_west", 8, 10, "loop", {}),
    (16, "walk_northwest", 8, 10, "loop", {}),
    (17, "thinking", 6, 4, "loop", {}),
    (18, "sitting_north", 4, 5, "loop", {"anchor_profile": "chair"}),
    (19, "sitting_east", 4, 5, "loop", {"anchor_profile": "chair"}),
    (20, "sitting_south", 4, 5, "loop", {"anchor_profile": "chair"}),
    (21, "sitting_west", 4, 5, "loop", {"anchor_profile": "chair"}),
    (22, "sleeping", 6, 3, "loop", {"anchor_profile": "bed"}),
    (23, "reading", 6, 5, "loop", {}),
    (24, "eating", 6, 7, "loop", {}),
    (25, "drinking", 6, 7, "loop", {}),
    (26, "talking", 6, 7, "loop", {}),
    (27, "waving", 8, 9, "one_shot", {"return_to_previous_state": True}),
    (28, "requesting_approval", 6, 6, "one_shot", {"return_to_previous_state": True}),
    (29, "apologizing", 6, 6, "one_shot", {"return_to_previous_state": True}),
    (30, "failure", 6, 6, "one_shot", {"return_to_previous_state": True}),
    (31, "celebrating", 8, 10, "one_shot", {"return_to_previous_state": True}),
    (32, "working", 6, 7, "loop", {"anchor_profile": "desk"}),
    (33, "writing", 6, 6, "loop", {"anchor_profile": "desk"}),
    (34, "inspecting", 6, 6, "loop", {}),
    (35, "using_tools", 6, 8, "loop", {}),
    (36, "carrying", 6, 8, "loop", {}),
    (37, "standing_up", 6, 8, "transition", {"target_state": "idle"}),
    (38, "stretching", 6, 5, "loop", {}),
    (39, "surprised", 5, 8, "one_shot", {"return_to_previous_state": True}),
    (40, "dancing", 10, 10, "loop", {}),
]

CHARS = {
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

Color = tuple[int, int, int, int]


def rgb(h: str, a: int = 255) -> Color:
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def shade(c: Color, f: float) -> Color:
    r, g, b, a = c
    if f < 1:
        return (int(r * f), int(g * f), int(b * f), a)
    t = f - 1
    return (min(255, int(r + (255 - r) * t)), min(255, int(g + (255 - g) * t)), min(255, int(b + (255 - b) * t)), a)


def outline_img(img: Image.Image, col: Color) -> Image.Image:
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
                    dst[x, y] = col
                    break
    return out


# Direction angle in degrees: 0=south, 45=southeast, 90=east, 135=northeast, 180=north, -135=northwest, -90=west, -45=southwest
DIR_ANGLES = {
    "south": 0,
    "southeast": 45,
    "east": 90,
    "northeast": 135,
    "north": 180,
    "northwest": -135,
    "west": -90,
    "southwest": -45,
}


def draw_character_frame(c: dict, anim_id: str, frame: int, total_frames: int) -> Image.Image:
    # Work on 40x48 half-res pixel canvas and scale 2x nearest -> crisp 80x96 Chibi pixel art!
    CW, CH = 40, 48
    img = Image.new("RGBA", (CW, CH), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    hair = rgb(c["hair"])
    hair_hi = shade(hair, 1.2)
    hair_lo = shade(hair, 0.78)
    skin = rgb(c["skin"])
    outfit = rgb(c["outfit"])
    out_lo = shade(outfit, 0.75)
    prim = rgb(c["primary"])
    sec = rgb(c["secondary"])
    acc = rgb(c["accent"])
    eyes_col = rgb(c["eyes"])
    shoe = rgb("#1B1424")

    # Sleeping horizontal pose (row 22) - NO bed drawn in sprite!
    if anim_id == "sleeping":
        breath = 1 if frame in (2, 3, 4) else 0
        d.rectangle([7, 31 - breath, 25, 39], fill=outfit)
        if c["style"] == "maid":
            d.rectangle([10, 32 - breath, 18, 38], fill=rgb("#F7F5FB"))
        d.ellipse([23, 27, 34, 38], fill=hair)
        d.ellipse([25, 29, 33, 37], fill=skin)
        d.line([28, 33, 31, 33], fill=rgb("#3A2A3E"))
        out = outline_img(img, rgb(c["outline"]))
        # Floating Zzz
        od = ImageDraw.Draw(out)
        zy = 18 - (frame % 4) * 2
        od.rectangle([30, zy, 33, zy], fill=rgb("#A78BFF"))
        od.point([32, zy + 1], fill=rgb("#A78BFF"))
        od.rectangle([30, zy + 2, 33, zy + 2], fill=rgb("#A78BFF"))
        return out.resize((FW, FH), Image.NEAREST)

    # Determine facing direction
    facing = "south"
    for dk in DIR_ANGLES:
        if anim_id.endswith("_" + dk):
            facing = dk
            break
    deg = DIR_ANGLES[facing]
    rad = math.radians(deg)
    dx_face = math.sin(rad)   # +1 = facing east (screen right), -1 = facing west
    dz_face = math.cos(rad)   # +1 = facing south (camera), -1 = facing north (away)
    is_back = dz_face < -0.25
    is_side = abs(dx_face) > 0.55

    # Animation dynamics
    phase = (frame / max(1, total_frames)) * 2 * math.pi
    is_walk = anim_id.startswith("walk_") or anim_id == "carrying"
    is_sit = anim_id.startswith("sitting_") or anim_id in ("working", "writing", "eating")
    bob = int(round(-abs(math.sin(phase)) * 1.5)) if is_walk else (1 if (anim_id.startswith("idle_") and frame in (2, 3)) else 0)
    if anim_id == "celebrating" or anim_id == "dancing":
        bob = -int(round(abs(math.sin(phase)) * 3.0))
    elif anim_id == "apologizing":
        bob = 2 if frame in (2, 3, 4) else 0
    elif anim_id == "failure":
        bob = 2
    elif anim_id == "standing_up":
        bob = int(round(4 * (1.0 - frame / max(1, total_frames - 1))))

    sit_drop = 4 if is_sit else 0
    foot_y = 43  # 43 * 2 = 86..88 anchor Y!
    cx = 20

    # Legs (keep feet grounded at foot_y)
    stride = int(round(math.sin(phase) * 3.0)) if is_walk else 0
    if anim_id == "dancing":
        stride = int(round(math.sin(phase) * 2.5))
    leg_col = rgb("#F5F5FA") if c["style"] == "maid" else out_lo
    if is_sit:
        d.rectangle([cx - 5, foot_y - 3, cx - 2, foot_y], fill=leg_col)
        d.rectangle([cx + 2, foot_y - 3, cx + 5, foot_y], fill=leg_col)
        d.rectangle([cx - 5, foot_y - 1, cx - 2, foot_y + 1], fill=shoe)
        d.rectangle([cx + 2, foot_y - 1, cx + 5, foot_y + 1], fill=shoe)
    elif is_side:
        sx = int(round(dx_face * 1.0))
        d.rectangle([cx - 2 - stride + sx, foot_y - 7, cx + 1 - stride + sx, foot_y], fill=shade(leg_col, 0.85))
        d.rectangle([cx - 2 - stride + sx, foot_y - 1, cx + 2 - stride + sx, foot_y + 1], fill=shoe)
        d.rectangle([cx - 1 + stride + sx, foot_y - 7, cx + 2 + stride + sx, foot_y], fill=leg_col)
        d.rectangle([cx - 1 + stride + sx, foot_y - 1, cx + 3 + stride + sx, foot_y + 1], fill=shoe)
    else:
        d.rectangle([cx - 5, foot_y - 7 + max(0, -stride), cx - 2, foot_y], fill=leg_col)
        d.rectangle([cx - 5, foot_y - 1, cx - 2, foot_y + 1], fill=shoe)
        d.rectangle([cx + 2, foot_y - 7 + max(0, stride), cx + 5, foot_y], fill=leg_col)
        d.rectangle([cx + 2, foot_y - 1, cx + 5, foot_y + 1], fill=shoe)

    # Torso
    top = 22 + bob + sit_drop
    bw = 6 if is_side else 8
    d.rectangle([cx - bw, top, cx + bw, top + 14], fill=outfit)
    if c["style"] == "maid":
        d.polygon([(cx - bw - 1, top + 7), (cx + bw + 1, top + 7), (cx + bw + 3, top + 15), (cx - bw - 3, top + 15)], fill=outfit)
        d.line([cx - bw - 2, top + 14, cx + bw + 2, top + 14], fill=sec)
        if not is_back:
            ax = int(round(dx_face * 3))
            d.rectangle([cx - 4 + ax, top + 3, cx + 4 + ax, top + 14], fill=rgb("#F7F5FB"))
            d.rectangle([cx - 1 + ax, top + 1, cx + 1 + ax, top + 3], fill=prim)
        else:
            d.rectangle([cx - 3, top + 6, cx + 3, top + 9], fill=rgb("#F7F5FB"))
    else:
        d.rectangle([cx - bw, top + 14, cx + bw, top + 15], fill=prim)
        if not is_back:
            ax = int(round(dx_face * 3))
            d.polygon([(cx - 2 + ax, top), (cx + 2 + ax, top), (cx + ax, top + 5)], fill=acc)
            d.rectangle([cx + ax, top + 2, cx + ax + 1, top + 4], fill=sec)
        # Asymmetric coat pocket on left chest
        if not is_back and dx_face <= 0.3:
            d.rectangle([cx + 2, top + 7, cx + 4, top + 8], fill=prim)

    # Arms
    l_lift = r_lift = 0
    if is_walk:
        l_lift = -stride
        r_lift = stride
    elif anim_id in ("waving", "celebrating", "dancing", "stretching"):
        r_lift = -6 - int(round(math.sin(phase) * 2))
        if anim_id in ("celebrating", "stretching", "dancing"):
            l_lift = -6 - int(round(math.cos(phase) * 2))
    elif anim_id == "requesting_approval":
        r_lift = -7 if frame >= 1 else -2
    elif anim_id in ("working", "writing", "using_tools"):
        l_lift = -2 + (frame % 2)
        r_lift = -2 + ((frame + 1) % 2)
    elif anim_id == "idle_taunt":
        r_lift = -4 if frame in (2, 3, 4, 5) else 0

    d.rectangle([cx - bw - 3, top + 1 + l_lift, cx - bw - 1, top + 8 + l_lift], fill=outfit)
    d.rectangle([cx - bw - 3, top + 9 + l_lift, cx - bw - 1, top + 10 + l_lift], fill=skin)
    d.rectangle([cx + bw + 1, top + 1 + r_lift, cx + bw + 3, top + 8 + r_lift], fill=outfit)
    d.rectangle([cx + bw + 1, top + 9 + r_lift, cx + bw + 3, top + 10 + r_lift], fill=skin)

    # Head (2.5 heads Chibi proportions)
    ht = 4 + bob + sit_drop
    if c["style"] == "maid":
        d.rectangle([cx - 10, ht + 5, cx + 10, ht + 26], fill=hair_lo)
    d.ellipse([cx - 10, ht, cx + 10, ht + 19], fill=hair)
    if not is_back:
        fx = int(round(dx_face * 3))
        d.ellipse([cx - 7 + fx, ht + 5, cx + 7 + fx, ht + 18], fill=skin)
        d.rectangle([cx - 8, ht + 2, cx + 8, ht + 7], fill=hair)
        # Asymmetric hair highlight/part
        d.line([cx - 5, ht + 3, cx - 1, ht + 3], fill=hair_hi)
        # Eyes
        ey = ht + 11
        blink = (anim_id.startswith("idle_") and frame == 5) or anim_id in ("apologizing", "failure")
        if blink:
            d.line([cx - 5 + fx, ey + 2, cx - 2 + fx, ey + 2], fill=rgb("#2A1E30"))
            if abs(dx_face) < 0.7:
                d.line([cx + 2 + fx, ey + 2, cx + 5 + fx, ey + 2], fill=rgb("#2A1E30"))
        else:
            d.rectangle([cx - 4 + fx, ey, cx - 2 + fx, ey + 3], fill=rgb("#1E1630"))
            d.rectangle([cx - 4 + fx, ey + 1, cx - 2 + fx, ey + 3], fill=eyes_col)
            d.point([cx - 4 + fx, ey], fill=rgb("#FFFFFF"))
            if abs(dx_face) < 0.7:
                d.rectangle([cx + 2 + fx, ey, cx + 4 + fx, ey + 3], fill=rgb("#1E1630"))
                d.rectangle([cx + 2 + fx, ey + 1, cx + 4 + fx, ey + 3], fill=eyes_col)
                d.point([cx + 2 + fx, ey], fill=rgb("#FFFFFF"))
        # Mouth / reaction
        if anim_id in ("talking", "eating", "surprised", "celebrating") and frame % 2 == 1:
            d.rectangle([cx - 1 + fx, ht + 15, cx + 1 + fx, ht + 16], fill=rgb("#8E3B4E"))
    else:
        d.line([cx - 5, ht + 4, cx + 5, ht + 4], fill=hair_hi)
        if c["style"] == "maid":
            d.rectangle([cx - 3, ht + 1, cx + 3, ht + 3], fill=prim)

    if c["style"] == "maid":
        d.rectangle([cx - 7, ht + 1, cx + 7, ht + 2], fill=rgb("#FFFFFF"))
        # Asymmetric small pink ribbon on left side of headband
        d.rectangle([cx - 6, ht, cx - 4, ht + 2], fill=prim)

    # Small held props (no furniture!)
    if anim_id == "reading":
        d.rectangle([cx - 5, top + 6, cx + 5, top + 12], fill=rgb("#E8DCC8"))
        d.line([cx, top + 6, cx, top + 12], fill=sec)
    elif anim_id == "drinking":
        d.rectangle([cx + bw + 1, top + 6, cx + bw + 5, top + 10], fill=rgb("#FFFFFF"))
    elif anim_id == "eating":
        d.ellipse([cx - 4, top + 7, cx + 2, top + 11], fill=rgb("#FFF3B0"))
    elif anim_id == "carrying":
        d.rectangle([cx - 5, top + 4, cx + 5, top + 11], fill=rgb("#C9A227"))
    elif anim_id == "using_tools":
        d.line([cx + bw + 2, top + 4, cx + bw + 6, top], fill=rgb("#B8BCC8"))
    elif anim_id == "thinking" and frame % 2 == 0:
        d.rectangle([cx + 9, ht - 2, cx + 11, ht], fill=rgb("#A78BFF"))
    elif anim_id == "surprised":
        d.rectangle([cx + 10, ht - 2, cx + 11, ht + 3], fill=rgb("#FFD93D"))
        d.point([cx + 10, ht + 5], fill=rgb("#FFD93D"))

    out = outline_img(img, rgb(c["outline"]))
    return out.resize((FW, FH), Image.NEAREST)


def build_character(cid: str, cfg: dict) -> None:
    cdir = os.path.join(OUT_CHAR, cid)
    os.makedirs(cdir, exist_ok=True)

    sheet = Image.new("RGBA", (FW * COLS, FH * ROWS), (0, 0, 0, 0))
    preview = Image.new("RGBA", (180 + FW * COLS, FH * ROWS), (22, 20, 36, 255))
    pd = ImageDraw.Draw(preview)

    animations_meta = {}
    for row, anim_id, fcount, fps, atype, extra in ANIM_SPECS:
        for f in range(fcount):
            frame_img = draw_character_frame(cfg, anim_id, f, fcount)
            sheet.alpha_composite(frame_img, (f * FW, row * FH))
            preview.alpha_composite(frame_img, (180 + f * FW, row * FH))

        # Preview label & row divider
        pd.line([0, row * FH, preview.width, row * FH], fill=(45, 42, 74, 255))
        pd.text((8, row * FH + 38), f"{row:02d} {anim_id} ({fcount}f)", fill=(230, 228, 245, 255))

        meta_entry = {
            "row": row,
            "frame_count": fcount,
            "fps": fps,
            "loop": atype == "loop",
            "type": atype,
        }
        meta_entry.update(extra)
        animations_meta[anim_id] = meta_entry

    sheet_path = os.path.join(cdir, f"{cid}.png")
    sheet.save(sheet_path, optimize=True)
    preview.save(os.path.join(cdir, "preview.png"), optimize=True)

    meta = {
        "character_id": cid,
        "spritesheet": f"{cid}.png",
        "frame_width": FW,
        "frame_height": FH,
        "columns": COLS,
        "rows": ROWS,
        "max_frames_per_animation": COLS,
        "anchor": {"x": ANCHOR_X, "y": ANCHOR_Y},
        "animations": animations_meta,
    }
    with open(os.path.join(cdir, f"{cid}.json"), "w", encoding="utf-8") as fp:
        json.dump(meta, fp, indent=2, ensure_ascii=False)

    if cid == "hermes" and os.path.exists(PORTRAIT_SRC):
        shutil.copy2(PORTRAIT_SRC, os.path.join(cdir, "hermes_portrait.png"))

    print(f"Built {cid}: {sheet.size[0]}x{sheet.size[1]}, {len(animations_meta)} animations")


if __name__ == "__main__":
    for char_id, char_cfg in CHARS.items():
        build_character(char_id, char_cfg)
