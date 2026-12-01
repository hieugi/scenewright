#!/usr/bin/env bash
# impostor_run.sh — run the whole relightable-impostor pipeline in order. Copy into the project and edit the variables,
# or pass them as environment variables. Written for scenewright-models, free to use.
#
#   MODEL=models/src/person.glb OUT=assets/person VIEWS=180:2.5:back bash impostor_run.sh
#
# Variables:
#   MODEL       normalized model (convert.py: meters, Y-up, front +Z) or raw model + BAKE_ARGS="--frame f.json --scale s"
#   OUT         output folder for the page (images, impostor.json, proxy)
#   VIEWS       view angles az:el[:name],... matching the scene camera (az 180 = behind the object; el > 0 = looking down)
#   WORK        intermediate folder (EXR, crop.json, previews) — default ./impostor-work, do NOT publish it
#   HEIGHT=512 SS=4 PAD=8      image side, supersampling, padding
#   BAKE_ARGS   extra impostor_bake.py args: --pivot x,y,z  --ao-distance m  --albedo  --fit long  --frame/--scale/--yaw
#   LABELS      empty = no labels; e.g. "--source material --map map.json" or "--source classify --config cfg.json"
#   POST_ARGS   extra impostor_post.py args: --prefix person_  --format png  --dilate 6  --label-step 32
#   PROXY_TRIS=2900  ASSET="object description"  ORIGIN_NOTE="where origin O sits on the object"
# Without a GPU Blender uses Cycles CPU only. A 512 px × 4×4-sample set of a ~50k-triangle person: about a minute per view.
set -euo pipefail
T="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
: "${MODEL:?set MODEL=<model>}" "${OUT:?set OUT=<output dir>}" "${VIEWS:?set VIEWS=az:el[:name],...}"
WORK=${WORK:-./impostor-work}; HEIGHT=${HEIGHT:-512}; SS=${SS:-4}; PAD=${PAD:-8}
BAKE_ARGS=${BAKE_ARGS:-}; LABELS=${LABELS:-}; POST_ARGS=${POST_ARGS:-}; PROXY_TRIS=${PROXY_TRIS:-2900}
ASSET=${ASSET:-"relightable impostor baked from $(basename "$MODEL")"}
ORIGIN_NOTE=${ORIGIN_NOTE:-"origin of frame L as defined at bake time"}
BL="blender -b --factory-startup --disable-autoexec"
# Blender's bundled Python (numpy + OpenImageIO) for post-processing; if not found, run the same script inside Blender
BLDIR="$(dirname "$(readlink -f "$(command -v blender)")")"
PYB="$(ls "$BLDIR"/*/python/bin/python3* 2>/dev/null | head -1 || true)"
post() { if [ -n "$PYB" ]; then "$PYB" -I -B "$T/impostor_post.py" "$@"; else $BL -P "$T/impostor_post.py" -- "$@"; fi; }
mkdir -p "$WORK" "$OUT"

# 1. render the unlit passes (normal, position, AO, coverage[, base color]) per view
# shellcheck disable=SC2086
$BL -P "$T/impostor_bake.py" -- "$MODEL" "$WORK" --views "$VIEWS" --height-px "$HEIGHT" --ss "$SS" --pad "$PAD" $BAKE_ARGS
# 2. region labels (optional), rendered with the exact step-1 camera
# shellcheck disable=SC2086
if [ -n "$LABELS" ]; then $BL -P "$T/impostor_labels.py" -- "$WORK" $LABELS; fi
# 3. downsample, dilate, pack channels → page images + previews in WORK/*_preview.png
# shellcheck disable=SC2086
post "$WORK" "$OUT" $POST_ARGS
# 4. shadow proxy, same frame L
$BL -P "$T/impostor_proxy.py" -- "$WORK" "$OUT/proxy.glb" --tris "$PROXY_TRIS"
# 5. impostor.json for the page
python3 -I "$T/impostor_json.py" "$WORK" "$OUT" --asset "$ASSET" --origin-note "$ORIGIN_NOTE"
# 6. verify: projected vertices land on coverage, bbox matches, depth sign correct, labels cover everything
$BL -P "$T/impostor_verify.py" -- "$WORK" "$OUT/impostor.json" "$WORK/verify.json"
du -cb "$OUT"/* | tail -1
echo "Check $WORK/*_preview.png: normal | AO | depth | labels | test relight from right, from left (the lit side must swap)."
