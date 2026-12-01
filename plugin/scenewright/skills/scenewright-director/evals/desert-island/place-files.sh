#!/usr/bin/env bash
# User-provided person model and composition image (not in git). Put them in files/, then run this inside the run folder.
set -eu
src="$(dirname "$0")/files"
mkdir -p models-src
for z in "$src"/*.zip; do d="models-src/$(basename "$z" .zip)"; mkdir -p "$d"; unzip -q -o "$z" -d "$d"; done
cp "$src"/ref-composition.png .
