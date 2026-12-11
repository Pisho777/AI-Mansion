#!/usr/bin/env python3
"""
Reusable glTF 2.0 Asset Importer for AI MANSION (Godot 4.7).

Scans a source directory of .gltf + .bin + texture files, categorizes each asset
by its name/function, and packs each into a self-contained .glb (or copies raw
glTF + dependencies) into the target Godot assets directory.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import struct
from pathlib import Path

CATEGORY_RULES: list[tuple[str, list[str], str]] = [
    ("trees", ["tree", "pine", "oak", "birch", "willow", "palm", "spruce", "cedar"], "Arvore / Vegetacao alta"),
    ("bushes", ["bush", "shrub", "hedge"], "Arbusto / Cerca viva"),
    ("flowers", ["flower", "petal", "blossom", "rose", "lily", "tulip"], "Flor / Petala decorativa"),
    ("foliage", ["grass", "clover", "fern", "plant", "mushroom", "moss", "vine", "ivy", "weed", "reed"], "Folhagem rasteira / Planta / Cogumelo"),
    ("rocks", ["rockpath", "rock", "pebble", "stone", "boulder", "cliff"], "Rocha / Pedra / Caminho"),
    ("furniture", ["chair", "table", "desk", "bed", "sofa", "couch", "bench", "bookshelf", "cabinet", "shelf", "wardrobe"], "Mobiliario"),
    ("lighting", ["lamp", "chandelier", "lantern", "torch", "candle", "sconce"], "Iluminacao"),
    ("architecture", ["wall", "door", "window", "pillar", "column", "stair", "fence", "gate", "roof", "floor"], "Arquitetura / Estrutura"),
    ("decor", ["painting", "statue", "vase", "pot", "globe", "piano", "clock", "mirror", "rug", "curtain"], "Decoracao"),
]


def to_snake_case(name: str) -> str:
    s = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", name)
    s = re.sub(r"[^a-zA-Z0-9]+", "_", s)
    return s.strip("_").lower()


def classify_asset(stem: str) -> tuple[str, str]:
    lower = stem.lower()
    for category, keywords, role_desc in CATEGORY_RULES:
        if any(kw in lower for kw in keywords):
            return category, role_desc
    return "misc", "Asset generico"


def pad4(data: bytearray, pad_byte: bytes) -> None:
    rem = len(data) % 4
    if rem:
        data.extend(pad_byte * (4 - rem))


def guess_mime(filename: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext == ".png":
        return "image/png"
    if ext in (".jpg", ".jpeg"):
        return "image/jpeg"
    if ext == ".webp":
        return "image/webp"
    return "application/octet-stream"


def pack_gltf_to_glb(gltf_path: Path, out_glb_path: Path) -> list[str]:
    source_dir = gltf_path.parent
    gltf = json.loads(gltf_path.read_text(encoding="utf-8"))

    buffers = gltf.get("buffers", [])
    if len(buffers) > 1:
        raise ValueError(f"{gltf_path.name} has {len(buffers)} buffers; expected <= 1")

    bin_data = bytearray()
    if buffers:
        buf = buffers[0]
        if "uri" in buf:
            bin_path = source_dir / buf["uri"]
            if not bin_path.exists():
                raise FileNotFoundError(f"Missing .bin file: {bin_path}")
            bin_data.extend(bin_path.read_bytes())
            del buf["uri"]
        pad4(bin_data, b"\x00")

    buffer_views = gltf.setdefault("bufferViews", [])
    used_images: list[str] = []

    for img in gltf.get("images", []):
        uri = img.get("uri")
        if not uri or uri.startswith("data:"):
            continue
        img_path = source_dir / uri
        if not img_path.exists():
            raise FileNotFoundError(f"Missing texture {img_path} referenced by {gltf_path.name}")
        used_images.append(uri)

        img_bytes = img_path.read_bytes()
        offset = len(bin_data)
        bin_data.extend(img_bytes)
        pad4(bin_data, b"\x00")

        bv_index = len(buffer_views)
        buffer_views.append({
            "buffer": 0,
            "byteOffset": offset,
            "byteLength": len(img_bytes),
        })
        del img["uri"]
        img["bufferView"] = bv_index
        img["mimeType"] = guess_mime(uri)

    if buffers:
        buffers[0]["byteLength"] = len(bin_data)
    elif len(bin_data) > 0:
        gltf["buffers"] = [{"byteLength": len(bin_data)}]

    json_bytes = bytearray(json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    pad4(json_bytes, b" ")

    has_bin = len(bin_data) > 0
    total_len = 12 + 8 + len(json_bytes) + ((8 + len(bin_data)) if has_bin else 0)

    out_glb_path.parent.mkdir(parents=True, exist_ok=True)
    with out_glb_path.open("wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        if has_bin:
            f.write(struct.pack("<II", len(bin_data), 0x004E4942))
            f.write(bin_data)

    return used_images


def copy_gltf_with_deps(gltf_path: Path, out_dir: Path, out_stem: str) -> list[str]:
    source_dir = gltf_path.parent
    gltf = json.loads(gltf_path.read_text(encoding="utf-8"))
    out_dir.mkdir(parents=True, exist_ok=True)

    for idx, buf in enumerate(gltf.get("buffers", [])):
        uri = buf.get("uri")
        if uri and not uri.startswith("data:"):
            src_bin = source_dir / uri
            if not src_bin.exists():
                raise FileNotFoundError(f"Missing .bin: {src_bin}")
            dst_bin_name = f"{out_stem}.bin" if idx == 0 else f"{out_stem}_{idx}.bin"
            shutil.copy2(src_bin, out_dir / dst_bin_name)
            buf["uri"] = dst_bin_name

    used_images: list[str] = []
    tex_dir = out_dir / "textures"
    for img in gltf.get("images", []):
        uri = img.get("uri")
        if uri and not uri.startswith("data:"):
            src_img = source_dir / uri
            if not src_img.exists():
                raise FileNotFoundError(f"Missing texture: {src_img}")
            tex_dir.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src_img, tex_dir / src_img.name)
            img["uri"] = f"textures/{src_img.name}"
            used_images.append(uri)

    (out_dir / f"{out_stem}.gltf").write_text(json.dumps(gltf, indent=2, ensure_ascii=False), encoding="utf-8")
    return used_images


def main() -> int:
    parser = argparse.ArgumentParser(description="Import and categorize glTF 2.0 assets into Godot.")
    parser.add_argument("--source", required=True, help="Source folder containing .gltf, .bin, and textures")
    parser.add_argument("--dest", required=True, help="Destination root folder in Godot assets")
    parser.add_argument("--mode", choices=["glb", "copy"], default="glb", help="Pack as self-contained .glb (default) or copy .gltf+.bin+textures")
    parser.add_argument("--dry-run", action="store_true", help="Print categorization plan without writing files")
    args = parser.parse_args()

    src = Path(args.source)
    dst = Path(args.dest)
    if not src.is_dir():
        raise SystemExit(f"Source directory does not exist: {src}")

    gltf_files = sorted(src.glob("*.gltf"))
    if not gltf_files:
        raise SystemExit(f"No .gltf files found in: {src}")

    manifest: list[dict] = []
    counts: dict[str, int] = {}

    for gltf_path in gltf_files:
        category, role = classify_asset(gltf_path.stem)
        slug = to_snake_case(gltf_path.stem)
        counts[category] = counts.get(category, 0) + 1

        if args.mode == "glb":
            target = dst / category / f"{slug}.glb"
            deps = [] if args.dry_run else pack_gltf_to_glb(gltf_path, target)
        else:
            target = dst / category / f"{slug}.gltf"
            deps = [] if args.dry_run else copy_gltf_with_deps(gltf_path, dst / category, slug)

        manifest.append({
            "source_gltf": gltf_path.name,
            "slug": slug,
            "category": category,
            "role": role,
            "target": str(target),
            "textures": deps,
        })
        if args.dry_run:
            print(f"[DRY-RUN] {gltf_path.name} -> {category}/{target.name} ({role})")

    if not args.dry_run:
        dst.mkdir(parents=True, exist_ok=True)
        manifest_path = dst / "import_manifest.json"
        manifest_path.write_text(json.dumps({"total": len(manifest), "categories": counts, "assets": manifest}, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Imported {len(manifest)} assets ({args.mode}) into {dst}")
        for cat, cnt in sorted(counts.items()):
            print(f"  - {cat}: {cnt}")
        print(f"Manifest: {manifest_path}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
