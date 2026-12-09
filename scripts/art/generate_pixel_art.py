#!/usr/bin/env python3
"""
AI MANSION — Pixel Art Asset Generator
Gera spritesheets 48x64 px para personagens 2D em Godot 4.7 (isométrico)
e retratos 1024x1536 px para Visual Novel.

Execução:
    python scripts/art/generate_pixel_art.py
"""

from PIL import Image, ImageDraw
import os

# ── Dimensões conforme especificação (GODOT-ASSET-SPECIFICATION.md) ──
FRAME_W, FRAME_H = 48, 64      # 48 x 64 px por frame
COLUMNS = 4                    # 4 colunas por animação (down, up, right, left)
SPRITE_SHEET_W = FRAME_W * COLUMNS  # 192 px

# ── Cores (paleta pixel art limitada) ──
BLACK = (16, 16, 20)
WHITE = (240, 240, 240)
SKIN_LIGHT = (255, 220, 180)
SKIN_SHADOW = (210, 170, 120)
HAIR_MASTER = (40, 30, 50)
HAIR_HERMES = (60, 80, 120)
CLOTHES_MASTER = (60, 90, 140)   # Azul escuro
CLOTHES_HERMES = (140, 80, 60)   # Vermelho/terracota
ACCENT_MASTER = (200, 220, 255)  # Azul claro
ACCENT_HERMES = (255, 180, 140)  # Pêssego claro

OUT_DIR = "D:/Github/AI MANSION/art-production"


def new_transparent_canvas(w: int, h: int) -> Image.Image:
    """Cria canvas RGBA transparente."""
    return Image.new("RGBA", (w, h), (0, 0, 0, 0))


def draw_rounded_rect(d: ImageDraw.ImageDraw, x0, y0, x1, y1, r, fill):
    """Desenha retângulo com arredondamento simples."""
    d.rounded_rectangle([x0, y0, x1, y1], radius=r, fill=fill)


