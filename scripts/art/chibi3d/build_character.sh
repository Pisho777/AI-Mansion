#!/usr/bin/env bash
# Full chibi pipeline for one character (reference image -> rigged, animated GLB).
#   build_character.sh <id> <reference image (relative to the character folder)> <height_m> [seed] [extra rig args...]
# Steps: Hunyuan3D 2.1 shape (Modly) -> decimate to game budget (Blender) ->
#        Trellis2 SLaT texture on the low-poly mesh (Modly) -> rig + skin + animations (Blender)
#        -> validation renders -> copy to the Godot project.
set -euo pipefail
ID="$1"; REF="$2"; HEIGHT="$3"; SEED="${4:-42}"; shift 4 || shift $#
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
S="$ROOT/scripts/art/chibi3d"
C="$ROOT/art-production/characters-3d/$ID"
BLENDER="${BLENDER:-/f/Games/Steam2/steamapps/common/Blender/blender.exe}"
TRIS="${TRIS:-30000}"
TAG="${TAG:-v1}"
mkdir -p "$C/source" "$C/rig" "$C/validation"
cd "$C"
log() { echo "[$(date +%H:%M:%S)] [$ID] $*"; }

if [ ! -f "source/${ID}_shape_hy21_${TAG}.glb" ]; then
  log "shape (Hunyuan3D 2.1, octree 384, 30 steps, seed $SEED)"
  python -u "$S/modly_client.py" shape "$REF" "source/${ID}_shape_hy21_${TAG}.glb" \
    --params "{\"octree_resolution\":\"384\",\"num_inference_steps\":\"30\",\"seed\":$SEED}" | tail -1
fi
if [ "${SKIP_MODLY:-0}" = "1" ] && [ -f "source/${ID}_textured_lod_${TAG}.glb" ]; then
  log "reusing textured mesh (SKIP_MODLY=1)"
else
log "decimate to $TRIS tris"
"$BLENDER" -b --factory-startup -P "$S/blender_decimate.py" -- \
  "$C/source/${ID}_shape_hy21_${TAG}.glb" "$C/source/${ID}_shape_lod_${TAG}.glb" "$TRIS" 2>&1 | grep DECIMATE
log "texture (Trellis2 SLaT, 1024 res, 2048 atlas, 16 steps)"
python -u "$S/modly_client.py" texture "$REF" "source/${ID}_shape_lod_${TAG}.glb" "source/${ID}_textured_lod_${TAG}.glb" \
  --params '{"texture_steps":16}' | tail -1
fi
log "rig + skin + animations"
"$BLENDER" -b --factory-startup -P "$S/chibi_rig.py" -- --in "$C/source/${ID}_textured_lod_${TAG}.glb" \
  --out "$C/rig/${ID}.glb" --height "$HEIGHT" --target-tris 0 --report "$C/validation/rig_report.json" "$@" 2>&1 \
  | grep -E "Traceback|Error" || true
log "validation renders"
"$BLENDER" -b --factory-startup -P "$S/blender_inspect.py" -- "$C/source/${ID}_textured_lod_${TAG}.glb" "$C/validation/textured" 2>&1 | grep -E "STATS" || true
"$BLENDER" -b --factory-startup -P "$S/blender_pose_sheet.py" -- "$C/rig/${ID}.glb" "$C/validation/poses_front.png" \
  idle:1 walk:7 think:40 wave:20 work:10 celebrate:18 sleep:60 sit:20 read:30 talk:20 --view front --size 360 2>&1 | grep SHEET || true
"$BLENDER" -b --factory-startup -P "$S/blender_pose_sheet.py" -- "$C/rig/${ID}.glb" "$C/validation/poses_34.png" \
  idle:1 walk:7 walk:20 request_approval:20 failure:30 --view three_quarter --size 360 2>&1 | grep SHEET || true
log "blink texture (eyes closed)"
mkdir -p "$C/validation/blink"
EYES=$(python -c "import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2], ''))" "$S/eye_overrides.json" "$ID")
EYE_ARGS=()
[ -n "$EYES" ] && EYE_ARGS=(--eyes "$EYES")
if "$BLENDER" -b --factory-startup -P "$S/blender_blink.py" -- "$C/rig/${ID}.glb" "$C/rig/${ID}_eyes_closed.png" \
    --debug "$C/validation/blink" "${EYE_ARGS[@]}" 2>&1 | grep -E "BLINK (ok|no)"; then :; fi
G="$ROOT/godot/assets/characters3d/$ID"
mkdir -p "$G"
cp "$C/rig/${ID}.glb" "$G/${ID}.glb"
[ -f "$C/rig/${ID}_eyes_closed.png" ] && cp "$C/rig/${ID}_eyes_closed.png" "$G/${ID}_eyes_closed.png"
log "done -> $G/${ID}.glb"
