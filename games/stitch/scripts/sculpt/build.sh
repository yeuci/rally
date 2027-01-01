#!/usr/bin/env bash
# build.sh <out dir> [what …]: sculpts and bakes everything `pnpm --filter @rally/game-stitch models` packs.
#
#   what      any of: bodies parts bench ring icons (default: all of them, one after the other)
#
# PYTHON names the Python with Blender's `bpy` (default python3), see tooling/clay/README.md. Each takes a minute or
# a few. The places need the bodies first; the icons are made of both sheets, and go into the client.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
clay="$here/../../../../tooling/clay"
python="${PYTHON:-python3}"
[ $# -ge 1 ] || { sed -n '2,7p' "$0"; exit 1; }
out="$1"
shift 1
[ $# -gt 0 ] || set -- bodies parts bench ring icons
mkdir -p "$out"
for what in "$@"; do
  case "$what" in
    bodies | parts) "$python" "$clay/sheet.py" "$here/$what.py" "$what" "$out" --size 2048 --reach 2.5 ;;
    bench | ring) "$python" "$here/places.py" "$what" "$out" ;;
    icons) "$python" "$here/icons.py" "$out" "$here/../../client/src/pictures" ;;
    *) echo "unknown: $what" >&2; exit 1 ;;
  esac
done
