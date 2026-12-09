#!/usr/bin/env python3
"""
Validação de assets artísticos — AI MANSION
Verifica dimensões, transparência e consistência dos arquivos gerados.
"""

from PIL import Image
import os
import sys

BASE = "D:/Github/AI MANSION/art-production"

def check_image(path, expected_w, expected_h, label):
    """Valida dimensões e modo de uma imagem."""
    if not os.path.exists(path):
        print(f"[FALTA] {label}: {path} não encontrado")
        return False
    img = Image.open(path)
    w, h = img.size
    mode = img.mode
    ok = True
    if w != expected_w or h != expected_h:
        print(f"[ERRO] {label}: esperado {expected_w}x{expected_h}, obtido {w}x{h}")
        ok = False
    if mode != "RGBA":
        print(f"[AVISO] {label}: modo {mode}, esperado RGBA")
    if ok:
        print(f"[OK] {label}: {w}x{h} ({mode})")
    return ok


def count_transparent_pixels(path):
    """Conta pixels totalmente transparentes."""
    img = Image.open(path).convert("RGBA")
    px = img.load()
    w, h = img.size
    transparent = 0
    total = w * h
    for y in range(h):
        for x in range(w):
            if px[x, y][3] == 0:
                transparent += 1
    return transparent, total


def main():
    print("=== Validação de Assets Artísticos — AI MANSION ===\n")

    results = []

    # ── Spritesheets ──
    print("--- Spritesheets ---")
    master_ok = check_image(
        f"{BASE}/spritesheets/master.png", 192, 384, "Spritesheet Master"
    )
    hermes_ok = check_image(
        f"{BASE}/spritesheets/hermes.png", 192, 256, "Spritesheet Hermes"
    )
    results.append(("Spritesheet Master", master_ok))
    results.append(("Spritesheet Hermes", hermes_ok))

    # Verificar transparência nos spritesheets
    for name in ["master", "hermes"]:
        path = f"{BASE}/spritesheets/{name}.png"
        t, total = count_transparent_pixels(path)
        pct = (t / total) * 100
        print(f"   {name}: {t}/{total} pixels transparentes ({pct:.1f}%)")

    # ── Retratos ──
    print("\n--- Retratos Visual Novel ---")
    expressions = ["neutral", "happy", "surprised", "irritated", "sad", "thinking", "talking"]
    for char in ["master", "hermes"]:
        for expr in expressions:
            path = f"{BASE}/portraits/{char}/{expr}.png"
            ok = check_image(path, 1024, 1536, f"Retrato {char}/{expr}")
            results.append((f"Retrato {char}/{expr}", ok))
            t, total = count_transparent_pixels(path)
            pct = (t / total) * 100
            print(f"   {char}/{expr}: {t}/{total} pixels transparentes ({pct:.1f}%)")

    # ── Texturas ──
    print("\n--- Texturas Pixel Art ---")
    textures = [
        ("floor_wood_32.png", 32, 32),
        ("floor_wood_64.png", 64, 64),
        ("wall_stone_32.png", 32, 32),
        ("wall_stone_64.png", 64, 64),
        ("carpet_red_32.png", 32, 32),
        ("carpet_red_64.png", 64, 64),
        ("grass_32.png", 32, 32),
        ("grass_64.png", 64, 64),
        ("water_32.png", 32, 32),
        ("water_64.png", 64, 64),
    ]
    for fname, w, h in textures:
        path = f"{BASE}/exports/textures/{fname}"
        ok = check_image(path, w, h, f"Textura {fname}")
        results.append((f"Textura {fname}", ok))

    # ── Scripts ──
    print("\n--- Scripts de geração ---")
    scripts = [
        "scripts/art/generate_pixel_art.py",
        "scripts/art/generate_godot_textures.py",
        "scripts/art/blender_build_mansion_assets.py",
    ]
    for script in scripts:
        path = f"D:/Github/AI MANSION/{script}"
        ok = os.path.exists(path)
        print(f"[{'OK' if ok else 'FALTA'}] {script}")
        results.append((f"Script {script}", ok))

    # ── Documentação ──
    print("\n--- Documentação ---")
    docs = [
        f"{BASE}/documentation/ASSET_SPECIFICATION.md",
    ]
    for doc in docs:
        ok = os.path.exists(doc)
        print(f"[{'OK' if ok else 'FALTA'}] {doc}")
        results.append((f"Doc {doc}", ok))

    # ── Resumo ──
    print("\n=== Resumo da Validação ===")
    passed = sum(1 for _, ok in results if ok)
    failed = sum(1 for _, ok in results if not ok)
    print(f"Aprovados: {passed}")
    print(f"Falhas: {failed}")
    print(f"Total: {len(results)}")

    if failed > 0:
        print("\nItens com falha:")
        for name, ok in results:
            if not ok:
                print(f"  - {name}")
        sys.exit(1)
    else:
        print("\nTodos os assets validados com sucesso!")


if __name__ == "__main__":
    main()
