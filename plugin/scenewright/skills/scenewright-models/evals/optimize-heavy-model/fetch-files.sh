#!/usr/bin/env bash
# Download the input model (Poly Haven "Strawberry Chocolate Cake" by Kuutti Siitonen, CC0) into files/cake/ — run once
# before the eval. ~146 MB.
set -eu
D="$(dirname "$0")/files/cake"; mkdir -p "$D/textures"
B=https://dl.polyhaven.org/file/ph-assets/Models
curl -sSfL -o "$D/strawberry_chocolate_cake.gltf" "$B/gltf/8k/strawberry_chocolate_cake/strawberry_chocolate_cake_8k.gltf"
curl -sSfL -o "$D/strawberry_chocolate_cake.bin" "$B/gltf/8k/strawberry_chocolate_cake/strawberry_chocolate_cake.bin"
for m in diff arm nor_gl; do
  curl -sSfL -o "$D/textures/strawberry_chocolate_cake_${m}_8k.jpg" "$B/jpg/8k/strawberry_chocolate_cake/strawberry_chocolate_cake_${m}_8k.jpg"
done
ls -la "$D" "$D/textures"
