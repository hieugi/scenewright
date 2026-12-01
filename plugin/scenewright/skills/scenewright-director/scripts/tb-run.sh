#!/usr/bin/env bash
# Run one toolkit script with a headless Chromium environment and a time limit.
# Usage: tb-run.sh <script.mjs> [args...]
# Environment variables (all optional; see README.md):
#   TB_PLAYWRIGHT_DIR  node_modules folder that contains playwright-core
#   TB_CHROME          path to a Chromium executable (default: Playwright's bundled Chromium)
#   TB_CHROME_LIBS     extra system libraries for Chromium (prepended to LD_LIBRARY_PATH)
#   TB_TIMEOUT         time limit in seconds, default 900
set -eu
if [ -n "${TB_CHROME_LIBS:-}" ]; then export LD_LIBRARY_PATH="$TB_CHROME_LIBS:${LD_LIBRARY_PATH:-}"; fi
script="$1"; shift
exec timeout "${TB_TIMEOUT:-900}" node "$(dirname "$0")/$script" "$@"
