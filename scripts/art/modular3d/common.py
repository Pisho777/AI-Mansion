"""Shared helpers for the AI MANSION modular characters (Blender side).

Space: metres, Z up, the character faces -Y, its left side is +X (same as chibi_rig.py).
The rest pose, bone names and rolls here are the universal skeleton contract; the game
side of the contract is godot/assets/character_modules/rig_contract.json.
"""
from __future__ import annotations

import math

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

V = Vector
HEIGHT = 1.25
RIG_ID = "ai-mansion-chibi"
RIG_VERSION = "1.1"
SIDES = (("L", 1), ("R", -1))
FWD = V((0, -1, 0))

# Official rest pose: arms this many degrees below horizontal. 0 = T-pose, chosen with
# measure_rest_pose.py (ADR-017): clean from arms-down to waving, while A-poses tear the
# shoulder when the arm goes up. Every module is modelled on it.
REST_ARM_DEG = 0.0

SHOULDER = V((0.078, 0.0, 0.728))
ARM_ELBOW, ARM_WRIST, ARM_TIP = 0.142, 0.280, 0.345
HIP = V((0.070, 0.004, 0.440))
KNEE = V((0.077, -0.004, 0.262))
ANKLE = V((0.077, 0.016, 0.062))
BALL = V((0.077, -0.045, 0.016))
TOE = V((0.077, -0.088, 0.012))


def arm_frame(side: int, deg: float | None = None):
    """(origin, along, up) of an arm in the rest pose."""
    a = math.radians(REST_ARM_DEG if deg is None else deg)
    o = V((side * SHOULDER.x, SHOULDER.y, SHOULDER.z))
    return o, V((side * math.cos(a), 0, -math.sin(a))), V((side * math.sin(a), 0, math.cos(a)))


def smoothstep(e0, e1, x):
    if e0 == e1:
        return 0.0 if x < e0 else 1.0
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def interp(table, x):
    """C1 interpolation of [(x, y), ...] (Hermite, flat ends)."""
    if x <= table[0][0]:
        return table[0][1]
    if x >= table[-1][0]:
        return table[-1][1]

    def slope(i):
        if i == 0 or i == len(table) - 1:
            return 0.0
        return (table[i + 1][1] - table[i - 1][1]) / (table[i + 1][0] - table[i - 1][0])

    for i in range(len(table) - 1):
        (x0, y0), (x1, y1) = table[i], table[i + 1]
        if x <= x1:
            h = x1 - x0
            t = (x - x0) / h
            return ((2 * t ** 3 - 3 * t * t + 1) * y0 + (t ** 3 - 2 * t * t + t) * h * slope(i)
                    + (3 * t * t - 2 * t ** 3) * y1 + (t ** 3 - t * t) * h * slope(i + 1))
    return table[-1][1]


def catmull(pts, n):
    """n points along a Catmull-Rom curve through pts (tuples or Vectors), uniform in knots."""
    P = [V(p) if len(p) == 3 else V((p[0], p[1], 0.0)) for p in pts]
    P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    out = []
    segs = len(P) - 3
    for i in range(n):
        s = i / (n - 1) * segs
        k = min(int(s), segs - 1)
        t = s - k
        a, b, c, d = P[k], P[k + 1], P[k + 2], P[k + 3]
        out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t
                          + (3 * b - a - 3 * c + d) * t ** 3))
    return out


# ------------------------------------------------------------------ scene
def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.render.fps = 30


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    return link(bpy.data.objects.new(name, me))


