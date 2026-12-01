#!/usr/bin/env bash
# User-provided models (not in git). Put the zip files in files/, then run this script inside the run folder.
set -eu
src="$(dirname "$0")/files"
mkdir -p models-src
for z in "$src"/*.zip; do d="models-src/$(basename "$z" .zip)"; mkdir -p "$d"; unzip -q -o "$z" -d "$d"; done
