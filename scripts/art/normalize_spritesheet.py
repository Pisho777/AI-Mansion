#!/usr/bin/env python3
"""
Reusable Spritesheet Normalizer for AI MANSION (Godot 4.7).
Converts irregular / arbitrary-resolution character spritesheets into the
Definitive Specification: 960 x 3936 px RGBA PNG (12 columns x 41 rows of
80 x 96 px frames, bottom-center anchored at (40, 88), no margins/spacing).

Usage:
  python scripts/art/normalize_spritesheet.py \
      --input godot/assets/characters/master/master.png \
      --output godot/assets/characters/master/master.png \
      --json godot/assets/characters/master/master.json
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
from PIL import Image, ImageDraw

FRAME_W = 80
FRAME_H = 96
COLS = 12
ROWS = 41
SHEET_W = FRAME_W * COLS   # 960
SHEET_H = FRAME_H * ROWS   # 3936
ANCHOR_X = 40
ANCHOR_Y = 88


def extract_row_col_frames(im: Image.Image, alpha_thresh: int = 12) -> list[list[Image.Image]]:
    """Detects horizontal animation rows and vertical sprite frames by alpha projection."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    row_has = [any(px[x, y][3] > alpha_thresh for x in range(w)) for y in range(h)]
    bands_y: list[tuple[int, int]] = []
    in_b = False
    start = 0
    for y, has in enumerate(row_has):
        if has and not in_b:
            start = y
            in_b = True
        elif not has and in_b:
            if y - start >= 8:
                bands_y.append((start, y))
            in_b = False
    if in_b and h - start >= 8:
        bands_y.append((start, h))

    rows_frames: list[list[Image.Image]] = []
    for y0, y1 in bands_y:
        col_has = [any(px[x, y][3] > alpha_thresh for y in range(y0, y1)) for x in range(w)]
        bands_x: list[tuple[int, int]] = []
        in_x = False
        sx = 0
        for x, has in enumerate(col_has):
            if has and not in_x:
                sx = x
                in_x = True
            elif not has and in_x:
                if x - sx >= 6:
                    bands_x.append((sx, x))
                in_x = False
        if in_x and w - sx >= 6:
            bands_x.append((sx, w))

        frames: list[Image.Image] = []
        for x0, x1 in bands_x:
            crop = rgba.crop((x0, y0, x1, y1))
            bbox = crop.getbbox()
            if bbox:
                crop = crop.crop(bbox)
            frames.append(crop)
        rows_frames.append(frames)
    return rows_frames


