#!/usr/bin/env bash
# Build the case inputs: download the electric kettle model (Poly Haven "Vintage Electric Kettle" by SV Garip, CC0) into
# files/answer/ (the ANSWER KEY, never given to the agent), then render 3 textured reference photos into files/photos/
# with render_views.py. Needs Blender. ~3 MB download, ~10 s render.
set -eu
H="$(cd "$(dirname "$0")" && pwd)"; A="$H/files/answer"; P="$H/files/photos"; RV="$H/../../templates/blender/render_views.py"
mkdir -p "$A/textures" "$P"
B=https://dl.polyhaven.org/file/ph-assets/Models
curl -sSfL -o "$A/kettle.gltf" "$B/gltf/1k/vintage_electric_kettle/vintage_electric_kettle_1k.gltf"
curl -sSfL -o "$A/vintage_electric_kettle.bin" "$B/gltf/4k/vintage_electric_kettle/vintage_electric_kettle.bin"
for m in diff arm nor_gl; do
  curl -sSfL -o "$A/textures/vintage_electric_kettle_${m}_1k.jpg" "$B/jpg/1k/vintage_electric_kettle/vintage_electric_kettle_${m}_1k.jpg"
done
T="$(mktemp -d)"
blender -b --factory-startup --disable-autoexec -P "$RV" -- "$A/kettle.gltf" "$T" --views front,side,top --textured --size 768 >/dev/null
cp "$T/front.png" "$T/side.png" "$T/top.png" "$P/"; rm -rf "$T"
ls -la "$P"
