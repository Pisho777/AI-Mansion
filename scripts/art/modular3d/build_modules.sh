#!/usr/bin/env bash
# Builds the modular character assets into the Godot project (GLBs are not in Git).
#   bash scripts/art/modular3d/build_modules.sh [module_id,module_id]
# Then import them: Godot --headless --path godot --import
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
BLENDER="${BLENDER:-/f/Games/Steam2/steamapps/common/Blender/blender.exe}"
LOG="$("$BLENDER" -b --factory-startup -P "$ROOT/scripts/art/modular3d/build_modules.py" -- \
  --out "$ROOT/godot/assets/character_modules" --only "${1:-}" 2>&1)" || { echo "$LOG"; exit 1; }
grep -E "Traceback|Error|BUILT|REPORT" <<<"$LOG" || true
! grep -q "Traceback" <<<"$LOG"
