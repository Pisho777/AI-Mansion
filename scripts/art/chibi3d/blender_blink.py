"""Eyes-closed albedo for blinking (AI MANSION chibi pipeline).

  blender -b --factory-startup -P blender_blink.py -- <rigged.glb> <out_eyes_closed.png> [--debug <dir>]
      [--eyes "c0,r0,c1,r1;c0,r0,c1,r1"]   (manual eye boxes on _blink_front.png, when
      automatic detection fails, e.g. black hair touching the eyes)

The generated characters have their eyes painted in one baked texture, so blinking is a
texture swap. This script:
 1. renders the head from the front with flat (unlit) albedo;
 2. finds the two eyes in that render: skin colour is sampled on the cheeks; eyes are the
    biggest non-skin, non-hair blobs inside the face, as a left/right symmetric pair;
 3. paints closed eyes over them in the render (skin fill + a soft lash arc), leaving
    hair pixels untouched so bangs are never painted;
 4. projects that edited render back onto the UV atlas (front-facing surfaces only) with a
    Cycles emission bake, producing a full texture identical to the original except at
    the eyes.
If no clean eye pair is found it writes nothing and exits with code 3 (the game then
simply does not blink for that character; documented limitation).
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src, out = Path(argv[0]), Path(argv[1])
debug = Path(argv[argv.index("--debug") + 1]) if "--debug" in argv else None
RES = 768

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(src))
scene = bpy.context.scene
rig = next((o for o in scene.objects if o.type == "ARMATURE"), None)
if rig is not None:
    rig.data.pose_position = "REST"
body = next(o for o in scene.objects if o.type == "MESH")
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
ev = body.evaluated_get(deps)
me_eval = ev.to_mesh()
mw = body.matrix_world
co = np.array([tuple(mw @ v.co) for v in me_eval.vertices])
ev.to_mesh_clear()
H = co[:, 2].max()
head = co[co[:, 2] > 0.6 * H]
hz0, hz1 = 0.58 * H, H
hx = np.abs(head[:, 0]).max()

# material: find the base colour image
mat = body.data.materials[0]
tex_node = next(n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image is not None and
                any(l.to_socket.name == "Base Color" for l in n.outputs[0].links))
albedo = tex_node.image

# ---------------------------------------------------------------- 1. flat front render
nt = mat.node_tree
out_node = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
orig_surface_links = [(l.from_socket, l.to_socket) for l in out_node.inputs["Surface"].links]
emis = nt.nodes.new("ShaderNodeEmission")
nt.links.new(tex_node.outputs["Color"], emis.inputs["Color"])
nt.links.new(emis.outputs["Emission"], out_node.inputs["Surface"])

engines = {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items}
scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in engines else "BLENDER_EEVEE"
scene.view_settings.view_transform = "Standard"
scene.render.resolution_x = RES
scene.render.resolution_y = RES
scene.render.film_transparent = True
cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
cam.data.type = "ORTHO"
ortho = (hz1 - hz0) * 1.05
cam.data.ortho_scale = ortho
cz = (hz0 + hz1) / 2
cam.location = (0.0, -5.0, cz)
cam.rotation_euler = (math.radians(90), 0, 0)
scene.collection.objects.link(cam)
scene.camera = cam
render_path = (debug or out.parent) / "_blink_front.png"
scene.render.filepath = str(render_path)
bpy.ops.render.render(write_still=True)
img = bpy.data.images.load(str(render_path))
px = np.array(img.pixels[:], dtype=np.float32).reshape(RES, RES, 4)  # row 0 = bottom
rgb = px[:, :, :3]
alpha = px[:, :, 3]


def to_px(x, z):
    u = (x / ortho) + 0.5
    v = ((z - cz) / ortho) + 0.5
    return int(v * RES), int(u * RES)  # row, col

# ---------------------------------------------------------------- 2. detect eyes
# skin on both cheeks and the chin area (below the eyes, beside the nose)
fz = hz0 + 0.18 * (hz1 - hz0)
samples = []
for sx in (-0.22, 0.0, 0.22):
    for sz in (0.0, 0.03):
        r, c = to_px(sx * hx, fz + sz * H)
        if 0 <= r < RES and 0 <= c < RES and alpha[r, c] > 0.5:
            samples.append(rgb[r, c])
if not samples:
    print("BLINK no skin samples")
    sys.exit(3)
skin = np.median(np.array(samples), axis=0)
r_top, c_top = to_px(0.0, hz1 - 0.04 * H)
hair = rgb[min(RES - 1, r_top), c_top]
print("BLINK skin", skin.round(3), "hair", hair.round(3))

d_skin = np.linalg.norm(rgb - skin, axis=2)
d_hair = np.linalg.norm(rgb - hair, axis=2)
# face box: between chin and ~65 % of the head height, inside the head width
r0, _ = to_px(0, hz0 + 0.08 * (hz1 - hz0))
r1, _ = to_px(0, hz0 + 0.62 * (hz1 - hz0))
_, c0 = to_px(-0.6 * hx, 0)
_, c1 = to_px(0.6 * hx, 0)
lum = rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
mx_, mn_ = rgb.max(axis=2), rgb.min(axis=2)
sat = (mx_ - mn_) / np.maximum(mx_, 1e-4)
def components(mask):
    lab = np.zeros(mask.shape, dtype=np.int32)
    comps = []
    nxt = 1
    H_, W_ = mask.shape
    for y in range(H_):
        for x in range(W_):
            if mask[y, x] and lab[y, x] == 0:
                stack = [(y, x)]
                lab[y, x] = nxt
                pts = []
                while stack:
                    cy, cx = stack.pop()
                    pts.append((cy, cx))
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < H_ and 0 <= nx < W_ and mask[ny, nx] and lab[ny, nx] == 0:
                            lab[ny, nx] = nxt
                            stack.append((ny, nx))
                comps.append(np.array(pts))
                nxt += 1
    return comps


def find_pair(cand):
    cand = cand & (alpha > 0.5)
    cand[:r0, :] = False
    cand[r1:, :] = False
    cand[:, :c0] = False
    cand[:, c1:] = False
    step = 2
    small = cand[::step, ::step]
    comps = [c * step for c in components(small) if len(c) > 20]
    mid = RES / 2
    for cc in comps:
        m_ = cc.mean(axis=0)
        print("BLINK comp", len(cc), "centre(row,col)", m_.round(1), "rows", cc[:, 0].min(), cc[:, 0].max(), "r0/r1", r0, r1)
    best = None
    for i, a in enumerate(comps):
        for b in comps[i + 1:]:
            ca, cb = a.mean(axis=0), b.mean(axis=0)
            if (ca[1] - mid) * (cb[1] - mid) >= 0:
                continue  # same side
            if abs(ca[0] - cb[0]) > RES * 0.05:
                continue  # not level
            if abs(abs(ca[1] - mid) - abs(cb[1] - mid)) > RES * 0.06:
                continue  # not symmetric
            size_ratio = min(len(a), len(b)) / max(len(a), len(b))
            if size_ratio < 0.45:
                continue
            # eyes are compact: reject blobs touching the face box top (bangs)
            if a[:, 0].max() >= r1 - 3 or b[:, 0].max() >= r1 - 3:
                continue
            score = (len(a) + len(b)) * size_ratio
            if best is None or score > best[0]:
                best = (score, a, b)
    return best


manual = "--eyes" in argv
v_grow = 1.12
best = None
if not manual:
    # dark lashes/pupils or strongly saturated irises that are clearly not skin
    best = find_pair((lum < 0.40) | ((sat > 0.38) & (d_skin > 0.25)))
    if best is None:
        print("BLINK no symmetric eye pair found (dark hair touching the eyes?); "
              "measure the eyes on _blink_front.png and pass --eyes")
        sys.exit(3)

edited = rgb.copy()
mask = np.zeros((RES, RES), dtype=np.float32)
yy, xx = np.mgrid[0:RES, 0:RES]


def eye_box(blob):
    """Bounding box of the dense core of a blob: rows that hold at least 25 % of the
    widest row, contiguous around it (drops thin tails such as cheek shading)."""
    rows = blob[:, 0]
    lo, hi = rows.min(), rows.max()
    hist = np.bincount(rows - lo, minlength=hi - lo + 1)
    peak = int(hist.argmax())
    thr = 0.25 * hist[peak]
    a = peak
    while a > 0 and (hist[a - 1] >= thr or hist[a - 1] == 0 and a > 1 and hist[a - 2] >= thr):
        a -= 1
    b = peak
    while b < len(hist) - 1 and (hist[b + 1] >= thr or hist[b + 1] == 0 and b < len(hist) - 2 and hist[b + 2] >= thr):
        b += 1
    core = blob[(rows >= lo + a) & (rows <= lo + b)]
    (y0, x0), (y1, x1) = core.min(axis=0), core.max(axis=0)
    return y0, x0, y1, x1


if manual:
    # --eyes "c0,r0,c1,r1;c0,r0,c1,r1": eye boxes measured on _blink_front.png
    # (pixels of the 768 px front render, origin top-left); rows flipped to bottom-origin
    boxes = []
    for part in argv[argv.index("--eyes") + 1].split(";"):
        bc0, br0, bc1, br1 = (int(float(v)) for v in part.split(","))
        boxes.append((RES - 1 - br1, bc0, RES - 1 - br0, bc1))
    v_grow = 1.0
else:
    boxes = [eye_box(b) for b in best[1:]]
# chibi faces are symmetric: share one eye size and one eye line for both eyes
hy = np.mean([(b[2] - b[0]) / 2 for b in boxes])
hxe = np.mean([(b[3] - b[1]) / 2 for b in boxes])
cy_line = np.mean([(b[0] + b[2]) / 2 for b in boxes])
print("BLINK eyes", [tuple(int(v) for v in b) for b in boxes])
for (ry0, rx0, ry1, rx1) in boxes:
    cy, cx = cy_line, (rx0 + rx1) / 2
    ay, ax = hy * v_grow + 2, hxe * 1.08 + 2
    ell = ((yy - cy) / ay) ** 2 + ((xx - cx) / ax) ** 2
    inside = ell <= 1.0
    keep_hair = (d_hair < 0.10) & (d_skin > 0.2)
    if manual:
        keep_hair &= False  # dark pupils match dark hair: paint the whole measured eye
    # skin-like reference pixels around the eye (ring just outside the ellipse)
    ring = (ell > 1.05) & (ell < 1.8) & (d_skin < 0.18) & (alpha > 0.5)
    ring_col = np.median(rgb[ring], axis=0) if ring.sum() > 20 else skin
    # per-column vertical interpolation between the skin above and below the eye
    fill_img = np.zeros_like(rgb)
    for c in range(int(max(0, cx - ax)), int(min(RES - 1, cx + ax)) + 1):
        col_in = np.where(inside[:, c])[0]
        if col_in.size == 0:
            continue
        top, bot = col_in.max() + 3, col_in.min() - 3
        ct = rgb[min(RES - 1, top), c]
        cb = rgb[max(0, bot), c]
        if np.linalg.norm(ct - ring_col) > 0.15:
            ct = ring_col
        if np.linalg.norm(cb - ring_col) > 0.15:
            cb = ring_col
        span = max(1, top - bot)
        for r in col_in:
            t = (r - bot) / span
            fill_img[r, c] = cb * (1 - t) + ct * t
    fill = inside & ~keep_hair
    for k in range(3):
        edited[:, :, k] = np.where(fill, fill_img[:, :, k], edited[:, :, k])
    # closed-eye lash: a soft arc at ~45 % of the eye height (rows grow upwards)
    lash_y = cy - 0.10 * ay
    arc = lash_y + (1 - ((xx - cx) / (ax * 0.88)) ** 2) * (-0.22 * ay)
    dist = np.abs(yy - arc)
    width = max(1.2, ay * 0.06)
    lash_a = np.clip(1.0 - (dist - width) / 1.5, 0, 1) * (np.abs(xx - cx) <= ax * 0.88) * inside
    lash_col = np.array([0.16, 0.10, 0.12], dtype=np.float32)
    for k in range(3):
        edited[:, :, k] = edited[:, :, k] * (1 - lash_a) + lash_col[k] * lash_a
    soft = np.clip((1.0 - ell) / 0.25, 0, 1)  # feathered edge blends into the original
    mask = np.maximum(mask, np.where(fill, soft, 0.0))
    mask = np.maximum(mask, lash_a)

proj = bpy.data.images.new("blink_proj", RES, RES, alpha=True)
pix = np.dstack([edited, mask]).astype(np.float32)
proj.pixels = pix.ravel()
proj.pack()
if debug:
    proj.filepath_raw = str(debug / "blink_front_edited.png")
    proj.file_format = "PNG"
    proj.save()

# ---------------------------------------------------------------- 3. projection UV + front factor
me = body.data
proj_uv = me.uv_layers.new(name="blinkproj")
base_uv = me.uv_layers[0]
me.uv_layers.active = base_uv
# rest positions: use the evaluated (rest) coordinates per vertex
for poly in me.polygons:
    for li in poly.loop_indices:
        vi = me.loops[li].vertex_index
        x, y, z = co[vi]
        proj_uv.data[li].uv = ((x / ortho) + 0.5, ((z - cz) / ortho) + 0.5)
front = me.color_attributes.new(name="blinkfront", type="FLOAT_COLOR", domain="CORNER")
nrm_mat = mw.to_3x3()
for poly in me.polygons:
    n = (nrm_mat @ poly.normal).normalized()
    f = 1.0 if n.y < -0.25 else 0.0
    for li in poly.loop_indices:
        front.data[li].color = (f, f, f, 1.0)

# ---------------------------------------------------------------- 4. bake
for l in list(out_node.inputs["Surface"].links):
    nt.links.remove(l)
uv0 = nt.nodes.new("ShaderNodeUVMap")
uv0.uv_map = base_uv.name
uvp = nt.nodes.new("ShaderNodeUVMap")
uvp.uv_map = "blinkproj"
t_orig = nt.nodes.new("ShaderNodeTexImage")
t_orig.image = albedo
t_orig.interpolation = "Closest"
nt.links.new(uv0.outputs["UV"], t_orig.inputs["Vector"])
t_proj = nt.nodes.new("ShaderNodeTexImage")
t_proj.image = proj
t_proj.extension = "CLIP"
nt.links.new(uvp.outputs["UV"], t_proj.inputs["Vector"])
attr = nt.nodes.new("ShaderNodeAttribute")
attr.attribute_name = "blinkfront"
mul = nt.nodes.new("ShaderNodeMath")
mul.operation = "MULTIPLY"
nt.links.new(t_proj.outputs["Alpha"], mul.inputs[0])
nt.links.new(attr.outputs["Fac"], mul.inputs[1])
mix = nt.nodes.new("ShaderNodeMix")
mix.data_type = "RGBA"
nt.links.new(mul.outputs[0], mix.inputs["Factor"])
nt.links.new(t_orig.outputs["Color"], mix.inputs[6])
nt.links.new(t_proj.outputs["Color"], mix.inputs[7])
emis2 = nt.nodes.new("ShaderNodeEmission")
nt.links.new(mix.outputs[2], emis2.inputs["Color"])
nt.links.new(emis2.outputs["Emission"], out_node.inputs["Surface"])
w, h = albedo.size
target = bpy.data.images.new("eyes_closed", w, h, alpha=False)
t_target = nt.nodes.new("ShaderNodeTexImage")
t_target.image = target
for n in nt.nodes:
    n.select = False
t_target.select = True
nt.nodes.active = t_target

scene.render.engine = "CYCLES"
scene.cycles.samples = 1
scene.cycles.device = "CPU"
scene.render.bake.margin = 6
scene.render.bake.use_clear = True
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.bake(type="EMIT", uv_layer=base_uv.name)
target.filepath_raw = str(out)
target.file_format = "PNG"
target.save()
changed = None
try:
    a0 = np.array(albedo.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, :, :3]
    a1 = np.array(target.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, :, :3]
    changed = float((np.abs(a0 - a1).sum(axis=2) > 0.08).mean())
except Exception:  # noqa: BLE001
    pass
print(f"BLINK ok -> {out} changed_fraction={changed}")
if not debug:
    render_path.unlink(missing_ok=True)
