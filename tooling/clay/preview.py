"""preview.py <file.py> <out.png> [name …] [--back] [--coarse n]: the sculptures of a cast, side by side, before they are
made light. `--coarse 2` meshes at twice the voxel size, for a quick look."""

import importlib
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy

import figure
import look

args = sys.argv[1:]
source, out = args[:2]
back = "--back" in args
coarse = float(args[args.index("--coarse") + 1]) if "--coarse" in args else 1.0
names = [a for a in args[2:] if a.isidentifier()]
sys.path.insert(0, os.path.dirname(os.path.abspath(source)))
cast = importlib.import_module(os.path.basename(source)[:-3]).CAST
names = names or list(cast)

s = look.reset(samples=24, w=min(1900, 420 * len(names) + 200), h=720)
clay = look.clay_material()
# Stand-in player colours, so the tinted parts can be judged.
for i, name in enumerate(names):
    print(name, flush=True)
    parts = cast[name]()
    for p in parts:
        p.voxel *= coarse
    group = bpy.data.objects.new(name, None)
    s.collection.objects.link(group)
    tint = ((0.75, 0.05, 0.05), (0.05, 0.25, 0.8), (0.9, 0.55, 0.05), (0.1, 0.5, 0.15), (0.45, 0.1, 0.6))[i % 5]
    mine = clay.copy()
    look.tint(mine, tint)
    for o in figure.build(parts, mine):
        o.parent = group
    group.location.x = (i - (len(names) - 1) / 2) * 1.9
    group.rotation_euler.z = 3.14159 if back else 0.22
bpy.ops.mesh.primitive_plane_add(size=60)
look.area((-4, -6, 6), (0, 0, 1), 900, 4, (1, 0.93, 0.84))
look.area((6, -3, 3), (0, 0, 1), 300, 4, (0.7, 0.82, 1))
look.area((1, 5, 5), (0, 0, 1.4), 700, 4)
look.camera((0, -9.5 if len(names) > 2 else -7, 2.2), (0, 0, 1.28), 12 + 12 * len(names))
s.render.filepath = os.path.abspath(out)
bpy.ops.render.render(write_still=True)
