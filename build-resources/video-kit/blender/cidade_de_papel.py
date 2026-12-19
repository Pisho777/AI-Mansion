"""Cena 3D 'cidade de papel': o mapa de Poyais na mesa, a cidade sobe do papel e desaba.
blender -b --factory-startup -P cidade_de_papel.py -- --mapa mapa.png --out pasta --segundos 8.9 [--escala 100] [--frames 1,120]
"""
import bpy, math, random, sys, argparse
from mathutils import Vector

a = argparse.ArgumentParser()
a.add_argument("--mapa", required=True); a.add_argument("--out", required=True)
a.add_argument("--segundos", type=float, default=8.9); a.add_argument("--escala", type=int, default=100)
a.add_argument("--frames", default=""); a.add_argument("--amostras", type=int, default=32)
a = a.parse_args(sys.argv[sys.argv.index("--") + 1:])
random.seed(4); FPS = 30; N = round(a.segundos * FPS)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE"
sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
sc.render.resolution_percentage = a.escala
sc.render.fps = FPS; sc.frame_start, sc.frame_end = 1, N
sc.eevee.taa_render_samples = a.amostras
sc.eevee.use_raytracing = True
sc.view_settings.view_transform = "AgX"; sc.view_settings.exposure = 0.7
try: sc.view_settings.look = "AgX - Medium High Contrast"
except TypeError: pass

def mat(name, color, rough=0.8, metal=0.0, emit=0.0, sss=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit: b.inputs["Emission Color"].default_value = (*color, 1); b.inputs["Emission Strength"].default_value = emit
    if sss: b.inputs["Subsurface Weight"].default_value = sss; b.inputs["Subsurface Scale"].default_value = 0.05
    return m, b

papel, pb = mat("papel", (0.78, 0.66, 0.44), 0.9)
t = papel.node_tree; nz = t.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 9; nz.inputs["Detail"].default_value = 8
rp = t.nodes.new("ShaderNodeValToRGB"); rp.color_ramp.elements[0].color = (0.62, 0.47, 0.27, 1); rp.color_ramp.elements[1].color = (0.86, 0.76, 0.55, 1)
t.links.new(nz.outputs["Fac"], rp.inputs[0]); t.links.new(rp.outputs[0], pb.inputs["Base Color"])
tinta, _ = mat("tinta", (0.07, 0.03, 0.012), 0.9)
telha, _ = mat("telha", (0.42, 0.10, 0.05), 0.9)
ouro, _ = mat("ouro", (0.95, 0.62, 0.18), 0.28, 1.0)
cera, _ = mat("cera", (0.85, 0.74, 0.55), 0.5, sss=0.5)
lacre, _ = mat("lacre", (0.35, 0.01, 0.01), 0.3)
verde, _ = mat("verde", (0.02, 0.22, 0.07), 0.9)
chama, _ = mat("chama", (1.0, 0.45, 0.10), 0.5, emit=28)

madeira, mb = mat("madeira", (0.10, 0.045, 0.02), 0.45)
t = madeira.node_tree; tc = t.nodes.new("ShaderNodeTexCoord"); mp = t.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (0.5, 7, 1)
nz = t.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 3; nz.inputs["Detail"].default_value = 10; nz.inputs["Distortion"].default_value = 1.2
rp = t.nodes.new("ShaderNodeValToRGB"); rp.color_ramp.elements[0].color = (0.028, 0.011, 0.005, 1); rp.color_ramp.elements[1].color = (0.17, 0.07, 0.03, 1)
t.links.new(tc.outputs["Object"], mp.inputs[0]); t.links.new(mp.outputs[0], nz.inputs["Vector"]); t.links.new(nz.outputs["Fac"], rp.inputs[0]); t.links.new(rp.outputs[0], mb.inputs["Base Color"])

def mesh(name, verts, faces, mats, idx=None):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    for m in mats: me.materials.append(m)
    if idx:
        for p, i in zip(me.polygons, idx): p.material_index = i
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); return o

# mesa e mapa
mesa = mesh("mesa", [(-9, -7, -0.03), (9, -7, -0.03), (9, 7, -0.03), (-9, 7, -0.03)], [(0, 1, 2, 3)], [madeira])
W, H = 6.4, 3.6
bpy.ops.mesh.primitive_grid_add(x_subdivisions=96, y_subdivisions=54, size=1); mapa = bpy.context.object
mapa.scale = (W, H, 1); bpy.ops.object.transform_apply(scale=True)
for v in mapa.data.vertices:
    ex, ey = abs(v.co.x) / (W / 2), abs(v.co.y) / (H / 2)
    v.co.z = 0.006 + 0.35 * max(0, ex * ey - 0.72) ** 1.4 + 0.008 * math.sin(v.co.x * 2.3) * math.cos(v.co.y * 3.1)
