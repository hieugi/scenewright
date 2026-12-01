#!/usr/bin/env bash
set -eu
S="$(dirname "$0")/files"
[ -f "$S/cake/strawberry_chocolate_cake.gltf" ] || { echo "model missing: run fetch-files.sh first"; exit 1; }
cp -R "$S/cake" .
