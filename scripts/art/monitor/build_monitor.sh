#!/usr/bin/env bash
# Builds godot/assets/models/monitor_crell.glb from the Master's monitor (WS-MON-01).
# The original .blend is only read: Blender opens a temporary copy.
#   bash scripts/art/monitor/build_monitor.sh [source.blend]
# Env: BLENDER_BIN (default: the Steam copy used by the other art scripts).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
SRC="${1:-D:/Projetos/Godot Project/rpg-work/Assets/Characters/Pisho/Monitor Crell1.blend}"
BLENDER="${BLENDER_BIN:-F:/Games/Steam2/steamapps/common/Blender/blender.exe}"
OUT="${MONITOR_OUT:-$ROOT/godot/assets/models/monitor_crell.glb}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
[ -f "$SRC" ] || { echo "source not found: $SRC" >&2; exit 1; }
cp "$SRC" "$TMP/monitor_copy.blend"
"$BLENDER" -b "$TMP/monitor_copy.blend" --python "$HERE/build_monitor.py" -- "$OUT" ${MONITOR_ASPECT:+--aspect "$MONITOR_ASPECT"} 2>&1 | grep -E "MONITOR_BUILD|Error|Traceback" || true
[ -f "$OUT" ] || { echo "export failed" >&2; exit 1; }
echo "wrote $OUT ($(wc -c < "$OUT") bytes)"
