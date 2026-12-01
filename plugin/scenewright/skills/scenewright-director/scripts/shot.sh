#!/usr/bin/env bash
# Screenshot a page (see shot.mjs). Usage: shot.sh <file.html or http(s)://url> <out_dir> [secs...] [--size=WxH] [--query=a=1&b=2]
exec "$(dirname "$0")/tb-run.sh" shot.mjs "$@"