bpy.ops.object.shade_smooth()
mm = bpy.data.materials.new("mapa"); mm.use_nodes = True; t = mm.node_tree
im = t.nodes.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(a.mapa)
b = t.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = 0.92; t.links.new(im.outputs["Color"], b.inputs["Base Color"])
mapa.data.materials.append(mm)
mapa.modifiers.new("esp", "SOLIDIFY").thickness = 0.008

def contorno(o, e=0.006):
    w = o.modifiers.new("tinta", "WIREFRAME"); w.thickness = e; w.use_replace = False; w.use_even_offset = False
    w.material_offset = len(o.data.materials) - 1

# predios de papel: caixa + telhado + janelas desenhadas
def predio(x, y, w, d, h, tipo, giro=0.0):
    hw, hd = w / 2, d / 2; V = []; F = []; I = []
    def quad(*p, m=0): k = len(V); V.extend(p); F.append(tuple(range(k, k + len(p)))); I.append(m)
    def caixa(x0, x1, y0, y1, z0, z1, m=0):
        k = len(V); V.extend([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)])
        for f in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)): F.append(tuple(k + i for i in f)); I.append(m)
    def telhado(x0, x1, y0, y1, z, alt, m=1):
        k = len(V); ym = (y0 + y1) / 2; V.extend([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z), (x0, ym, z + alt), (x1, ym, z + alt)])
        for f, mi in (((0, 1, 5, 4), m), ((2, 3, 4, 5), m), ((3, 0, 4), 0), ((1, 2, 5), 0)): F.append(tuple(k + i for i in f)); I.append(mi)
    def piramide(cx, cy, r, z, alt, m=1):
        k = len(V); V.extend([(cx - r, cy - r, z), (cx + r, cy - r, z), (cx + r, cy + r, z), (cx - r, cy + r, z), (cx, cy, z + alt)])
        for f in ((0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)): F.append(tuple(k + i for i in f)); I.append(m)
    def janelas(x0, x1, yf, z0, z1, nx, nz_):
        s = (x1 - x0) / nx; sz = (z1 - z0) / nz_
        for i in range(nx):
            for j in range(nz_):
                cx = x0 + s * (i + .5); cz = z0 + sz * (j + .5); ww, hh = s * .24, sz * .3
                quad((cx - ww, yf, cz - hh), (cx + ww, yf, cz - hh), (cx + ww, yf, cz + hh), (cx - ww, yf, cz + hh), m=2)
    caixa(-hw, hw, -hd, hd, 0, h)
    e = 0.002
    if tipo == "casa":
        telhado(-hw * 1.1, hw * 1.1, -hd * 1.12, hd * 1.12, h, h * .55); janelas(-hw, hw, -hd - e, h * .15, h * .95, max(2, int(w / .1)), max(1, int(h / .14)))
    elif tipo == "igreja":
        telhado(-hw * 1.05, hw * 1.05, -hd * 1.1, hd * 1.1, h, h * .6); janelas(-hw * .3, hw, -hd - e, h * .2, h * .9, 4, 1)
        caixa(-hw - w * .3, -hw, -w * .15, w * .15, 0, h * 1.9); piramide(-hw - w * .15, 0, w * .17, h * 1.9, h * 1.1)
        janelas(-hw - w * .3, -hw, -w * .15 - e, h * 1.1, h * 1.8, 1, 1)
    elif tipo == "palacio":
        janelas(-hw, hw, -hd - e, h * .08, h * .95, 9, 2); caixa(-hw * .34, hw * .34, -hd * 1.35, hd, 0, h * 1.12); janelas(-hw * .34, hw * .34, -hd * 1.35 - e, h * .06, h * 1.05, 4, 2)
        k = len(V); V.extend([(-hw * .4, -hd * 1.45, h * 1.12), (hw * .4, -hd * 1.45, h * 1.12), (0, -hd * 1.45, h * 1.6), (-hw * .4, hd, h * 1.12), (hw * .4, hd, h * 1.12), (0, hd, h * 1.6)])
        for f, mi in (((0, 1, 2), 0), ((0, 2, 5, 3), 1), ((1, 4, 5, 2), 1), ((4, 3, 5), 0)): F.append(tuple(k + i for i in f)); I.append(mi)
        for sx in (-1, 1): caixa(sx * hw - w * .06, sx * hw + w * .06, -hd * 1.15, hd, 0, h * 1.35); piramide(sx * hw, -hd * .08, w * .075, h * 1.35, h * .5)
        caixa(-.012, .012, -.012, .012, h * 1.5, h * 2.1, 2); quad((0, 0, h * 1.85), (w * .16, 0, h * 1.82), (w * .16, 0, h * 2.08), (0, 0, h * 2.1), m=3)
        for yy in (-.002, .002):  # bandeira de Poyais: cruz verde em fundo branco
            quad((w * .065, yy, h * 1.838), (w * .095, yy, h * 1.832), (w * .095, yy, h * 2.087), (w * .065, yy, h * 2.092), m=4); quad((0, yy, h * 1.95), (w * .16, yy, h * 1.925), (w * .16, yy, h * 1.975), (0, yy, h * 2.0), m=4)
    o = mesh(tipo, V, F, [papel, telha, tinta, papel, verde, tinta], I)
    contorno(o); o.location = (x, y, 0.012); o.rotation_euler.z = giro; return o

