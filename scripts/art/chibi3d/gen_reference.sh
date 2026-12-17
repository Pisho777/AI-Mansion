#!/usr/bin/env bash
# Generates a front A-pose reference for one character with the Antigravity CLI
# image tool (Gemini image model, "Nano Banana") and copies the result into
# art-production/characters-3d/<id>/reference/<id>_ref_<tag>.jpg.
# Usage: gen_reference.sh <character_id> <tag> [extra prompt text]
set -euo pipefail
ID="$1"; TAG="$2"; EXTRA="${3:-}"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
ART="$ROOT/art-production/characters-3d"
AGY="${AGY:-/c/Users/higor/AppData/Local/agy/bin/agy.exe}"
STYLE=$(python -c "import json,sys;print(json.load(open(sys.argv[1]))['style'])" "$ROOT/scripts/art/chibi3d/prompts.json")
DESC=$(python -c "import json,sys;print(json.load(open(sys.argv[1]))['characters'][sys.argv[2]])" "$ROOT/scripts/art/chibi3d/prompts.json" "$ID")
MARK=$(date +%s)
cd "$ART"
"$AGY" -p "Use your image generation tool (generate_image) to create exactly ONE image, using style_anchor.jpg in the current folder as the style and proportion reference image. Save it as ${ID}/reference/${ID}_ref_${TAG}.png inside the current folder. Do not write code and do not edit any other file. Image prompt: ${STYLE} ${DESC} ${EXTRA}" --mode accept-edits --output-format text || true
# The CLI keeps generated images in its brain folder; copy the newest one made after MARK.
BRAIN="$HOME/.gemini/antigravity-cli/brain"
NEWEST=$(find "$BRAIN" -maxdepth 2 -type f \( -name '*.jpg' -o -name '*.png' \) -newermt "@$MARK" -printf '%T@ %p\n' 2>/dev/null | sort -n | tail -1 | cut -d' ' -f2-)
if [ -n "$NEWEST" ]; then
  EXT="${NEWEST##*.}"
  cp "$NEWEST" "$ART/$ID/reference/${ID}_ref_${TAG}.${EXT}"
  echo "saved $ART/$ID/reference/${ID}_ref_${TAG}.${EXT}"
else
  echo "no image produced for $ID" >&2
  exit 1
fi
