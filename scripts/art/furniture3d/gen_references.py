"""Reference images for the furniture, made locally with ComfyUI + Z-Image Turbo (Apache 2.0).

  python gen_references.py <out_dir> [--seeds 1,2] [piece ...]

ComfyUI must be running (COMFY_URL, default http://127.0.0.1:8199). Close it before opening
Modly: both together do not fit in 12 GB of VRAM.
"""
import argparse
import json
import os
import time
import urllib.parse
import urllib.request
from pathlib import Path

URL = os.environ.get("COMFY_URL", "http://127.0.0.1:8199")


def n(t, **i):
    return {"class_type": t, "inputs": i}


def graph(prompt, seed):
    return {
        "1": n("UNETLoader", unet_name="z_image_turbo_bf16.safetensors", weight_dtype="default"),
        "2": n("CLIPLoader", clip_name="qwen_3_4b.safetensors", type="lumina2", device="default"),
        "3": n("VAELoader", vae_name="ae.safetensors"),
        "4": n("CLIPTextEncode", clip=["2", 0], text=prompt),
        "5": n("ConditioningZeroOut", conditioning=["4", 0]),
        "6": n("EmptySD3LatentImage", width=1024, height=1024, batch_size=1),
        "7": n("ModelSamplingAuraFlow", model=["1", 0], shift=3.0),
        "8": n("KSampler", model=["7", 0], seed=seed, steps=8, cfg=1.0, sampler_name="res_multistep",
               scheduler="simple", positive=["4", 0], negative=["5", 0], latent_image=["6", 0], denoise=1.0),
        "9": n("VAEDecode", samples=["8", 0], vae=["3", 0]),
        "10": n("SaveImage", images=["9", 0], filename_prefix="furniture"),
    }


def call(path, data=None):
    req = urllib.request.Request(URL + path, json.dumps(data).encode() if data else None, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


ap = argparse.ArgumentParser()
ap.add_argument("out", type=Path)
ap.add_argument("pieces", nargs="*")
ap.add_argument("--seeds", default="1,2")
a = ap.parse_args()
cfg = json.loads((Path(__file__).parent / "pieces.json").read_text(encoding="utf-8"))
a.out.mkdir(parents=True, exist_ok=True)
jobs = {}
for name in a.pieces or cfg["pieces"]:
    for seed in map(int, a.seeds.split(",")):
        text = cfg["pieces"][name]["prompt"] + " " + cfg["style"]
        jobs[json.loads(call("/prompt", {"prompt": graph(text, seed)}))["prompt_id"]] = f"{name}_s{seed}"
start = time.time()
while jobs:
    for pid, label in list(jobs.items()):
        h = json.loads(call(f"/history/{pid}")).get(pid)
        if not h:
            continue
        del jobs[pid]
        if h["status"]["status_str"] != "success":
            print(f"{label} FAILED {json.dumps(h['status'])[:500]}", flush=True)
            continue
        im = next(o["images"][0] for o in h["outputs"].values() if o.get("images"))
        (a.out / f"{label}.png").write_bytes(call("/view?" + urllib.parse.urlencode(im)))
        print(f"{label} {time.time() - start:.0f}s", flush=True)
    time.sleep(2)