predios = [predio(0.05, 0.42, 1.0, .34, .36, "palacio"), predio(-.95, .28, .46, .26, .26, "igreja", .12), predio(.98, .36, .42, .26, .24, "igreja", -.15)]
ocup = [(0.05, .42, .75), (-.95, .28, .42), (.98, .36, .42)]
for _ in range(900):
    x, y = random.uniform(-1.75, 1.75), random.uniform(-.62, 1.05)
    if (x / 1.8) ** 2 + ((y - .2) / .9) ** 2 > 1 or (-.85 < x < .75 and -.36 < y < .2): continue
    r = random.uniform(.11, .16)
    if any((x - ox) ** 2 + ((y - oy) * 1.3) ** 2 < (r + or_) ** 2 for ox, oy, or_ in ocup): continue
    ocup.append((x, y, r)); predios.append(predio(x, y, random.uniform(.16, .25), random.uniform(.13, .18), random.uniform(.11, .24), "casa", random.uniform(-.12, .12)))

def mola(p):  # sobe com leve overshoot
    if p <= 0: return 0.0
    if p >= 1: return 1.0
    return 1 - math.exp(-6 * p) * math.cos(9 * p)
def suave(p): p = max(0, min(1, p)); return p * p * (3 - 2 * p)

SOBE, CAI = 0.08 * N, 0.76 * N
for o in predios:
    r = math.hypot(o.location.x - .05, o.location.y - .42)
    t0 = SOBE + r * 0.20 * N + random.uniform(0, 5); t1 = CAI + (1.9 - r) * 0.035 * N + random.uniform(0, 4)
    lado = random.choice((-1, 1)); marcos = sorted(set([1, N] + [int(t0 + i) for i in range(0, 36, 2)] + [int(t1 + i) for i in range(0, 23, 2)]))
    for f in marcos:
        if not 1 <= f <= N + 2: continue
        s = mola((f - t0) / 34); q = max(0, min(1, (f - t1) / 14)) ** 2
        b = max(.001, min(1, (f - t0) / 6)) if f >= t0 else .001; b *= 1 - .999 * suave((f - t1 - 12) / 8); o.scale = (b, b, max(.001, s * (1 - q * .985))); o.rotation_euler.x = lado * q * .45 * (1 - q)
        o.hide_render = False
        o.keyframe_insert("scale", frame=f); o.keyframe_insert("rotation_euler", index=0, frame=f)

# objetos de mesa
def cil(x, y, z, r, h, m, v=48, bis=0.0):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=(x, y, z + h / 2), vertices=v); o = bpy.context.object; o.data.materials.append(m)
    if bis: bv = o.modifiers.new("b", "BEVEL"); bv.width = bis; bv.segments = 3
    bpy.ops.object.shade_auto_smooth(); return o
