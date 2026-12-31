#!/usr/bin/env bash
# build.sh <rig.glb> <out dir> [what …]: sculpts and bakes everything `pnpm --filter @rally/game-lift models` packs.
#
#   rig.glb   a KayKit adventurer (its skeleton and clips are used, not its looks), see tooling/clay/README.md
#   what      any of: clips ninja kid chef knight bear bellhop room (default: all of them, one after the other)
#
# PYTHON names the Python with Blender's `bpy` (default python3). A character takes about 40 s, the room a few minutes.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
clay="$here/../../../../tooling/clay"
python="${PYTHON:-python3}"
[ $# -ge 2 ] || { sed -n '2,7p' "$0"; exit 1; }
rig="$1" out="$2"
shift 2
[ $# -gt 0 ] || set -- clips ninja kid chef knight bear bellhop room
mkdir -p "$out"
for what in "$@"; do
  case "$what" in
    clips)
      "$python" "$clay/clips.py" "$rig" "$out/clips.glb" Idle Unarmed_Idle Walking_A Running_A Cheer Jump_Start \
        Jump_Idle Hit_A Hit_B Block Sit_Floor_Idle Interact
      ;;
    room) "$python" "$here/room.py" "$out" ;;
    *) "$python" "$clay/character.py" "$here/people.py" "$what" "$rig" "$out" ;;
  esac
done
