"""Raw Modly shape (millions of triangles) -> one closed, crumb-free skin for the next steps.

  <trellis2 venv python> prep_modly.py <raw.glb> <high.glb> <high.obj> [triangles] [grid]
"""
import json
import struct
import sys
import time

import numpy as np
import open3d as o3d
import trimesh
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from skimage import measure

t0 = time.time()


def step(name):
    print(f"  {time.time() - t0:5.1f}s {name}", flush=True)


def read_glb(path):
    """Positions and triangles only; general loaders choke on 10 million faces."""
    data = np.memmap(path, np.uint8, "r")
    size = struct.unpack("<I", bytes(data[12:16]))[0]
    head = json.loads(bytes(data[20:20 + size]))
    prim = head["meshes"][0]["primitives"][0]
    kinds = {5126: "<f4", 5125: "<u4", 5123: "<u2"}

    def acc(i, width):
        a = head["accessors"][i]
        v = head["bufferViews"][a["bufferView"]]
        at = 28 + size + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(bytes(data[at:at + a["count"] * width * int(kinds[a["componentType"]][2])]), kinds[a["componentType"]]).reshape(-1, width)

    return acc(prim["attributes"]["POSITION"], 3), acc(prim["indices"], 1).reshape(-1, 3).astype(np.int64)


src, glb, obj = sys.argv[1:4]
target = int(sys.argv[4]) if len(sys.argv) > 4 else 150000
v, f = read_glb(src)
n = len(f)
step(f"read {n} faces")
# Trellis.2 leaves a thin double wall. Fill it: voxels, flood from outside, one closed skin.
GRID = int(sys.argv[5]) if len(sys.argv) > 5 else 320
lo = v.min(0)
cell = float(np.ptp(v, axis=0).max()) / GRID
pts = np.concatenate([v, v[f].mean(1)]) if n < 3000000 else v
q = np.floor((pts - lo) / cell).astype(np.int64) + 6
shape = q.max(0) + 7
wall = np.zeros(shape, bool)
wall[q[:, 0], q[:, 1], q[:, 2]] = True
outside, _ = ndimage.label(~ndimage.binary_dilation(wall, iterations=3))  # closes pinholes
solid = outside != outside[0, 0, 0]
solid = ndimage.binary_erosion(solid, iterations=3) | wall
step("filled")
field = ndimage.gaussian_filter(solid.astype(np.float32), 0.8)
sv, sf, _, _ = measure.marching_cubes(field, 0.5)
sv = (sv - 6 + 0.5) * cell + lo
# back to the true surface, away from the voxel steps
sample = v[:: max(1, len(v) // 3000000)]
d, i = cKDTree(sample).query(sv, distance_upper_bound=cell * 1.5, workers=6)
near = np.isfinite(d)
sv[near] = sv[near] * 0.3 + sample[i[near]] * 0.7
step(f"skin {len(sf)}")
_, lab = connected_components(coo_matrix((np.ones(2 * len(sf)), (sf[:, [0, 1]].ravel(), sf[:, [1, 2]].ravel())), (len(sv), len(sv))), False)
count = np.bincount(lab[sf[:, 0]])
f = sf[count[lab[sf[:, 0]]] >= 0.002 * len(sf)]
v = sv
m = o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(v), o3d.utility.Vector3iVector(f.astype(np.int32)))
m.remove_unreferenced_vertices()
if len(f) > target:
    m = m.simplify_quadric_decimation(target)
step("simplified")
t = trimesh.Trimesh(np.asarray(m.vertices), np.asarray(m.triangles), process=True)
t.export(glb)
t.export(obj)
print(f"PREP raw={n} out={len(t.faces)} watertight={t.is_watertight}")
