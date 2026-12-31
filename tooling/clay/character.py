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
from PIL import Image

import figure
import look
import rig

source, name, rig_file, out = sys.argv[1:5]
BAKED = 1024
SMALL = 512
# Bone weights fall off over this distance.
REACH = 0.085

started = time.time()
say = lambda *a: print(f"[{time.time() - started:5.1f}s]", *a, flush=True)
ops, data = bpy.ops, bpy.data


def only(*objects):
    ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[-1]


def triangles(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


scene = look.reset(samples=24)
scene.cycles.use_denoising = False
sys.path.insert(0, os.path.dirname(os.path.abspath(source)))
clay = look.clay_material()
highs = figure.build(importlib.import_module(os.path.basename(source)[:-3]).CAST[name](), clay)
part = {o.name: o for o in highs}
say("sculpted,", sum(len(o.data.vertices) for o in highs), "points")

# 1. How much sky every point sees, on the sculpture itself.
for o in highs:
    o.data.color_attributes.active_color = o.data.color_attributes.new("ao", "FLOAT_COLOR", "POINT")
scene.world.light_settings.distance = 0.6
only(*highs)
scene.render.bake.target = "VERTEX_COLORS"
ops.object.bake(type="AO")
scene.render.bake.target = "IMAGE_TEXTURES"
say("shading baked")

# 2. Light copies.
lows = []
for o in highs:
    me = o.data.copy()
    low = data.objects.new(o.name + "_low", me)
    scene.collection.objects.link(low)
    low["part"] = o.name
    for a in ("col", "orm", "ao"):
        me.color_attributes.remove(me.color_attributes[a])
    only(low)
    m = low.modifiers.new("light", "DECIMATE")
    m.ratio = min(1, 0.85 * o["triangles"] / triangles(low))
    m.use_symmetry = True
    m.symmetry_axis = "X"
    ops.object.modifier_apply(modifier="light")
    material = data.materials.new("low_" + o.name)
    material.use_nodes = True
    me.materials.clear()
    me.materials.append(material)
    lows.append(low)

# 3. Weights: near a bone, moved by it.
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

# 4. One sheet of texture for the lot; faces and eyes get more of it.
for low in lows:
    only(low)
    ops.object.mode_set(mode="EDIT")
    ops.mesh.select_all(action="SELECT")
    ops.uv.smart_project(angle_limit=1.15, island_margin=0.0, area_weight=0.6)
    ops.object.mode_set(mode="OBJECT")


def on_all_uvs(op, **options):
    only(*lows)
    ops.object.mode_set(mode="EDIT")
    ops.mesh.select_all(action="SELECT")
    ops.uv.select_all(action="SELECT")
    op(**options)
    ops.object.mode_set(mode="OBJECT")


on_all_uvs(ops.uv.average_islands_scale)
for low in lows:
    o = part[low["part"]]
    uv = low.data.uv_layers.active.data
    a = np.empty(len(uv) * 2, np.float32)
    uv.foreach_get("uv", a)
    uv.foreach_set("uv", a * o["texture"] * (0.55 if o["thin"] else 1))
on_all_uvs(
    ops.uv.pack_islands, rotate=True, scale=True, margin_method="FRACTION", margin=0.004, shape_method="AABB"
)
say("light copies,", sum(triangles(low) for low in lows), "triangles")

# 5. Bake part by part, so neighbours do not get in the way.
n, l = clay.node_tree.nodes, clay.node_tree.links
emission = n.new("ShaderNodeEmission")
surface = n["Material Output"].inputs[0]
points = {}
for k in ("col", "orm", "ao"):
    points[k] = n.new("ShaderNodeVertexColor")
    points[k].layer_name = k
sky = n.new("ShaderNodeSeparateColor")
l.new(points["ao"].outputs[0], sky.inputs[0])
# Creases are darker and a little redder than the paint.
crease = n.new("ShaderNodeMix")
crease.data_type = "RGBA"
crease.inputs[6].default_value = (0.58, 0.43, 0.43, 1)
crease.inputs[7].default_value = (1, 1, 1, 1)
l.new(sky.outputs[0], crease.inputs[0])
shaded = n.new("ShaderNodeMix")
shaded.data_type = "RGBA"
shaded.blend_type = "MULTIPLY"
shaded.inputs[0].default_value = 1
l.new(points["col"].outputs[0], shaded.inputs[6])
l.new(crease.outputs[2], shaded.inputs[7])

bake = scene.render.bake
bake.use_selected_to_active = True
bake.margin = 6
bake.use_clear = False
bake.normal_space = "TANGENT"
os.makedirs(out, exist_ok=True)
for kind, color, empty, samples, size in (
    ("color", shaded.outputs[2], (0.3, 0.3, 0.3, 1), 4, BAKED),
    ("mask", points["orm"].outputs[0], (0, 0.6, 0, 1), 4, SMALL),
    ("normal", None, (0.5, 0.5, 1, 1), 8, SMALL),
):
    image = data.images.new(kind, BAKED, BAKED)
    image.colorspace_settings.name = "sRGB" if kind == "color" else "Non-Color"
    image.generated_color = empty
    scene.cycles.samples = samples
    if color:
        l.new(color, emission.inputs[0])
        l.new(emission.outputs[0], surface)
    else:
        l.new(n["Principled BSDF"].outputs[0], surface)
    for o in highs + lows:
        o.hide_render = True
    for low in lows:
        nodes = low.data.materials[0].node_tree.nodes
        target = nodes.get("target") or nodes.new("ShaderNodeTexImage")
        target.name = "target"
        target.image = image
        nodes.active = target
        high = part[low["part"]]
        high.hide_render = low.hide_render = False
        only(high, low)
        bake.cage_extrusion = 0.006 if high["thin"] else 0.02
        bake.max_ray_distance = 0.014 if high["thin"] else 0.05
        ops.object.bake(type="EMIT" if color else "NORMAL")
        high.hide_render = low.hide_render = True
    a = np.empty(BAKED * BAKED * 4, np.float32)
    image.pixels.foreach_get(a)
    a = a.reshape(BAKED, BAKED, 4)[::-1, :, :3]
    # Blender hands out what the image stores: already sRGB for the colour.
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    if size != BAKED:
        im = im.resize((size, size), Image.BOX)
    file = f"{out}/{name}-{kind}.webp"
    im.save(file, quality=90 if kind == "color" else 88, method=6)
    say(f"baked {kind}, {os.path.getsize(file) // 1024} KB")

# 6. One mesh, one material, on the skeleton.
for low in lows:
    low.hide_render = False
only(*lows)
ops.object.join()
body = bpy.context.active_object
body.name = name
material = data.materials.new(name)
body.data.materials.clear()
body.data.materials.append(material)
body.data.polygons.foreach_set("material_index", np.zeros(len(body.data.polygons), np.int32))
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
