#!/usr/bin/env bash
# build.sh <rig.glb> <out dir> [what …]: sculpts and bakes everything `pnpm --filter @rally/game-stairs models` packs.
#
#   rig.glb   a KayKit adventurer (its skeleton and clips are used, not its looks), see tooling/clay/README.md
#   what      any of: clips bather drizzle snorkel scrub things bathroom (default: all of them, one after the other)
#
# PYTHON names the Python with Blender's `bpy` (default python3). A character takes about 40 s, the bathroom a minute or
# two. The bathroom needs the things first.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
clay="$here/../../../../tooling/clay"
python="${PYTHON:-python3}"
[ $# -ge 2 ] || { sed -n '2,9p' "$0"; exit 1; }
rig="$1" out="$2"
shift 2
[ $# -gt 0 ] || set -- clips bather drizzle snorkel scrub things bathroom
mkdir -p "$out"
for what in "$@"; do
  case "$what" in
    clips)
      "$python" "$clay/clips.py" "$rig" "$out/clips.glb" Unarmed_Idle Jump_Idle Hit_B PickUp Lie_StandUp Cheer Interact
      ;;
    bather | drizzle | snorkel | scrub) "$python" "$clay/character.py" "$here/people.py" "$what" "$rig" "$out" ;;
    things) "$python" "$clay/sheet.py" "$here/things.py" things "$out" --size 2048 --reach 2.5 ;;
    bathroom) "$python" "$here/bathroom.py" "$out" ;;
    *) echo "unknown: $what" >&2; exit 1 ;;
  esac
done