def paste_anchored_frame(sheet: Image.Image, row_idx: int, col_idx: int, sprite: Image.Image) -> None:
    """Places sprite inside cell (col_idx, row_idx) anchored at (ANCHOR_X, ANCHOR_Y)."""
    if row_idx < 0 or row_idx >= ROWS or col_idx < 0 or col_idx >= COLS:
        return
    sw, sh = sprite.size
    # If a frame is wider/taller than 80x88 (e.g. lying down sleeping frame), scale down with NEAREST only if needed
    max_w = FRAME_W - 4
    max_h = ANCHOR_Y - 2
    if sw > max_w or sh > max_h:
        scale = min(max_w / float(sw), max_h / float(sh))
        nw = max(1, int(round(sw * scale)))
        nh = max(1, int(round(sh * scale)))
        sprite = sprite.resize((nw, nh), Image.Resampling.NEAREST)
        sw, sh = sprite.size

    cell_x0 = col_idx * FRAME_W
    cell_y0 = row_idx * FRAME_H
    dx = cell_x0 + ANCHOR_X - (sw // 2)
    dy = cell_y0 + ANCHOR_Y - sh
    sheet.paste(sprite, (dx, dy), sprite)


def build_41_row_mapping(raw_rows: list[list[Image.Image]]) -> dict[int, list[Image.Image]]:
    """
    Maps either an already-41-row sheet or a compact 23-row sheet onto
    all 41 official rows (0..40) of the AI MANSION definitive specification.
    """
    n = len(raw_rows)
    if n >= 41:
        return {r: raw_rows[r][:COLS] for r in range(41)}

    def pick(r_idx: int, indices: list[int]) -> list[Image.Image]:
        if r_idx >= n or not raw_rows[r_idx]:
            return raw_rows[0][:1] if raw_rows else []
        src = raw_rows[r_idx]
        return [src[i % len(src)] for i in indices]

    def pick_pair(pairs: list[tuple[int, int]]) -> list[Image.Image]:
        out: list[Image.Image] = []
        for r_idx, c_idx in pairs:
            if r_idx < n and raw_rows[r_idx]:
                src = raw_rows[r_idx]
                out.append(src[c_idx % len(src)])
        return out

    mapping: dict[int, list[Image.Image]] = {
        0:  pick(0,  [0, 1, 2, 3, 6, 7]),
        1:  pick(1,  [0, 1, 2, 3, 4, 5]),
        2:  pick(2,  [1, 2, 3, 4, 5, 6]),
        3:  pick(3,  [0, 1, 2, 3, 4, 5]),
        4:  pick(4,  [0, 1, 2, 3, 4, 5]),
        5:  pick(5,  [0, 1, 2, 3, 4, 5]),
        6:  pick(6,  [0, 1, 2, 3, 4, 5]),
        7:  pick(7,  [0, 1, 2, 3, 4, 5]),
        8:  pick_pair([(2, 10), (0, 9), (0, 10), (16, 0), (16, 1), (16, 2), (16, 3), (2, 10)]),
        9:  pick(1,  [0, 1, 2, 3, 4, 5, 6, 7]),
        10: pick(2,  [0, 1, 2, 3, 4, 5, 6, 7]),
        11: pick(3,  [1, 2, 3, 4, 5, 6, 7, 8]),
        12: pick(4,  [1, 2, 3, 4, 5, 6, 7, 8]),
        13: pick(9,  [0, 1, 2, 3, 4, 5, 6, 7]),
        14: pick(5,  [1, 2, 3, 4, 5, 6, 7, 8]),
        15: pick(6,  [1, 2, 3, 4, 5, 6, 7, 8]),
        16: pick(7,  [1, 2, 3, 4, 5, 6, 7, 8]),
        17: pick(10, [0, 1, 2, 3, 4, 5]),
        18: pick(11, [2, 2, 2, 2]),
        19: pick(11, [3, 4, 3, 4]),
        20: pick(11, [0, 1, 6, 7]),
        21: pick(11, [5, 5, 5, 5]),
        22: pick(12, [0, 1, 2, 3, 4, 5]),
        23: pick(13, [0, 1, 2, 3, 4, 5]),
        24: pick(14, [0, 1, 2, 3, 4, 5]),
        25: pick_pair([(14, 4), (14, 5), (14, 6), (14, 7), (14, 8), (13, 2)]),
        26: pick(15, [0, 1, 2, 3, 4, 5]),
        27: pick(16, [0, 1, 2, 3, 0, 1, 2, 3]),
        28: pick(16, [0, 2, 4, 5, 6, 7]),
        29: pick_pair([(16, 4), (16, 5), (16, 6), (16, 7), (16, 8), (17, 0)]),
        30: pick(17, [3, 4, 5, 6, 7, 8]),
        31: pick_pair([(22, 0), (22, 1), (22, 6), (22, 7), (22, 8), (22, 9), (22, 6), (22, 7)]),
        32: pick(18, [0, 1, 2, 3, 4, 5]),
        33: pick(18, [2, 3, 4, 5, 6, 7]),
        34: pick(19, [0, 1, 2, 3, 4, 5]),
        35: pick(20, [0, 1, 2, 3, 4, 5]),
        36: pick_pair([(18, 8), (20, 3), (20, 4), (20, 5), (20, 6), (20, 7)]),
        37: pick(21, [0, 1, 2, 3, 4, 5]),
        38: pick(21, [3, 4, 5, 6, 7, 8]),
        39: pick_pair([(22, 2), (22, 3), (22, 4), (22, 5), (22, 2)]),
        40: pick(22, [0, 1, 4, 5, 6, 7, 8, 9, 10, 11]),
    }
    return mapping


def normalize_sheet(input_path: str, output_path: str, json_path: str | None = None, backup_dir: str | None = None) -> None:
    if backup_dir:
        os.makedirs(backup_dir, exist_ok=True)
        shutil.copy2(input_path, os.path.join(backup_dir, os.path.basename(input_path) + ".raw_backup.png"))

    im = Image.open(input_path).convert("RGBA")
    raw_rows = extract_row_col_frames(im)
    mapped = build_41_row_mapping(raw_rows)

    out_sheet = Image.new("RGBA", (SHEET_W, SHEET_H), (0, 0, 0, 0))
    for r_idx in range(ROWS):
        frames = mapped.get(r_idx, [])
        for c_idx, spr in enumerate(frames[:COLS]):
            paste_anchored_frame(out_sheet, r_idx, c_idx, spr)

    out_sheet.save(output_path)
    print(f"Saved normalized spritesheet: {output_path} ({out_sheet.size[0]}x{out_sheet.size[1]})")

    # Sync frame_count in JSON if present
    if json_path and os.path.exists(json_path):
        with open(json_path, "r", encoding="utf-8") as f:
            meta = json.load(f)
        for anim_name, anim_cfg in meta.get("animations", {}).items():
            r_idx = int(anim_cfg.get("row", 0))
            if r_idx in mapped and len(mapped[r_idx]) > 0:
                anim_cfg["frame_count"] = min(COLS, len(mapped[r_idx]))
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, indent=2)
        print(f"Synced frame counts in: {json_path}")

    # Generate quick visual preview strip of key rows
    preview_path = os.path.join(os.path.dirname(output_path), "preview.png")
    prev = Image.new("RGBA", (FRAME_W * 8, FRAME_H * 6), (26, 26, 40, 255))
    key_rows = [0, 1, 3, 13, 20, 22]
    for pr, r_idx in enumerate(key_rows):
        row_crop = out_sheet.crop((0, r_idx * FRAME_H, FRAME_W * 8, (r_idx + 1) * FRAME_H))
        prev.paste(row_crop, (0, pr * FRAME_H), row_crop)
    prev.save(preview_path)
    print(f"Saved preview: {preview_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Normalize character spritesheet to 960x3936 (80x96, 12x41).")
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--json", default=None)
    parser.add_argument("--backup-dir", default=None)
    args = parser.parse_args()
    normalize_sheet(args.input, args.output, args.json, args.backup_dir)


if __name__ == "__main__":
    main()
