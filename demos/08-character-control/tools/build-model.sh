#!/usr/bin/env bash
# Build assets/fox/fox.glb from the model zip downloaded from Sketchfab (see README.md, "Model").
# Needs Blender 4.2+ on PATH as `blender` (tested with 5.2 LTS). Takes about 30 s on a laptop CPU.
#
#   tools/build-model.sh [path/to/bonfire-fox-revamped-vrchat-vrm-ready.zip] [--compare]
#
# --compare also measures the rebuilt rig against the author's original skeleton (joint distances, skin-weight
# agreement) and writes the numbers to assets/fox/build/rig/rig_report.json.
set -eu
demo="$(cd "$(dirname "$0")/.." && pwd)"
zip="$demo/assets/fox/bonfire-fox-revamped-vrchat-vrm-ready.zip"
compare=""
for a in "$@"; do
  case "$a" in
    --compare) compare=1 ;;
    *) zip="$a" ;;
  esac
done
[ -f "$zip" ] || { echo "Model zip not found: $zip (download it first, see README.md)"; exit 1; }
command -v blender >/dev/null || { echo "Blender not found on PATH"; exit 1; }

work="$demo/assets/fox/build"
rm -rf "$work"; mkdir -p "$work"
unzip -q -o "$zip" -d "$work/dl"
inner="$(find "$work/dl" -name '*.zip' | head -n 1)"
unzip -q -o "$inner" -d "$work/src"

B="blender -b --factory-startup --disable-autoexec"
ref=""; [ -n "$compare" ] && ref="--ref $demo/tools/fox.ref-map.json"
$B -P "$demo/tools/prepare_model.py" -- "$work/src" "$demo/tools/fox.rig.json" "$work/prep" $ref | grep -E "PREPARE|Error" || true
rref=""; [ -n "$compare" ] && rref="--ref $work/prep/ref_joints.json"
$B -P "$demo/tools/rig_character.py" -- "$work/prep/mesh.blend" "$demo/tools/fox.rig.json" "$work/rig" $rref | grep -E "^RIG|Error" | cut -c1-400 || true
[ -f "$work/rig/character.glb" ] || { echo "Build failed (no GLB)"; exit 1; }
cp "$work/rig/character.glb" "$demo/assets/fox/fox.glb"; cp "$work/rig/skeleton.json" "$demo/assets/fox/skeleton.json"
echo "OK: $demo/assets/fox/fox.glb ($(du -h "$demo/assets/fox/fox.glb" | cut -f1))"
