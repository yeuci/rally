"""character.py <cast.py> <name> <rig.glb> <out dir>: turns a sculpture into a light, textured, skinned model.

The detail survives as textures: the sculpture is some 300,000 points, the model a few thousand triangles with a normal
map. Writes <name>.glb (mesh and skeleton, no textures or clips) and three WebP images:

  <name>-color.webp    1024, the paint with the soft shading of its creases
  <name>-normal.webp    512
  <name>-mask.webp      512: R = where the player's colour goes, G = roughness, B = metal
"""

import importlib
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np

import figure
import look
import rig
from transfer import bake, join, lay_out, light_copy, only, shade_creases, triangles

source, name, rig_file, out = sys.argv[1:5]
# Bone weights fall off over this distance.
REACH = 0.085

started = time.time()
say = lambda *a: print(f"[{time.time() - started:5.1f}s]", *a, flush=True)
ops, data = bpy.ops, bpy.data

scene = look.reset(samples=24)
scene.cycles.use_denoising = False
sys.path.insert(0, os.path.dirname(os.path.abspath(source)))
clay = look.clay_material()
highs = figure.build(importlib.import_module(os.path.basename(source)[:-3]).CAST[name](), clay)
part = {o.name: o for o in highs}
say("sculpted,", sum(len(o.data.vertices) for o in highs), "points")

shade_creases(highs)
say("shading baked")
lows = [light_copy(o) for o in highs]

# Weights: near a bone, moved by it.
arm = rig.load(rig_file)
bones = {
    b.name: (np.array(arm.matrix_world @ b.head_local), np.array(arm.matrix_world @ b.tail_local))
    for b in arm.data.bones
}
for low in lows:
    P = np.empty(len(low.data.vertices) * 3, np.float32)
    low.data.vertices.foreach_get("co", P)
    P = P.reshape(-1, 3)
    weights = {}
    for b in part[low["part"]]["bones"].split(","):
        for n in [b] if b in bones else [b + ".l", b + ".r"]:
            a, e = bones[n]
            ab = e - a
            t = np.clip((P - a) @ ab / (ab @ ab), 0, 1)
            d = np.linalg.norm(P - a - t[:, None] * ab, axis=1)
            w = np.exp(-((d / REACH) ** 2) * 0.5)
            side = {".l": 1, ".r": -1}.get(n[-2:], 0)
            if side:
                w = w * np.clip(side * P[:, 0] / 0.04 + 0.5, 0, 1)
            weights[n] = w + 1e-9 * np.exp(-d)
    total = sum(weights.values())
    for n, w in weights.items():
        group = low.vertex_groups.new(name=n)
        w = w / total
        for i in np.nonzero(w > 0.02)[0]:
            group.add([int(i)], float(w[i]), "REPLACE")

pairs = [(part[low["part"]], low) for low in lows]
lay_out(pairs)
say("light copies,", sum(triangles(low) for low in lows), "triangles")
bake(clay, [[p] for p in pairs], out, name, say=say)

# On the skeleton.
body = join(lows, name)
for o in highs:
    data.objects.remove(o)
body.parent = arm
body.modifiers.new("Armature", "ARMATURE").object = arm
only(body)
ops.object.vertex_group_limit_total(limit=4)
ops.object.vertex_group_normalize_all(lock_active=False)
only(body, arm)
ops.export_scene.gltf(filepath=os.path.abspath(f"{out}/{name}.glb"), use_selection=True, export_animations=False)
say(f"{name}: {triangles(body)} triangles, {len(body.data.vertices)} points")
