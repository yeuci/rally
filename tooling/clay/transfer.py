"""transfer: from a sculpture to a light model, with the detail kept as three textures.

<name>-color.webp    the paint with the soft shading of its creases
<name>-normal.webp   half the size
<name>-mask.webp     half the size: R = where the player's colour goes, G = roughness, B = metal
"""

import os

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image

ops, data = bpy.ops, bpy.data


def only(*objects):
    ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[-1]


def triangles(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def shade_creases(highs):
    """How much sky every point sees, on the sculpture itself."""
    scene = bpy.context.scene
    for o in highs:
        o.data.color_attributes.active_color = o.data.color_attributes.new("ao", "FLOAT_COLOR", "POINT")
    scene.world.light_settings.distance = 0.6
    only(*highs)
    scene.render.bake.target = "VERTEX_COLORS"
    ops.object.bake(type="AO")
    scene.render.bake.target = "IMAGE_TEXTURES"


def light_copy(high, symmetric=True):
    """The same shape in as many triangles as its part asks for."""
    me = high.data.copy()
    low = data.objects.new(high.name + "_low", me)
    bpy.context.scene.collection.objects.link(low)
    low.location = high.location
    low["part"] = high.name
    for a in ("col", "orm", "ao"):
        me.color_attributes.remove(me.color_attributes[a])
    only(low)
    m = low.modifiers.new("light", "DECIMATE")
    m.ratio = min(1, 0.85 * high["triangles"] / triangles(low))
    if symmetric:
        m.use_symmetry = True
        m.symmetry_axis = "X"
    ops.object.modifier_apply(modifier="light")
    material = data.materials.new("low_" + high.name)
    material.use_nodes = True
    me.materials.clear()
    me.materials.append(material)
    return low


def lay_out(pairs, margin=0.004):
    """One sheet of texture for the lot; faces and eyes (`texture`) get more of it, thin things less."""
    lows = [low for _, low in pairs]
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
    for high, low in pairs:
        uv = low.data.uv_layers.active.data
        a = np.empty(len(uv) * 2, np.float32)
        uv.foreach_get("uv", a)
        uv.foreach_set("uv", a * high["texture"] * (0.55 if high["thin"] else 1))
    on_all_uvs(
        ops.uv.pack_islands, rotate=True, scale=True, margin_method="FRACTION", margin=margin, shape_method="AABB"
    )


def apart(high, low):
    """How far the light copy gets from the sculpture, at the middle of its faces and edges."""
    tree = BVHTree.FromObject(high, bpy.context.evaluated_depsgraph_get())
    co = [v.co for v in low.data.vertices]
    spots = [sum((co[i] for i in p.vertices), Vector()) / len(p.vertices) for p in low.data.polygons]
    spots += [(co[a] + co[b]) / 2 for a, b in (e.vertices for e in low.data.edges)]
    return max(tree.find_nearest(p)[3] for p in spots)


def bake(clay, rounds, out, name, size=1024, say=print, reach=1.0):
    """The three textures. `rounds`: lists of (sculpture, light copy) baked together; parts that touch each other go in
    different rounds, so neighbours do not get in the way."""
    scene = bpy.context.scene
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

    settings = scene.render.bake
    settings.use_selected_to_active = True
    settings.margin = 6
    settings.use_clear = False
    settings.normal_space = "TANGENT"
    everything = [o for pairs in rounds for pair in pairs for o in pair]
    os.makedirs(out, exist_ok=True)
    # Rays set out far enough from a coarse copy to meet the sculpture, or there would be holes in the paint.
    cages = {}
    for pairs in rounds:
        for high, low in pairs:
            near = reach * (0.006 if high["thin"] else 0.02)
            cages[low.name] = max(near, min(near * 4, apart(high, low) * 1.25))
            if cages[low.name] > near:
                say(f"{high.name}: baked from {cages[low.name]:.3f} away instead of {near:.3f}")
    for kind, color, empty, samples, wide in (
        ("color", shaded.outputs[2], (0.3, 0.3, 0.3, 1), 4, size),
        ("mask", points["orm"].outputs[0], (0, 0.6, 0, 1), 4, size // 2),
        ("normal", None, (0.5, 0.5, 1, 1), 8, size // 2),
    ):
        image = data.images.new(kind, size, size)
        image.colorspace_settings.name = "sRGB" if kind == "color" else "Non-Color"
        image.generated_color = empty
        scene.cycles.samples = samples
        if color:
            l.new(color, emission.inputs[0])
            l.new(emission.outputs[0], surface)
        else:
            l.new(n["Principled BSDF"].outputs[0], surface)
        for o in everything:
            o.hide_render = True
        for pairs in rounds:
            for high, low in pairs:
                for material in low.data.materials:
                    nodes = material.node_tree.nodes
                    target = nodes.get("target") or nodes.new("ShaderNodeTexImage")
                    target.name = "target"
                    target.image = image
                    nodes.active = target
                high.hide_render = low.hide_render = False
            for high, low in pairs:
                only(high, low)
                settings.cage_extrusion = cages[low.name]
                settings.max_ray_distance = cages[low.name] * 2 + reach * (0.002 if high["thin"] else 0.01)
                ops.object.bake(type="EMIT" if color else "NORMAL")
            for high, low in pairs:
                high.hide_render = low.hide_render = True
        a = np.empty(size * size * 4, np.float32)
        image.pixels.foreach_get(a)
        a = a.reshape(size, size, 4)[::-1, :, :3]
        # Blender hands out what the image stores: already sRGB for the colour.
        im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
        if wide != size:
            im = im.resize((wide, wide), Image.BOX)
        file = f"{out}/{name}-{kind}.webp"
        im.save(file, quality=90 if kind == "color" else 88, method=6)
        say(f"baked {kind}, {os.path.getsize(file) // 1024} KB")
    for o in everything:
        o.hide_render = False


def join(lows, name):
    """One mesh, one material."""
    only(*lows)
    if len(lows) > 1:
        ops.object.join()
    body = bpy.context.active_object
    body.name = body.data.name = name
    material = data.materials.get(name) or data.materials.new(name)
    body.data.materials.clear()
    body.data.materials.append(material)
    body.data.polygons.foreach_set("material_index", np.zeros(len(body.data.polygons), np.int32))
    return body
