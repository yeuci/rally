"""icons.py <baked dir> <out dir>: little pictures of the forbidden things for the HUD, made of the packed models
(what sheet.py wrote into <baked dir>)."""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../../tooling/clay"))
import bpy
from PIL import Image

import look
from things import FORBIDDEN

baked, out = sys.argv[1:3]
SIZE = 192
s = look.reset(samples=48, w=SIZE * 2, h=SIZE * 2)
s.render.film_transparent = True
s.view_settings.view_transform = "Standard"
s.world.node_tree.nodes["Background"].inputs[1].default_value = 0.9
bpy.ops.import_scene.gltf(filepath=f"{baked}/things.glb")
m = bpy.data.materials.new("things")
m.use_nodes = True
n, l = m.node_tree.nodes, m.node_tree.links
b = n["Principled BSDF"]
pictures = {}
for kind in ("color", "mask", "normal"):
    t = pictures[kind] = n.new("ShaderNodeTexImage")
    t.image = bpy.data.images.load(os.path.abspath(f"{baked}/things-{kind}.webp"))
    t.image.colorspace_settings.name = "sRGB" if kind == "color" else "Non-Color"
split, bumps = n.new("ShaderNodeSeparateColor"), n.new("ShaderNodeNormalMap")
l.new(pictures["color"].outputs[0], b.inputs["Base Color"])
l.new(pictures["mask"].outputs[0], split.inputs[0])
l.new(split.outputs[1], b.inputs["Roughness"])
l.new(split.outputs[2], b.inputs["Metallic"])
l.new(pictures["normal"].outputs[0], bumps.inputs["Color"])
l.new(bumps.outputs[0], b.inputs["Normal"])
for o in list(bpy.data.objects):
    if o.name in FORBIDDEN:
        o.data.materials.clear()
        o.data.materials.append(m)
    o.hide_render = True
look.area((-3, 3, 5), (0, 0, 0), 260, 2.5, (1, 0.95, 0.88))
look.area((4, -2, 4), (0, 0, 0), 120, 3, (0.8, 0.9, 1))
c = look.camera((0, -0.9, 6), (0, 0, 0.2), 30)
c.data.type, c.data.ortho_scale = "ORTHO", 1.75
os.makedirs(out, exist_ok=True)
for name in FORBIDDEN:
    o = bpy.data.objects[name]
    o.hide_render = False
    s.render.filepath = os.path.abspath(f"{out}/{name}.png")
    bpy.ops.render.render(write_still=True)
    o.hide_render = True
    im = Image.open(s.render.filepath).convert("RGBA")
    im.resize((SIZE, SIZE), Image.LANCZOS).save(f"{out}/{name}.webp", quality=88, method=6)
    os.remove(s.render.filepath)
    print(name, os.path.getsize(f"{out}/{name}.webp"))
