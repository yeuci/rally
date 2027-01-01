"""icons.py <baked dir> <out dir>: little pictures of every part, body and the thread for the HUD, made of the packed
models (what sheet.py wrote into <baked dir>). The eyes are the game's: where they sit is read from client/src/looks.ts.
"""

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../../tooling/clay"))
import bpy
from PIL import Image

import look

baked, out = sys.argv[1:3]
only = sys.argv[3:]
SIZE = 128
s = look.reset(samples=40, w=SIZE * 2, h=SIZE * 2)
s.render.film_transparent = True
s.view_settings.view_transform = "Standard"
s.world.node_tree.nodes["Background"].inputs[1].default_value = 1.1
OBJ = {}
for sheet in ("bodies", "parts"):
    known = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f"{baked}/{sheet}.glb")
    m = bpy.data.materials.new(sheet)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    t = {}
    for kind in ("color", "mask", "normal"):
        t[kind] = n.new("ShaderNodeTexImage")
        t[kind].image = bpy.data.images.load(os.path.abspath(f"{baked}/{sheet}-{kind}.webp"))
        t[kind].image.colorspace_settings.name = "sRGB" if kind == "color" else "Non-Color"
    split, bumps, seat = n.new("ShaderNodeSeparateColor"), n.new("ShaderNodeNormalMap"), n.new("ShaderNodeMix")
    seat.data_type, seat.blend_type = "RGBA", "MULTIPLY"
    seat.inputs["B"].default_value = (0.78, 0.07, 0.045, 1)
    l.new(t["mask"].outputs[0], split.inputs[0])
    l.new(split.outputs[0], seat.inputs["Factor"])
    l.new(t["color"].outputs[0], seat.inputs["A"])
    l.new(seat.outputs["Result"], b.inputs["Base Color"])
    l.new(split.outputs[1], b.inputs["Roughness"])
    l.new(split.outputs[2], b.inputs["Metallic"])
    l.new(t["normal"].outputs[0], bumps.inputs["Color"])
    l.new(bumps.outputs[0], b.inputs["Normal"])
    for o in [o for o in bpy.data.objects if o not in known and o.type == "MESH"]:
        o.data.materials.clear()
        o.data.materials.append(m)
        o.hide_render = True
        OBJ[o.name] = o


def plain(name, color, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    return m


WHITE, PUPIL = plain("white", (0.95, 0.94, 0.90), 0.15), plain("pupil", (0.012, 0.008, 0.016), 0.1)
# Where the eyes are: `name: { … eyes: [x, y, z, radius]`, with y up.
text = open(os.path.join(HERE, "../../client/src/looks.ts")).read()
EYES = {}
for m in re.finditer(r"^  (\w+): \{(.*?)^  \},", text, re.M | re.S):
    e = re.search(r"eyes: \[([-\d., ]+)\]", m[2])
    if e:
        EYES[m[1]] = [float(v) for v in e[1].split(",")]
assert len(EYES) == 8, EYES.keys()

# Part: what it is put together of, and where.
MADE = {
    "chicken": [("chicken_leg", -0.18, 0), ("chicken_leg", 0.18, 0)],
    "donkey": [("donkey_leg", -0.18, 0), ("donkey_leg", 0.18, 0)],
    "pram": [("pram", 0, 0), ("wheel", -0.4, -0.36), ("wheel", 0.4, -0.36)],
    "bell": [("bell_hook", 0, 0), ("bell", 0, 0.86)],
    "umbrella": [("umbrella_stick", 0, 0), ("umbrella", 0, 0.93)],
    "spool": [("reel", 0, 0)],
}
NAMES = [
    *"chicken donkey pram goose dog ram rooster pig bell pan rake plunger teapot cactus umbrella clock sewing".split()
]
NAMES += ["balloons", "accordion", "tub", "chair", "pumpkin", "spool"]
look.area((-3, -5, 5), (0, 0, 0.5), 330, 2.5, (1, 0.95, 0.88))
look.area((4, -3, 2), (0, 0, 0.5), 140, 3, (0.8, 0.9, 1))
look.area((1, 4, 4), (0, 0, 0.5), 200, 2, (1, 0.9, 0.75))
os.makedirs(out, exist_ok=True)
for name in only or NAMES:
    shown = []
    lo, hi = [9.0] * 3, [-9.0] * 3
    for thing, x, z in MADE.get(name, [(name, 0, 0)]):
        o = OBJ[thing].copy()
        bpy.context.scene.collection.objects.link(o)
        o.hide_render = False
        o.location = (x, -0.34 if thing == "bell" else 0, z)
        shown.append(o)
        bpy.context.view_layer.update()
        for c in o.bound_box:
            p = o.matrix_world @ __import__("mathutils").Vector(c)
            lo = [min(a, b) for a, b in zip(lo, p)]
            hi = [max(a, b) for a, b in zip(hi, p)]
    if name in EYES:
        x, y, z, r = EYES[name]
        r *= 1.1
        for q in (-1, 1):
            for radius, at, m in ((r, 0, WHITE), (r * 0.66, r * 0.48, PUPIL), (r * 0.17, r * 1.03, WHITE)):
                dx, dz = (-0.25 * r, 0.3 * r) if radius < r * 0.3 else (0, 0)
                bpy.ops.mesh.primitive_uv_sphere_add(
                    radius=radius, location=(q * x + dx, -z - at, y + dz), segments=32, ring_count=20
                )
                bpy.ops.object.shade_smooth()
                bpy.context.object.data.materials.append(m)
                shown.append(bpy.context.object)
    mid = [(a + b) / 2 for a, b in zip(lo, hi)]
    size = max(hi[0] - lo[0], hi[2] - lo[2], (hi[1] - lo[1]) * 0.8)
    c = look.camera((mid[0] + 2.2, mid[1] - 5.6, mid[2] + 1.3), mid, 30)
    c.data.type, c.data.ortho_scale = "ORTHO", size * 1.16
    s.render.filepath = os.path.abspath(f"{out}/{name}.png")
    bpy.ops.render.render(write_still=True)
    for o in shown:
        bpy.data.objects.remove(o)
    im = Image.open(s.render.filepath).convert("RGBA")
    im.resize((SIZE, SIZE), Image.LANCZOS).save(f"{out}/{name}.webp", quality=86, method=6)
    os.remove(s.render.filepath)
    print(name, os.path.getsize(f"{out}/{name}.webp"), flush=True)
