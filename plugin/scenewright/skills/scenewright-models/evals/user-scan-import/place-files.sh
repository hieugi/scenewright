#!/usr/bin/env bash
# Generate the simulated scan in the run folder (deterministic, ~7 s, ~60 MB) — nothing to download.
set -eu
node "$(dirname "$0")/make-scan.mjs" scan
