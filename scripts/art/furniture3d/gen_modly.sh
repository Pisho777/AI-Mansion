#!/usr/bin/env bash
# Raw shapes and textures from Modly (Trellis.2, MIT weights), one piece at a time.
#   gen_modly.sh <work dir> shape|texture <piece:seed> [...]
# Hunyuan3D is not used for furniture: its licence forbids showing the output in the EU, UK and South Korea.
set -uo pipefail
W="$1"; MODE="$2"; shift 2
S="$(cd "$(dirname "$0")" && pwd)"
C="$S/../chibi3d/modly_client.py"
mkdir -p "$W/bruto" "$W/texturizado"
for item in "$@"; do
  p="${item%%:*}"; ref="$W/referencias/${p}_s${item##*:}.png"; t=$SECONDS
  if [ "$MODE" = shape ]; then
    python -u "$C" shape "$ref" "$W/bruto/$p.glb" --model trellis2/generate --collection AIMansionMoveis \
      --params "{\"pipeline_type\":\"${PIPELINE:-1024_cascade}\",\"ss_steps\":12,\"slat_steps\":12,\"remesh_resolution\":512,\"seed\":42}" 2>&1 | tail -1
  else
    python -u "$C" texture "$ref" "$W/${MESHDIR:-alto}/$p.glb" "$W/texturizado/$p.glb" --collection AIMansionMoveis \
      --params '{"seed":42,"texture_steps":16}' 2>&1 | tail -1
  fi
  echo "$MODE $p $((SECONDS - t))s"
done
