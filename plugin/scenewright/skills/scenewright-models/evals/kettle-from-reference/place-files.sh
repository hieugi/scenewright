#!/usr/bin/env bash
# Give the agent only the photos — not files/answer/ (the original model is the grader's answer key).
set -eu
S="$(dirname "$0")/files/photos"
[ -f "$S/front.png" ] || { echo "photos missing: run fetch-files.sh first"; exit 1; }
mkdir -p photos && cp "$S"/front.png "$S"/side.png "$S"/top.png photos/
