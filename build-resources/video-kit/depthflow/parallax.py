"""Parallax 3D sobre imagem parada (DepthFlow).
  python parallax.py --img a.png --out a.mp4 --segundos 9.4 --movimento avanco|lateral|orbita [--forca 1.0]
"""
import argparse, math, os
if os.environ.get("FFMPEG_DIR"):
    os.environ["PATH"] = os.environ["FFMPEG_DIR"] + os.pathsep + os.environ["PATH"]
from attrs import define
from depthflow.scene import DepthScene

p = argparse.ArgumentParser()
p.add_argument("--img", required=True); p.add_argument("--out", required=True); p.add_argument("--segundos", type=float, default=6)
p.add_argument("--movimento", default="avanco", choices=["avanco", "lateral", "orbita"]); p.add_argument("--forca", type=float, default=1.0)
a = p.parse_args()

@define
class Cena(DepthScene):
    def update(self):
        t = self.tau; e = t * t * (3 - 2 * t); k = a.forca  # vai uma vez só, sem loop
        s = self.state; s.steady = 0.3; s.focus = 0.3; s.isometric = 0.6; s.height = 0.22
        if a.movimento == "avanco":
            s.zoom = 0.98 - 0.16 * k * e; s.isometric = 0.75 - 0.55 * e; s.offset = (0.12 * k * (e - 0.5), 0.0)
        elif a.movimento == "lateral":
            s.zoom = 0.92; s.offset = (0.9 * k * (e - 0.5), 0.0)
        else:
            s.zoom = 0.94 - 0.05 * e; s.offset = (0.45 * k * math.sin(math.pi * (e - 0.5)), 0.18 * k * math.cos(math.pi * (e - 0.5)))

c = Cena(backend="headless"); c.ffmpeg.h264(preset="slow", crf=16)
c.input(image=a.img)
c.main(output=a.out, width=1920, height=1080, fps=30, time=a.segundos, ssaa=1.5)
