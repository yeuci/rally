#!/usr/bin/env bash
# build.sh <rig.glb> <out dir> [what …]: sculpts and bakes everything `pnpm --filter @rally/game-yard models` packs.
#
#   rig.glb   a KayKit adventurer (its skeleton and clips are used, not its looks), see tooling/clay/README.md
#   what      any of: clips curlers bobble turban hoodie things ground (default: all of them, one after the other)
#
# PYTHON names the Python with Blender's `bpy` (default python3). A character takes about a minute, the things a few.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
clay="$here/../../../../tooling/clay"
python="${PYTHON:-python3}"
[ $# -ge 2 ] || { sed -n '2,8p' "$0"; exit 1; }
rig="$1" out="$2"
shift 2
[ $# -gt 0 ] || set -- clips curlers bobble turban hoodie things ground
mkdir -p "$out"
for what in "$@"; do
  case "$what" in
    clips) "$python" "$clay/clips.py" "$rig" "$out/clips.glb" Sit_Chair_Idle Cheer Idle ;;
    curlers | bobble | turban | hoodie) "$python" "$clay/character.py" "$here/people.py" "$what" "$rig" "$out" ;;
    things) "$python" "$clay/sheet.py" "$here/things.py" things "$out" --size 2048 --reach 2.5 ;;
    ground) "$python" "$here/ground.py" "$out" ;;
    *) echo "unknown: $what" >&2; exit 1 ;;
  esac
done
