"""Makes Godot store the BlenderKit textures compressed on the graphics card (BC7/BC1/BC5).

Run after the first `godot --headless --import`, then import again:
    python scripts/art/blenderkit/set_import.py
"""
import pathlib
import re

ASSETS = pathlib.Path(__file__).resolve().parents[3] / "godot" / "assets"
for f in [*ASSETS.glob("models/blenderkit/*.import"), *ASSETS.glob("textures/blenderkit/*.import")]:
    if f.name.endswith(".glb.import"):
        continue
    text = f.read_text(encoding="utf-8")
    normal = "1" if "_normal." in f.name else "2"  # 1 = normal map, 2 = ordinary texture
    for key, value in {"compress/mode": "2", "compress/normal_map": normal, "mipmaps/generate": "true",
                       "detect_3d/compress_to": "0"}.items():
        text = re.sub(rf"^{re.escape(key)}=.*$", f"{key}={value}", text, flags=re.M)
    f.write_text(text, encoding="utf-8", newline="\n")
    print(f.name)