def vela(x, y, h):
    cil(x, y, 0, .30, .04, ouro, bis=.012); cil(x, y, .04, .115, h, cera, bis=.03); cil(x, y, .04 + h, .008, .05, tinta)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=.035, location=(x, y, h + .15)); c = bpy.context.object; c.scale = (1, 1, 2.3); c.data.materials.append(chama)
    for v in c.data.vertices:
        if v.co.z > 0: v.co.x *= 1 - v.co.z / .035 * .75; v.co.y *= 1 - v.co.z / .035 * .75
    L = bpy.data.lights.new("vela", "POINT"); L.color = (1, .55, .22); L.shadow_soft_size = .06; lo = bpy.data.objects.new("vela", L); lo.location = (x, y, h + .24); sc.collection.objects.link(lo)
    fase = random.random() * 9
    for f in range(1, N + 1, 3):
        L.energy = 95 * (1 + .10 * math.sin(f * .9 + fase) + .07 * math.sin(f * 2.3 + fase)); L.keyframe_insert("energy", frame=f)
        c.scale.z = 2.3 * (1 + .12 * math.sin(f * .9 + fase)); c.keyframe_insert("scale", index=2, frame=f)
vela(-2.55, 1.75, .95); vela(2.75, 2.05, .70)
for (x, y, n) in ((2.45, -.75, 6), (2.78, -.55, 3), (2.2, -1.1, 1), (2.62, -1.15, 2), (2.95, -.95, 1)):
    for i in range(n): cil(x + random.uniform(-.015, .015), y + random.uniform(-.015, .015), .02 + i * .03, .13, .028, ouro, bis=.006)
cil(-2.45, -1.15, .012, .17, .035, lacre, 40, .015); cil(-2.45, -1.15, .04, .11, .012, lacre, 40, .005)
# livros ao fundo
for i, (w, d, h, cor) in enumerate(((1.5, 1.0, .20, (.16, .03, .02)), (1.35, .92, .16, (.03, .07, .06)), (1.2, .85, .18, (.12, .07, .02)))):
    m, _ = mat(f"livro{i}", cor, .6); z = [0, .2, .36][i]
    for cx, cm, k in ((0, m, 1.0), (.02, papel, .94)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(.4 + i * .05, 3.0, z + h / 2)); o = bpy.context.object
        o.scale = (w * (1 if cm is m else .97), d * (1 if cm is m else 1.01) * k ** 0, h * (1 if cm is m else .72)); o.rotation_euler.z = .1 - i * .12; o.data.materials.append(cm)

# luz: janela fria fraca + preenchimento quente
def area(loc, alvo, e, cor, s):
    L = bpy.data.lights.new("a", "AREA"); L.energy = e; L.color = cor; L.size = s; o = bpy.data.objects.new("a", L); o.location = loc
    o.rotation_euler = (Vector(alvo) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); sc.collection.objects.link(o)
area((-6, -2, 4.5), (0, 0, 0), 170, (.55, .70, 1.0), 2.5); area((3.5, -4, 4), (0, .2, 0), 130, (1, .74, .45), 2)
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.012, .009, .008, 1)

# camera: de cima do mapa para dentro da cidade
cam = bpy.data.cameras.new("cam"); cam.lens = 38; co = bpy.data.objects.new("cam", cam); sc.collection.objects.link(co); sc.camera = co
cam.dof.use_dof = True; cam.dof.aperture_fstop = 1.1
for f in range(1, N + 1, 2):
    p = suave((f - 1) / (N * .72)); q = suave((f - N * .70) / (N * .30)); ang = math.radians(-100 + 34 * (f / N))
    dist = 4.6 - 2.15 * p + 1.1 * q; alt = 3.5 - 2.65 * p + 1.5 * q; alvo = Vector((.02, .05 + .3 * p, .05 + .17 * p - .1 * q))
    co.location = (alvo.x + dist * math.cos(ang), alvo.y + dist * math.sin(ang), alt)
    co.rotation_euler = (alvo - co.location).to_track_quat("-Z", "Y").to_euler(); cam.dof.focus_distance = (alvo - co.location).length
    co.keyframe_insert("location", frame=f); co.keyframe_insert("rotation_euler", frame=f); cam.dof.keyframe_insert("focus_distance", frame=f)

sc.render.image_settings.file_format = "PNG"
quais = [int(x) for x in a.frames.split(",")] if a.frames else range(1, N + 1)
for f in quais:
    sc.frame_set(f); sc.render.filepath = f"{a.out}/f_{f:04d}.png"; bpy.ops.render.render(write_still=True)
print("PREDIOS", len(predios), "FRAMES", N)
