"""Modly REST client for the AI MANSION chibi character pipeline (stdlib only).

Talks to the local Modly backend (FastAPI) the same way its MCP server does
(`modly_generate_from_image`, `modly_texture_mesh`, `modly_get_generation_status`),
so the pipeline can run unattended from a terminal.

Usage:
  python modly_client.py shape   <image> <out.glb> [--model hunyuan3d-21-lowvram/generate] [--params '{...}']
  python modly_client.py texture <image> <mesh.glb> <out.glb> [--params '{...}']
  python modly_client.py models

The backend port comes from MODLY_API_URL, else %APPDATA%/Modly/api-port, else 8765.
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import shutil
import sys
import time
import urllib.request
import uuid
from pathlib import Path

WORKSPACE_FALLBACK = Path(r"D:\Progamas\Comfy\output\workspace")


def api_url() -> str:
    env = os.environ.get("MODLY_API_URL")
    if env:
        return env.rstrip("/")
    try:
        port = int((Path(os.environ["APPDATA"]) / "Modly" / "api-port").read_text().strip())
        return f"http://127.0.0.1:{port}"
    except (OSError, ValueError, KeyError):
        return "http://127.0.0.1:8765"


def _get(path: str) -> dict | list:
    with urllib.request.urlopen(api_url() + path, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def _post_multipart(path: str, fields: dict[str, str], file_field: str, file_path: Path) -> dict:
    boundary = uuid.uuid4().hex
    body = bytearray()
    for k, v in fields.items():
        body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode()
    mime = mimetypes.guess_type(file_path.name)[0] or "image/png"
    body += (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"{file_field}\"; "
        f"filename=\"{file_path.name}\"\r\nContent-Type: {mime}\r\n\r\n"
    ).encode()
    body += file_path.read_bytes() + b"\r\n"
    body += f"--{boundary}--\r\n".encode()
    req = urllib.request.Request(
        api_url() + path,
        data=bytes(body),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read().decode("utf-8"))


def workspace_dir() -> Path:
    try:
        data = _get("/settings/paths")
        if isinstance(data, dict) and data.get("workspace_dir"):
            return Path(data["workspace_dir"])
    except Exception:  # noqa: BLE001 - fall back to the documented path
        pass
    return WORKSPACE_FALLBACK


def wait_job(job_id: str, label: str, poll: float = 5.0, timeout: float = 3600.0) -> str:
    start = time.time()
    last = ""
    while True:
        s = _get(f"/generate/status/{job_id}")
        line = f"[{label}] {s.get('status')} {s.get('progress', 0)}% {s.get('step') or ''}"
        if line != last:
            print(line, flush=True)
            last = line
        if s.get("status") == "done":
            return str(s.get("output_url"))
        if s.get("status") in ("error", "cancelled"):
            raise RuntimeError(f"{label} failed: {s.get('error')}")
        if time.time() - start > timeout:
            raise TimeoutError(f"{label} timed out after {timeout}s")
        time.sleep(poll)


def resolve_output(output_url: str) -> Path:
    rel = output_url.removeprefix("/workspace/")
    return workspace_dir() / rel


def run_shape(image: Path, out: Path, model_id: str, params: dict, collection: str) -> Path:
    job = _post_multipart(
        "/generate/from-image",
        {
            "model_id": model_id,
            "collection": collection,
            "remesh": params.pop("remesh", "none"),
            "enable_texture": "false",
            "texture_resolution": "1024",
            "params": json.dumps(params),
        },
        "image",
        image,
    )
    url = wait_job(job["job_id"], f"shape {image.stem}")
    src = resolve_output(url)
    out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, out)
    print(f"shape -> {out} (workspace {url})")
    return out


def run_texture(image: Path, mesh: Path, out: Path, params: dict, collection: str) -> Path:
    tex = {
        "mesh_path": str(mesh.resolve()),
        "texture_resolution": 1024,
        "texture_size": 2048,
        "texture_steps": 12,
        **params,
    }
    job = _post_multipart(
        "/generate/from-image",
        {
            "model_id": "trellis2/refine",
            "collection": collection,
            "remesh": "none",
            "enable_texture": "true",
            "texture_resolution": str(tex["texture_resolution"]),
            "params": json.dumps(tex),
        },
        "image",
        image,
    )
    url = wait_job(job["job_id"], f"texture {image.stem}")
    src = resolve_output(url)
    out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, out)
    print(f"texture -> {out} (workspace {url})")
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("shape")
    s.add_argument("image", type=Path)
    s.add_argument("out", type=Path)
    s.add_argument("--model", default="hunyuan3d-21-lowvram/generate")
    s.add_argument("--params", default="{}")
    s.add_argument("--collection", default="AIMansionChibi")
    t = sub.add_parser("texture")
    t.add_argument("image", type=Path)
    t.add_argument("mesh", type=Path)
    t.add_argument("out", type=Path)
    t.add_argument("--params", default="{}")
    t.add_argument("--collection", default="AIMansionChibi")
    sub.add_parser("models")
    a = ap.parse_args()
    if a.cmd == "models":
        for m in _get("/model/all"):
            print(m["id"], "downloaded" if m.get("downloaded") else "missing")
        return 0
    if a.cmd == "shape":
        run_shape(a.image, a.out, a.model, json.loads(a.params), a.collection)
    elif a.cmd == "texture":
        run_texture(a.image, a.mesh, a.out, json.loads(a.params), a.collection)
    return 0


if __name__ == "__main__":
    sys.exit(main())