def bake(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    ob.modifiers.clear()
    ob.data = me
    return ob


def subdivide(ob, levels):
    m = ob.modifiers.new("sub", "SUBSURF")
    m.levels = m.render_levels = levels
    return bake(ob)


def hexc(h, a=1.0):
    s = [int(h.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return (*[c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in s], a)


def material(name, color="cccccc"):
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        # by type: a translated Blender names its nodes in the user's language
        bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Base Color"].default_value = hexc(color)
        bsdf.inputs["Roughness"].default_value = 0.8
        m.diffuse_color = hexc(color)
        m.use_backface_culling = True
    return m


def set_mat(ob, mat):
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    for p in ob.data.polygons:
        p.material_index = 0
    return ob


def join(objs, name):
    objs = [o for o in objs if o is not None]
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = ob.data.name = name
    return ob


# ------------------------------------------------------------------ primitives
def loft(name, rings, closed=True, cap_start=False, cap_end=False):
    """Quad strip surface through rings (lists of points with the same length)."""
    bm = bmesh.new()
    rows = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(rows[0])
    for a, b in zip(rows, rows[1:]):
        for j in range(n if closed else n - 1):
            k = (j + 1) % n
            bm.faces.new((a[j], a[k], b[k], b[j]))
    if cap_start:
        bm.faces.new(list(reversed(rows[0])))
    if cap_end:
        bm.faces.new(rows[-1])
    if closed and (cap_start or cap_end):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_obj(name, bm)


def ellipsoid(name, center, radii, rot=None, seg=16, rings=10):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1.0)
    m = Matrix.Diagonal((*radii, 1.0))
    if rot is not None:
        m = rot.to_matrix().to_4x4() @ m
    bmesh.ops.transform(bm, matrix=Matrix.Translation(V(center)) @ m, verts=bm.verts)
    return mesh_obj(name, bm)


def tube(name, pts, radii, seg=10, flat=1.0, normal=None, cap=True):
    """Swept tube; radii per point (float, or (wide, thin)). `normal` = thin direction:
    a Vector or a function of the point index."""
    pts = [V(p) for p in pts]
    rings = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        n = normal(i) if callable(normal) else (normal or V((0, 0, 1)))
        w = t.cross(n)
        w = w.normalized() if w.length > 1e-5 else t.orthogonal().normalized()
        n = w.cross(t).normalized()
        r = radii[i]
        rw, rn = r if isinstance(r, tuple) else (r, r * flat)
        rings.append([p + w * math.cos(a) * rw + n * math.sin(a) * rn
                      for a in (math.tau * k / seg for k in range(seg))])
    return loft(name, rings, True, cap, cap)


# ------------------------------------------------------------------ rig
def build_rig(arm_deg=None):
    data = bpy.data.armatures.new("ChibiRig")
    rig = link(bpy.data.objects.new("ChibiRig", data))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    eb = data.edit_bones

    def bone(name, head, tail, parent=None, deform=True):
        b = eb.new(name)
        b.head, b.tail = head, tail
        b.align_roll(FWD)
        if parent:
            b.parent = eb[parent]
        b.use_deform = deform

    bone("root", V((0, 0, 0)), V((0, 0, 0.15)), deform=False)
    bone("hips", V((0, 0.004, 0.470)), V((0, 0.002, 0.548)), "root")
    bone("spine", V((0, 0.002, 0.548)), V((0, 0.0, 0.632)), "hips")
    bone("chest", V((0, 0.0, 0.632)), V((0, 0.006, 0.752)), "spine")
    bone("neck", V((0, 0.006, 0.752)), V((0, 0.010, 0.795)), "chest")
    bone("head", V((0, 0.010, 0.795)), V((0, 0.010, 1.25)), "neck")
    for tag, s in SIDES:
        o, d, _u = arm_frame(s, arm_deg)
        bone(f"shoulder.{tag}", V((s * 0.02, 0, 0.738)), o, "chest")
        bone(f"upper_arm.{tag}", o, o + d * ARM_ELBOW, f"shoulder.{tag}")
        bone(f"forearm.{tag}", o + d * ARM_ELBOW, o + d * ARM_WRIST, f"upper_arm.{tag}")
        bone(f"hand.{tag}", o + d * ARM_WRIST, o + d * ARM_TIP, f"forearm.{tag}")
    for tag, s in SIDES:
        m = V((s, 1, 1))
        bone(f"thigh.{tag}", HIP * m, KNEE * m, "hips")
        bone(f"shin.{tag}", KNEE * m, ANKLE * m, f"thigh.{tag}")
        bone(f"foot.{tag}", ANKLE * m, BALL * m, f"shin.{tag}")
        bone(f"toes.{tag}", BALL * m, TOE * m, f"foot.{tag}")
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def add_chain(rig, names, pts, parent):
    """Extra bones of one module (hair, tail...). Never part of the universal skeleton."""
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    eb = rig.data.edit_bones
    for i, n in enumerate(names):
        b = eb.new(n)
        b.head, b.tail = pts[i], pts[i + 1]
        b.align_roll(FWD)
        b.parent = eb[parent if i == 0 else names[i - 1]]
    bpy.ops.object.mode_set(mode="OBJECT")


# ------------------------------------------------------------------ weights
def set_weights(ob, fn):
    """fn(co) -> {bone: weight}; normalised, at most four bones."""
    ob.vertex_groups.clear()
    groups = {}
    for v in ob.data.vertices:
        w = sorted(((b, x) for b, x in fn(v.co).items() if x > 1e-3), key=lambda e: -e[1])[:4]
        tot = sum(x for _, x in w) or 1.0
        for b, x in w:
            if b not in groups:
                groups[b] = ob.vertex_groups.new(name=b)
            groups[b].add([v.index], x / tot, "REPLACE")
    return ob


def rigid(ob, bone):
    return set_weights(ob, lambda _c: {bone: 1.0})


def weight_table(ob):
    names = {g.index: g.name for g in ob.vertex_groups}
    return [{names[g.group]: g.weight for g in v.groups} for v in ob.data.vertices]


class BodyWeights:
    """Weights of the nearest body vertices, so garments deform exactly like the skin."""

    def __init__(self, body):
        self.table = weight_table(body)
        self.tree = KDTree(len(body.data.vertices))
        for v in body.data.vertices:
            self.tree.insert(v.co, v.index)
        self.tree.balance()

    def at(self, co, only=None):
        out = {}
        for _c, i, d in self.tree.find_n(co, 6):
            k = 1.0 / (d + 0.002)
            for b, w in self.table[i].items():
                if only is None or b in only:
                    out[b] = out.get(b, 0) + w * k
        return out


def bind(ob, rig):
    ob.parent = rig
    ob.modifiers.new("Armature", "ARMATURE").object = rig
    return ob


def tris(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def export(path, objs, anims=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    kw = dict(filepath=str(path), export_format="GLB", use_selection=True, export_yup=True,
              export_apply=False, export_animations=anims, export_skins=True, export_def_bones=False,
              export_morph=True, export_morph_normal=False, export_texcoords=True, export_normals=True,
              export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_animation_mode="ACTIONS",
              export_force_sampling=True, export_frame_step=1)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in props})
