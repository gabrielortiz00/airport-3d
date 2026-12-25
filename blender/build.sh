#!/usr/bin/env bash
# Regenerate every GLB in public/models. Usage: blender/build.sh [tower|terminals|aircraft|apron ...]
# Set BLENDER=/path/to/blender if it is not on PATH or in /Applications.
set -euo pipefail
cd "$(dirname "$0")/.."
B="${BLENDER:-$(command -v blender || echo /Applications/Blender.app/Contents/MacOS/Blender)}"
[ -x "$B" ] || { echo "Blender not found; set BLENDER=/path/to/blender" >&2; exit 1; }
run() { "$B" --background --factory-startup --python-exit-code 1 --python "blender/$1.py" 2>&1 | grep -E '^\[model\]|Error|Traceback|  File' ; }
pids=()
for m in "${@:-tower terminals aircraft apron}"; do for x in $m; do run "$x" & pids+=($!); done; done
for p in "${pids[@]}"; do wait "$p"; done
