#!/usr/bin/env bash
# Builds the chibi pets (dog, cat) and copies them to the Godot project.
#   bash scripts/art/pets3d/build_pets.sh [dog|cat ...]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
S="$ROOT/scripts/art/pets3d"
BLENDER="${BLENDER:-/f/Games/Steam2/steamapps/common/Blender/blender.exe}"
SPECIES=("$@")
[ ${#SPECIES[@]} -eq 0 ] && SPECIES=(dog cat)
for sp in "${SPECIES[@]}"; do
  A="$ROOT/art-production/pets-3d/$sp"
  mkdir -p "$A/preview" "$A/validation"
  "$BLENDER" -b --factory-startup -P "$S/build_pet.py" -- --species "$sp" --out "$A/$sp.glb" \
    --preview "$A/preview" --report "$A/validation/build_report.json" 2>&1 | grep -E "Traceback|Error|REPORT" | cut -c1-300 || true
  (cd "$A/preview" && python "$S/contact_sheet.py" ../sheet_shape.png 3 front.png side.png three_quarter.png masks.png top.png outfit_a.png outfit_b.png outfit_c.png outfit_d.png >/dev/null && \
   python "$S/contact_sheet.py" ../sheet_pose.png 5 pose_walk_1.png pose_walk_7.png pose_walk_13.png pose_run_1.png pose_run_8.png pose_sit_1.png pose_sleep_1.png pose_happy_6.png pose_idle_30.png pose_idle_1.png >/dev/null)
  G="$ROOT/godot/assets/pets3d/$sp"
  mkdir -p "$G"
  cp "$A/$sp.glb" "$G/$sp.glb"
  echo "[$sp] -> $G/$sp.glb"
done
