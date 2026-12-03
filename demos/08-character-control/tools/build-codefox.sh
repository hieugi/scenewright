#!/usr/bin/env bash
# Build the code-made fox: model it in Blender from code (build_codefox.py), rig it (rig_character.py), write
# assets/codefox/codefox.glb + skeleton.json. Needs Blender 4.2+ as `blender` on PATH. The result is committed, so
# viewers of the demo do not need Blender.
set -eu
demo="$(cd "$(dirname "$0")/.." && pwd)"
work="$demo/assets/codefox/build"; rm -rf "$work"; mkdir -p "$work"
B="blender -b --factory-startup --disable-autoexec"
$B -P "$demo/tools/build_codefox.py" -- "$demo/tools/codefox.shape.json" "$work/model" | grep -E "CODEFOX|Error" || true
$B -P "$demo/tools/rig_character.py" -- "$work/model/mesh.blend" "$demo/tools/codefox.rig.json" "$work/rig" | grep -E "^RIG|Error" | cut -c1-300 || true
[ -f "$work/rig/character.glb" ] || { echo "Build failed"; exit 1; }
cp "$work/rig/character.glb" "$demo/assets/codefox/codefox.glb"; cp "$work/rig/skeleton.json" "$demo/assets/codefox/skeleton.json"
echo "OK: $demo/assets/codefox/codefox.glb ($(du -h "$demo/assets/codefox/codefox.glb" | cut -f1))"
