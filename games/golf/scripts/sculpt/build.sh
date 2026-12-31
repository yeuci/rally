#!/usr/bin/env bash
# build.sh <rig.glb> <out dir> [what …]: sculpts and bakes everything `pnpm --filter @rally/game-golf models` packs.
#
#   rig.glb   a KayKit adventurer (its skeleton and clips are used, not its looks), see tooling/clay/README.md
#   what      any of: clips major birdie viking gopher props moving shared, and holes by name: market windmill pond
#             pudding sheep baker millrace church (default: all of them, one after the other)
#
# PYTHON names the Python with Blender's `bpy` (default python3). A character takes about 40 s, a hole a few minutes.
# The holes are built from the numbers the rules use (games/golf/server/src/holes.ts), and need the props first.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
clay="$here/../../../../tooling/clay"
python="${PYTHON:-python3}"
[ $# -ge 2 ] || { sed -n '2,10p' "$0"; exit 1; }
rig="$1" out="$2"
shift 2
[ $# -gt 0 ] || set -- clips major birdie viking gopher props moving shared market windmill pond pudding sheep baker millrace church
mkdir -p "$out"
for what in "$@"; do
  case "$what" in
    clips)
      "$python" "$clay/clips.py" "$rig" "$out/clips.glb" Idle Unarmed_Idle Walking_A Running_A Cheer Hit_A \
        2H_Melee_Idle 2H_Melee_Attack_Slice Jump_Idle Lie_Idle Sit_Floor_Idle Interact
      ;;
    major | birdie | viking | gopher) "$python" "$clay/character.py" "$here/people.py" "$what" "$rig" "$out" ;;
    props) "$python" "$clay/sheet.py" "$here/props.py" props "$out" --size 2048 --reach 3.5 ;;
    moving) "$python" "$clay/sheet.py" "$here/moving.py" moving "$out" --size 1024 --reach 1.5 ;;
    *)
      node --experimental-strip-types --no-warnings=ExperimentalWarning "$here/../holes.ts" > "$out/holes.json"
      "$python" "$here/village.py" "$out" "$what"
      ;;
  esac
done
