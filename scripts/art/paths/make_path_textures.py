"""Tileable shape textures of the procedural paths (PATH-PROC-01). Only numpy and Pillow.

Usage: python scripts/art/paths/make_path_textures.py <folder>, then pack_path_textures.gd,
which writes godot/assets/environment/paths/*.res.
Makes <material>_{shape,relief}.png, one pair for each material:
  shape   R distance to the joint (F2 - F1), G tone of the stone, BA vector to its centre
  relief  RG slope of the surface, B grain, A wear
Colours are not here: they belong to the path style, so one shape serves many looks.
A new material (sand, gravel, snow) is one more entry in MATERIALS and in path_style.gd.
"""
import os
import sys
import numpy as np
from PIL import Image

N = 1024
OUT = sys.argv[1] if len(sys.argv) > 1 else "."


def noise(cells, seed, x, y):
    """Value noise that repeats after `cells`; x and y run from 0 to 1."""
    g = np.random.default_rng(seed).random((cells, cells))
    fx, fy = x * cells, y * cells
    ix, iy = np.floor(fx).astype(int), np.floor(fy).astype(int)
    tx, ty = fx - ix, fy - iy
    tx, ty = tx * tx * (3 - 2 * tx), ty * ty * (3 - 2 * ty)
    at = lambda i, j: g[j % cells, i % cells]
    return (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty


def fbm(cells, seed, x, y, octaves=4):
    v, a, s = 0.0, 0.5, 0.0
    for o in range(octaves):
        v, s, a, cells = v + a * noise(cells, seed + o, x, y), s + a, a * 0.5, cells * 2
    return v / s


def material(cells, jitter, warp, dome, seed, kind):
    y, x = np.mgrid[0:N, 0:N].astype(np.float32) / N
    px = x * cells + (fbm(cells, seed + 10, x, y) - 0.5) * warp
    py = y * cells + (fbm(cells, seed + 20, x, y) - 0.5) * warp
    rng = np.random.default_rng(seed)
    ox, oy, tone = (rng.random((cells, cells)) for _ in range(3))
    ix, iy = np.floor(px).astype(int), np.floor(py).astype(int)
    d1, d2 = np.full((N, N), 9.0), np.full((N, N), 9.0)
    cx, cy, t = np.zeros((N, N)), np.zeros((N, N)), np.zeros((N, N))
    for j in range(-2, 3):
        for i in range(-2, 3):
            a, b = ix + i, iy + j
            qx = a + 0.5 + (ox[b % cells, a % cells] - 0.5) * jitter
            qy = b + 0.5 + (oy[b % cells, a % cells] - 0.5) * jitter
            d = np.hypot(qx - px, qy - py)
            near = d < d1
            d2 = np.where(near, d1, np.minimum(d2, d))
            for old, new in ((cx, qx - px), (cy, qy - py), (t, tone[b % cells, a % cells])):
                old[near] = new[near]
            d1 = np.where(near, d, d1)
    edge = np.clip(d2 - d1, 0, 1)
    fine = fbm(cells * 8, seed + 30, x, y, 3)
    grain = fbm(cells * 4, seed + 40, x, y, 4)
    k = np.clip(edge / dome, 0, 1)
    h = k * k * (3 - 2 * k) * (0.80 + 0.20 * fine)
    if kind == "earth":
        # Packed earth: soft ground with a few stones pressed into it. No whole stones.
        soft = fbm(cells, seed + 50, x, y, 5)
        pebble = (t > 0.84) * k
        h, edge = soft * 0.5 + pebble * 0.6, soft
        t = np.where(t > 0.84, 0.8 + 0.2 * k, soft * 0.75)
        cx, cy = cx * 0, cy * 0
    slope = lambda axis: (np.roll(h, -1, axis) - np.roll(h, 1, axis)) * 0.5 * N / cells
    wear = noise(cells * 2, seed + 60, x, y)
    pack = lambda *ch: Image.fromarray((np.clip(np.stack(ch, -1), 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
    return (pack(edge, t, cx * 0.5 + 0.5, cy * 0.5 + 0.5),
            pack(slope(1) * 0.08 + 0.5, slope(0) * 0.08 + 0.5, grain, wear))


MATERIALS = {
    "stone": dict(cells=10, jitter=0.85, warp=0.55, dome=0.16, seed=7, kind="stone"),
    "earth": dict(cells=24, jitter=0.95, warp=0.60, dome=0.40, seed=31, kind="earth"),
    "gravel": dict(cells=26, jitter=0.95, warp=0.40, dome=0.45, seed=53, kind="stone"),
}

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name, spec in MATERIALS.items():
        for suffix, img in zip(("shape", "relief"), material(**spec)):
            img.save(os.path.join(OUT, f"{name}_{suffix}.png"), optimize=True)
            print(name, suffix)
