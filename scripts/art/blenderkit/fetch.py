"""Downloads the free BlenderKit models and materials listed in sources*.json (BK-ASSETS).

    python scripts/art/blenderkit/fetch.py <download dir>

Uses the same public API as the BlenderKit add-on; the free models need no login.
The downloaded files are never committed: the licence does not allow sharing them loose.
"""
import json
import pathlib
import sys
import time
import urllib.request
import uuid

HERE = pathlib.Path(__file__).resolve().parent
HEADERS = {"User-Agent": "Mozilla/5.0"}


def get(url: str) -> bytes:
    return urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=180).read()


def main() -> None:
    out = pathlib.Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    scene = str(uuid.uuid4())
    wanted = {}
    for name in ("sources.json", "sources_surfaces.json"):
        wanted.update(json.loads((HERE / name).read_text(encoding="utf-8")))
    for slot, src in wanted.items():
        if any((out / f"{slot}{ext}").exists() for ext in (".glb", ".blend")):
            continue
        info = json.loads(get(f"{src['download']}?scene_uuid={scene}"))
        url = info["filePath"]
        if not url.startswith("https://assets.blendkit.com/"):
            raise SystemExit(f"{slot}: unexpected download host in {url[:60]}")
        data = get(url)
        # .blend files (plants: the site's GLB lost their leaf cut-out) may be compressed.
        if data[:4] == b"glTF":
            ext = ".glb"
        elif data[:7] == b"BLENDER" or data[:4] == b"\x28\xb5\x2f\xfd" or data[:2] == b"\x1f\x8b":
            ext = ".blend"
        else:
            raise SystemExit(f"{slot}: not a GLB or .blend file")
        (out / f"{slot}{ext}").write_bytes(data)
        print(f"{slot}: {len(data) / 1e6:.1f} MB  {src['name']}")
        time.sleep(0.5)


if __name__ == "__main__":
    main()
