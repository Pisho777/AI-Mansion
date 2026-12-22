"""T-pose vs A-pose: how much does the shoulder suffer with each rest pose?

  blender -b --factory-startup -P measure_rest_pose.py -- [report.json]
For each rest angle the body is rebuilt, skinned the same way and posed at the angles the
game really uses. Reported per pose: area lost/gained around the shoulder and the worst
edge stretch, compared with a body modelled directly at that angle.
"""
import json
import math
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).parent))
import common as c  # noqa: E402
import body as b  # noqa: E402

POSES = {"arms_down_68": 68, "typing_35": 35, "horizontal_0": 0, "wave_up_-45": -45}
FREQ = {"arms_down_68": 0.70, "typing_35": 0.15, "horizontal_0": 0.05, "wave_up_-45": 0.10}


def shoulder_edges(ob, me):
    o = c.arm_frame(1, 0)[0]
    return [e.key for e in ob.data.edges if (ob.data.vertices[e.key[0]].co - o).length < 0.075]


out = {}
for rest in (0, 20, 30, 40, 50):
    c.reset_scene()
    rig = c.build_rig(rest)
    ob = c.bind(b.body_mesh(rig, rest), rig)
    edges = shoulder_edges(ob, ob.data)
    res = {}
    for name, ang in POSES.items():
        # reference: the same cage modelled at the target angle (no skinning error)
        ref = c.subdivide(b.build_cage(ang), 2).data
        pb = rig.pose.bones["upper_arm.L"]
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0, 0, math.radians(rest - ang))
        bpy.context.view_layer.update()
        ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        ratios = []
        for i, j in edges:
            if max(i, j) >= len(ref.vertices):
                continue
            ln = (ref.vertices[i].co - ref.vertices[j].co).length
            if ln > 1e-4:
                ratios.append((ev.vertices[i].co - ev.vertices[j].co).length / ln)
        err = math.sqrt(sum((math.log(max(r, 1e-3))) ** 2 for r in ratios) / len(ratios))
        res[name] = {"rms_log_stretch": round(err, 4), "worst": round(max(max(ratios), 1 / max(min(ratios), 1e-3)), 2)}
    res["weighted"] = round(sum(res[p]["rms_log_stretch"] * k for p, k in FREQ.items()), 4)
    out[rest] = res
    print("REST", rest, json.dumps(res))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if argv:
    Path(argv[0]).write_text(json.dumps(out, indent=2), encoding="utf-8")