def draw_character_frame(
    img: Image.Image,
    cx: int,
    cy: int,
    hair_color: tuple,
    clothes_color: tuple,
    accent_color: tuple,
    action: str,
    direction: str,
    frame_idx: int,
):
    """
    Desenha um frame de personagem 48x64 px.
    cx, cy = canto superior esquerdo do frame na spritesheet.
    """
    d = ImageDraw.Draw(img)

    # --- Cabeça ---
    head_r = 10
    head_y = cy + 8
    head_x = cx + FRAME_W // 2 - head_r
    d.ellipse([head_x, head_y, head_x + head_r * 2, head_y + head_r * 2], fill=SKIN_LIGHT)
    d.ellipse([head_x, head_y, head_x + head_r * 2, head_y + head_r * 2], outline=SKIN_SHADOW)

    # Cabelo
    hair_y = head_y - 4
    d.ellipse([head_x - 2, hair_y, head_x + head_r * 2 + 2, hair_y + head_r * 2], fill=hair_color)

    # Olhos (dois pixels)
    eye_y = head_y + 4
    d.point([cx + FRAME_W // 2 - 3, eye_y], fill=BLACK)
    d.point([cx + FRAME_W // 2 + 2, eye_y], fill=BLACK)

    # Boca
    d.point([cx + FRAME_W // 2, head_y + 9], fill=BLACK)

    # --- Corpo ---
    body_w = 14
    body_h = 20
    body_x = cx + FRAME_W // 2 - body_w // 2
    body_y = head_y + head_r * 2
    draw_rounded_rect(d, body_x, body_y, body_x + body_w, body_y + body_h, 3, clothes_color)

    # --- Braços (simples retângulos) ---
    arm_w = 6
    arm_h = 14
    if direction in ("down", "side"):
        # braço esquerdo
        d.rectangle([body_x - arm_w, body_y + 2, body_x, body_y + arm_h], fill=clothes_color)
        # braço direito
        d.rectangle([body_x + body_w, body_y + 2, body_x + body_w + arm_w, body_y + arm_h], fill=clothes_color)
    else:
        # braços para cima (walk up / idle up)
        d.rectangle([body_x - 2, body_y - 6, body_x + 2, body_y + 2], fill=clothes_color)
        d.rectangle([body_x + body_w - 2, body_y - 6, body_x + body_w + 2, body_y + 2], fill=clothes_color)

    # --- Pernas ---
    leg_w = 8
    leg_h = 14
    leg_y = body_y + body_h
    d.rectangle([body_x + 2, leg_y, body_x + 2 + leg_w, leg_y + leg_h], fill=SKIN_LIGHT)
    d.rectangle([body_x + body_w - 2 - leg_w, leg_y, body_x + body_w - 2, leg_y + leg_h], fill=SKIN_LIGHT)

    # --- Pés ---
    foot_w = 12
    foot_h = 6
    foot_y = leg_y + leg_h
    d.rectangle([body_x, foot_y, body_x + foot_w, foot_y + foot_h], fill=BLACK)
    d.rectangle([body_x + body_w - foot_w, foot_y, body_x + body_w, foot_y + foot_h], fill=BLACK)

    # --- Detalhes por ação ---
    if action == "walk":
        # Posição das pernas alterna entre frames
        offset = (frame_idx % 2) * 2
        d.rectangle([body_x + 2 + offset, leg_y, body_x + 2 + leg_w + offset, leg_y + leg_h], fill=SKIN_LIGHT)
        d.rectangle([body_x + body_w - 2 - leg_w - offset, leg_y, body_x + body_w - 2 - offset, leg_y + leg_h], fill=SKIN_LIGHT)
    elif action == "work":
        # Ferramenta no braço direito (caneta / clipe)
        tool_color = accent_color
        d.rectangle([body_x + body_w, body_y + 6, body_x + body_w + 4, body_y + 10], fill=tool_color)
    elif action == "interact":
        # Mãos estendidas para frente
        d.rectangle([body_x + body_w, body_y + body_h // 2, body_x + body_w + 8, body_y + body_h // 2 + 4], fill=SKIN_LIGHT)
    elif action == "sit":
        # Pernas dobradas
        d.rectangle([body_x + 2, leg_y - 4, body_x + 2 + leg_w, leg_y], fill=SKIN_LIGHT)
        d.rectangle([body_x + body_w - 2 - leg_w, leg_y - 4, body_x + body_w - 2, leg_y], fill=SKIN_LIGHT)
    elif action == "sleep":
        # Olhos fechados
        d.line([cx + FRAME_W // 2 - 3, eye_y, cx + FRAME_W // 2 - 1, eye_y], fill=BLACK)
        d.line([cx + FRAME_W // 2 + 2, eye_y, cx + FRAME_W // 2 + 4, eye_y], fill=BLACK)
        # Boca relaxada
        d.point([cx + FRAME_W // 2, head_y + 9], fill=SKIN_SHADOW)


def build_spritesheet(
    character: str,
    hair_color: tuple,
    clothes_color: tuple,
    accent_color: tuple,
    actions: list[str],
    directions: list[str] = ["down", "up", "right", "left"],
    frames_per_action: int = 4,
):
    """Constrói uma spritesheet completa para um personagem."""
    # Cada ação ocupa uma linha; cada linha tem 4 colunas (direções)
    rows = len(actions)
    sheet_w = FRAME_W * COLUMNS
    sheet_h = FRAME_H * rows
    sheet = new_transparent_canvas(sheet_w, sheet_h)

    for action_idx, action in enumerate(actions):
        row_y = action_idx * FRAME_H
        for direction_idx, direction in enumerate(directions):
            col_x = direction_idx * FRAME_W
            for frame_idx in range(frames_per_action):
                # Todas as 4 colunas usam o mesmo frame (direção é a coluna)
                draw_character_frame(
                    sheet,
                    col_x,
                    row_y,
                    hair_color,
                    clothes_color,
                    accent_color,
                    action,
                    direction,
                    frame_idx,
                )

    out_path = os.path.join(OUT_DIR, "spritesheets", f"{character}.png")
    sheet.save(out_path)
    print(f"[OK] Spritesheet salva: {out_path} ({sheet_w}x{sheet_h})")
    return sheet


def build_portrait(character: str, expression: str, hair_color: tuple, clothes_color: tuple, accent_color: tuple):
    """Constrói um retrato 1024x1536 px para Visual Novel."""
    W, H = 1024, 1536
    img = new_transparent_canvas(W, H)
    d = ImageDraw.Draw(img)

    # Fundo escuro suave (transparente com vignette)
    for i in range(H):
        alpha = int(30 * (i / H))
        d.rectangle([0, i, W, i + 1], fill=(0, 0, 0, alpha))

    # --- Cabeça ---
    head_r = 220
    head_cx = W // 2
    head_cy = H // 3 + 50
    d.ellipse(
        [head_cx - head_r, head_cy - head_r, head_cx + head_r, head_cy + head_r],
        fill=SKIN_LIGHT,
        outline=SKIN_SHADOW,
    )

    # Cabelo (cascata por trás da cabeça)
    d.ellipse(
        [head_cx - head_r - 30, head_cy - head_r - 40, head_cx + head_r + 30, head_cy + head_r + 40],
        fill=hair_color,
    )

    # Olhos
    eye_y = head_cy - 30
    d.ellipse([head_cx - 80, eye_y, head_cx - 40, eye_y + 40], fill=BLACK)
    d.ellipse([head_cx + 40, eye_y, head_cx + 80, eye_y + 40], fill=BLACK)
    # Brilho nos olhos
    d.ellipse([head_cx - 70, eye_y + 10, head_cx - 60, eye_y + 20], fill=WHITE)
    d.ellipse([head_cx + 50, eye_y + 10, head_cx + 60, eye_y + 20], fill=WHITE)

    # Sobrancelhas (variam por expressão)
    brow_y = head_cy - 70
    if expression == "irritated":
        d.line([head_cx - 100, brow_y - 10, head_cx - 60, brow_y + 10], fill=BLACK, width=8)
        d.line([head_cx + 60, brow_y - 10, head_cx + 100, brow_y + 10], fill=BLACK, width=8)
    elif expression == "surprised":
        d.arc([head_cx - 110, brow_y - 40, head_cx - 60, brow_y], 0, 180, fill=BLACK, width=8)
        d.arc([head_cx + 60, brow_y - 40, head_cx + 110, brow_y], 0, 180, fill=BLACK, width=8)
    elif expression == "sad":
        d.arc([head_cx - 100, brow_y, head_cx - 60, brow_y + 40], 180, 360, fill=BLACK, width=8)
        d.arc([head_cx + 60, brow_y, head_cx + 100, brow_y + 40], 180, 360, fill=BLACK, width=8)
    elif expression == "thinking":
        d.line([head_cx - 100, brow_y, head_cx - 60, brow_y - 10], fill=BLACK, width=8)
        d.line([head_cx + 60, brow_y - 10, head_cx + 100, brow_y], fill=BLACK, width=8)
    else:  # neutral, happy, talking
        d.line([head_cx - 100, brow_y, head_cx - 60, brow_y], fill=BLACK, width=6)
        d.line([head_cx + 60, brow_y, head_cx + 100, brow_y], fill=BLACK, width=6)

    # Boca (variável por expressão)
    mouth_y = head_cy + 60
    if expression == "happy":
        d.arc([head_cx - 40, mouth_y, head_cx + 40, mouth_y + 40], 0, 180, fill=BLACK, width=6)
    elif expression == "sad":
        d.arc([head_cx - 40, mouth_y, head_cx + 40, mouth_y + 40], 180, 360, fill=BLACK, width=6)
    elif expression == "surprised":
        d.ellipse([head_cx - 20, mouth_y, head_cx + 20, mouth_y + 40], outline=BLACK, width=6)
    elif expression == "irritated":
        d.line([head_cx - 30, mouth_y + 10, head_cx + 30, mouth_y + 10], fill=BLACK, width=8)
    elif expression == "talking":
        d.ellipse([head_cx - 25, mouth_y, head_cx + 25, mouth_y + 30], outline=BLACK, width=6)
    elif expression == "thinking":
        d.line([head_cx - 25, mouth_y + 5, head_cx + 25, mouth_y + 5], fill=BLACK, width=4)
    else:  # neutral
        d.line([head_cx - 25, mouth_y, head_cx + 25, mouth_y], fill=BLACK, width=4)

    # Pescoço
    neck_w = 100
    d.rectangle(
        [head_cx - neck_w // 2, head_cy + head_r, head_cx + neck_w // 2, head_cy + head_r + 80],
        fill=SKIN_LIGHT,
    )

    # Corpo (omoplatas e roupa)
    body_w = 400
    body_h = 300
    body_y = head_cy + head_r + 80
    draw_rounded_rect(d, head_cx - body_w // 2, body_y, head_cx + body_w // 2, body_y + body_h, 40, clothes_color)

    # Detalhe de roupa (acento)
    d.rectangle(
        [head_cx - 60, body_y + 20, head_cx + 60, body_y + 100],
        fill=accent_color,
    )

    # Nome da expressão no canto inferior (marca d'água sutil para identificação)
    d.text((40, H - 60), expression.upper(), fill=(100, 100, 100, 128))

    out_path = os.path.join(OUT_DIR, "portraits", character, f"{expression}.png")
    img.save(out_path)
    print(f"[OK] Retrato salvo: {out_path} ({W}x{H})")


def main():
    print("=== AI MANSION — Gerador de Assets Pixel Art ===\n")

    # ── Master character ──
    print("--- Personagem Master ---")
    build_spritesheet(
        character="master",
        hair_color=HAIR_MASTER,
        clothes_color=CLOTHES_MASTER,
        accent_color=ACCENT_MASTER,
        actions=["idle", "walk", "work", "interact", "sit", "sleep"],
    )

    for expr in ["neutral", "happy", "surprised", "irritated", "sad", "thinking", "talking"]:
        build_portrait("master", expr, HAIR_MASTER, CLOTHES_MASTER, ACCENT_MASTER)

    # ── Hermes character ──
    print("\n--- Personagem Hermes ---")
    build_spritesheet(
        character="hermes",
        hair_color=HAIR_HERMES,
        clothes_color=CLOTHES_HERMES,
        accent_color=ACCENT_HERMES,
        actions=["idle", "walk", "work", "interact"],
    )

    for expr in ["neutral", "happy", "surprised", "irritated", "sad", "thinking", "talking"]:
        build_portrait("hermes", expr, HAIR_HERMES, CLOTHES_HERMES, ACCENT_HERMES)

    print("\n=== Todos os assets 2D gerados com sucesso ===")


if __name__ == "__main__":
    main()
