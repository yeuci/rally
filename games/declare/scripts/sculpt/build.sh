#!/usr/bin/env bash
# build.sh <rig.glb> <out dir> [what …]: sculpts and bakes everything `pnpm --filter @rally/game-declare models` packs.
#
#   rig.glb   a KayKit adventurer (its skeleton and clips are used, not its looks), see tooling/clay/README.md
#   what      any of: clips officer tourist granny agent things cases xray room icons (default: all of them, one after the other)
#
# PYTHON names the Python with Blender's `bpy` (default python3). A character takes about 40 s, the things and
# the room a few minutes. The icons are made of the things, and go into the client.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
clay="$here/../../../../tooling/clay"
python="${PYTHON:-python3}"
[ $# -ge 2 ] || { sed -n '2,8p' "$0"; exit 1; }
rig="$1" out="$2"
shift 2
[ $# -gt 0 ] || set -- clips officer tourist granny agent things cases xray room icons
mkdir -p "$out"
for what in "$@"; do
  case "$what" in
    clips)
      "$python" "$clay/clips.py" "$rig" "$out/clips.glb" Idle Unarmed_Idle Walking_A Running_A Cheer Hit_A \
        Hit_B Block Interact
      ;;
    things) "$python" "$clay/sheet.py" "$here/things.py" things "$out" ;;
    cases) "$python" "$clay/sheet.py" "$here/cases.py" cases "$out" --size 1024 ;;
    xray) "$python" "$here/xray.py" "$out" ;;
    room) "$python" "$here/room.py" "$out" ;;
    icons) "$python" "$here/icons.py" "$out" "$here/../../client/src/pictures" ;;
    *) "$python" "$clay/character.py" "$here/people.py" "$what" "$rig" "$out" ;;
  esac
done
