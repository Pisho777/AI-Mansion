#!/usr/bin/env bash
# Clean a raw Modly shape and rebuild it in quads: retopo.sh <work dir> <piece> [target quads]
#   alto/<piece>.glb   150k triangles, for Modly to paint
#   quads/<piece>.obj  the game mesh, for blender_bake_low.py
# The remesher gets a coarser skin (grid 170): with the fine one it hung or tore thin parts.
set -euo pipefail
W="$1"; p="$2"; q="${3:-9000}"
S="$(cd "$(dirname "$0")" && pwd)"
PY="${MODLY_PY:-/d/Progamas/Comfy/output/extensions/trellis2/venv/Scripts/python.exe}"
AR="${AUTOREMESHER:-/d/AI MANSION Ferramentas/autoremesher/app/autoremesher.exe}"
mkdir -p "$W/alto" "$W/quads"
[ -f "$W/alto/$p.glb" ] || "$PY" -u "$S/prep_modly.py" "$W/bruto/$p.glb" "$W/alto/$p.glb" "$W/alto/$p.obj" | tail -1
"$PY" -u "$S/prep_modly.py" "$W/bruto/$p.glb" "$W/quads/$p.in.glb" "$W/quads/$p.in.obj" 60000 "${GRID:-170}" | tail -1
rm -f "$W/quads/$p.obj" "$W/quads/$p.txt"
(cd "$W" && timeout 40 "$AR" --input "quads/$p.in.obj" --output "quads/$p.obj" --report "quads/$p.txt" --target-quads "$q" --sharp-edge 60 >/dev/null 2>&1) || true
if [ -s "$W/quads/$p.txt" ]; then
  grep -E "uads:" "$W/quads/$p.txt" | tr '\n' ' '; echo "$p"
else  # plain triangles instead
  "$PY" -u "$S/prep_modly.py" "$W/bruto/$p.glb" "$W/quads/$p.in.glb" "$W/quads/$p.obj" "$q" 130 | tail -1
  echo "AutoRemesher failed on $p: triangles used"
fi
