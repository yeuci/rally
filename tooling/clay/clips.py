"""clips.py <rig.glb> <out.glb> <clip> …: the skeleton and those clips, once for everyone sculpted on it."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy

import look
import rig

source, out, *names = sys.argv[1:]
look.reset()
arm = rig.load(source)
missing = [n for n in names if n not in bpy.data.actions]
assert not missing, f"no such clips: {missing}"
for a in list(bpy.data.actions):
    if a.name not in names:
        bpy.data.actions.remove(a)
bpy.ops.export_scene.gltf(
    filepath=os.path.abspath(out),
    use_selection=True,
    export_animations=True,
    export_animation_mode="ACTIONS",
    export_optimize_animation_size=True,
)
print(f"{out}: {len(names)} clips, {os.path.getsize(out) // 1024} KB")
