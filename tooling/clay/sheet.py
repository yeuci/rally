"""sheet.py <cast.py> <name> <out dir> [--size 2048] [--coarse 2] [--reach 1]: turns every sculpture of a cast into a
light model, all on one sheet of texture, for things that lie about in numbers: one material, however many of them are
on screen. `--coarse 2` sculpts at twice the voxel size, for a quick look. `--reach 3` looks for the sculpture three
times as far from the light model: for models with so few triangles that they lie well off it (grey spots in the colours
are places it missed).

Writes <name>.glb (one mesh per sculpture, its origin where it was sculpted) and the three textures of transfer.py.
"""

import importlib
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy

import figure
import look
from transfer import bake, join, lay_out, light_copy, only, shade_creases, triangles

source, name, out = sys.argv[1:4]
size = int(sys.argv[sys.argv.index("--size") + 1]) if "--size" in sys.argv else 2048
coarse = float(sys.argv[sys.argv.index("--coarse") + 1]) if "--coarse" in sys.argv else 1.0
reach = float(sys.argv[sys.argv.index("--reach") + 1]) if "--reach" in sys.argv else 1.0
# Sculptures are baked side by side, this far apart.
APART = 8.0

started = time.time()
say = lambda *a: print(f"[{time.time() - started:5.1f}s]", *a, flush=True)
scene = look.reset(samples=12)
scene.cycles.use_denoising = False
sys.path.insert(0, os.path.dirname(os.path.abspath(source)))
cast = importlib.import_module(os.path.basename(source)[:-3]).CAST
clay = look.clay_material()

highs = {}
for i, (thing, sculpt) in enumerate(cast.items()):
    parts = sculpt()
    for p in parts:
        p.voxel *= coarse
    highs[thing] = figure.build(parts, clay)
    for o in highs[thing]:
        o.location.x = i * APART
everything = [o for objects in highs.values() for o in objects]
say("sculpted,", sum(len(o.data.vertices) for o in everything), "points")
shade_creases(everything)
say("shading baked")

pairs = {thing: [(o, light_copy(o, symmetric=False)) for o in objects] for thing, objects in highs.items()}
lay_out([p for list_ in pairs.values() for p in list_], margin=0.002)
say("light copies")

# Everybody's first part together, then everybody's second …: neighbours are in different rounds, and joined into one
# object a round is a single bake.
rounds = []
for i in range(max(len(p) for p in pairs.values())):
    for thin in (False, True):
        here = [p[i] for p in pairs.values() if i < len(p) and bool(p[i][0]["thin"]) == thin]
        if not here:
            continue
        copies = []
        for side in (0, 1):
            group = []
            for pair in here:
                c = pair[side].copy()
                c.data = pair[side].data.copy()
                scene.collection.objects.link(c)
                group.append(c)
            only(*group)
            if len(group) > 1:
                bpy.ops.object.join()
            copies.append(bpy.context.active_object)
        copies[0]["thin"] = thin
        rounds.append([tuple(copies)])
for list_ in pairs.values():
    for high, low in list_:
        low.hide_render = True
        # The mesh too, or it keeps its name from the model.
        bpy.data.meshes.remove(high.data)
bake(clay, rounds, out, name, size=size, say=say, reach=reach)

models = [join([low for _, low in list_], thing) for thing, list_ in pairs.items()]
sheet = bpy.data.materials.new(name)
for o in models:
    o.data.materials[0] = sheet
    o.location = (0, 0, 0)
print({o.name: triangles(o) for o in models}, "triangles")
only(*models)
bpy.ops.export_scene.gltf(
    filepath=os.path.abspath(f"{out}/{name}.glb"),
    use_selection=True,
    export_animations=False,
    export_image_format="NONE",
)
say(f"{name}: {len(models)} models")
