"""Renders the bare base body (front, side, 3/4) at the scale of the reference sheet and
measures how far its contours are from the drawing.

  blender -b --factory-startup -P compare_reference.py -- <out dir>
  python compare_reference.py <reference.png> <out dir>
"""
import sys
from pathlib import Path

H = 752  # reference pixels for 1.25 m
W_PX, H_PX, SCALE = 620, 800, 2


def render(out):
    import bpy

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import body as B
    import common as c
    import face as F
    import preview

    c.reset_scene()
    B.finish_body(B.body_mesh(c.build_rig()))
    F.build_head()
    F.build_brows()
    F.build_mouth()
    F.build_eyes("round")
    for ob in list(bpy.data.objects):
        if ob.type == "ARMATURE":
            ob.hide_render = True
    for ob in bpy.data.objects:
        if ob.type == "MESH" and ob.data.shape_keys:
            for k in ob.data.shape_keys.key_blocks:
                k.value = 0.0
    cam = preview.setup()
    r = bpy.context.scene.render
    r.resolution_x, r.resolution_y = W_PX * SCALE, H_PX * SCALE
    r.film_transparent = True
    r.image_settings.color_mode = "RGBA"
    m = 1.25 / H
    # the image centre is row 400 of the sheet (row 770 = floor)
    for name, yaw in (("front", 0), ("side", 90), ("q", 38), ("back", 180)):
        preview.shot(cam, out / f"base_{name}.png", yaw, 0, (0, 0, (770 - 400) * m), H_PX * m)


def compare(ref, out):
    import numpy as np
    from PIL import Image, ImageDraw

    sheet = Image.open(ref).convert("RGB")
    tiles = []
    # sheet column of the image centre: body axis in front, y = 0 in the profile
    for name, cx, body in (("front", 350, (350, 100)), ("side", 797, (800, 100))):
        box = (cx - W_PX // 2, 0, cx + W_PX // 2, H_PX)
        crop = sheet.crop(box)
        px = np.asarray(crop).astype(int)
        if name == "front":
            px[:, :cx - 262 - box[0]] = 255
            px[:, cx + 266 - box[0]:] = 255
        else:
            px[:, :650 - box[0]] = 255
            px[:, 950 - box[0]:] = 255
        bg = Image.fromarray(((px.min(2) > 238) * 255).astype("uint8")).copy()
        for seed in ((1, 1), (W_PX - 2, 1), (1, 600), (W_PX - 2, 600), (353 - box[0], 690), (1, H_PX - 2)):
            if 0 <= seed[0] < W_PX and bg.getpixel(seed) == 255:
                ImageDraw.floodfill(bg, seed, 128)
        want = np.asarray(bg) != 128
        want[766:] = False
        img = Image.open(out / f"base_{name}.png").resize((W_PX, H_PX), Image.LANCZOS)
        got = np.asarray(img)[:, :, 3] > 127
        got[766:] = False
        iou = (want & got).sum() / (want | got).sum()
        print(f"{name}: IoU {iou:.4f}")
        diff = np.full((H_PX, W_PX, 3), 255, "uint8")
        diff[want & got] = (205, 205, 215)
        diff[want & ~got] = (230, 60, 60)  # missing in the model
        diff[got & ~want] = (60, 110, 235)  # model sticks out
        flat = Image.new("RGB", img.size, "white")
        flat.paste(img, mask=img.split()[3])
        tiles += [crop, flat, Image.fromarray(diff)]
    sheet_out = Image.new("RGB", (W_PX * 3, H_PX * 2), "white")
    for i, t in enumerate(tiles):
        sheet_out.paste(t, (i % 3 * W_PX, i // 3 * H_PX))
    sheet_out.save(out / "compare.png")


if "--" in sys.argv:
    dest = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
    dest.mkdir(parents=True, exist_ok=True)
    render(dest)
elif __name__ == "__main__":
    compare(sys.argv[1], Path(sys.argv[2]))
