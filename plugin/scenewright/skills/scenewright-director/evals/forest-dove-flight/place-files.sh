#!/usr/bin/env bash
# User-provided reference photo (not in git). Put it in files/, then run this inside the run folder.
set -eu
src="$(dirname "$0")/files"
cp "$src"/ref-forest.png .
