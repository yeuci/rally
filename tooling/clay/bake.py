"""bake: light a room once, here, and keep it as pictures. At run time it costs a texture read and no lights."""

import json
import os

import bpy
import numpy as np
from PIL import Image, ImageFilter

import look
import surfaces

ops, data = bpy.ops, bpy.data

# The lightmap holds light / LIGHT_SCALE, gamma 2.2; the reflections sqrt(light / REFLECTION_SCALE).
LIGHT_SCALE = 4.0
REFLECTION_SCALE = 64.0


def lightmap(objects, out, size=1024, samples=160):
    """A second set of UVs over all `objects` together, and the light that falls on them, in <out>/light.webp."""
    scene = bpy.context.scene
    for o in objects:
        o.data.uv_layers.active = o.data.uv_layers.new(name="light")
    ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    ops.object.mode_set(mode="EDIT")
    ops.mesh.select_all(action="SELECT")
    ops.uv.smart_project(angle_limit=1.1, island_margin=0.0015, area_weight=0.3, scale_to_bounds=False)
    ops.object.mode_set(mode="OBJECT")

    light = data.images.new("light", size, size, float_buffer=True)
    light.colorspace_settings.name = "Linear Rec.709"
    materials = {m.name: m for o in objects for m in o.data.materials}
    metal = {}
    for m in materials.values():
        n, l = m.node_tree.nodes, m.node_tree.links
        # The pictures stay on the first UVs, the light goes to the second.
        for t in [t for t in n if t.type == "TEX_IMAGE"]:
            first = n.new("ShaderNodeUVMap")
            first.uv_map = objects[0].data.uv_layers[0].name
            l.new(first.outputs[0], t.inputs[0])
        target = n.new("ShaderNodeTexImage")
        target.image = light
        n.active = target
        # Metal has no diffuse light of its own to bake: take it as if it had.
        shiny = n["Principled BSDF"].inputs["Metallic"]
        metal[m.name] = shiny.default_value
        shiny.default_value = 0
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.bake.margin = 4
    ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
    for name, v in metal.items():
        materials[name].node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = v
    a = np.empty(size * size * 4, np.float32)
    light.pixels.foreach_get(a)
    a = a.reshape(size, size, 4)[::-1, :, :3]
    im = Image.fromarray((np.clip(a / LIGHT_SCALE, 0, 1) ** (1 / 2.2) * 255 + 0.5).astype(np.uint8))
    im.filter(ImageFilter.MedianFilter(3)).save(f"{out}/light.webp", quality=92, method=6)


def reflections(at, to, out):
    """What shiny things see from `at`: the room all round, in <out>/reflections.png."""
    scene = bpy.context.scene
    c = look.camera(at, to, 60)
    c.data.type = "PANO"
    c.data.panorama_type = "EQUIRECTANGULAR"
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = 512, 256, 100
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "Standard"
    r.image_settings.file_format = "OPEN_EXR"
    r.image_settings.color_depth = "32"
    r.filepath = os.path.abspath(f"{out}/reflections.exr")
    ops.render.render(write_still=True)
    im = data.images.load(r.filepath)
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    a = a.reshape(h, w, 4)[::-1, :, :3]
    Image.fromarray((np.sqrt(np.clip(a / REFLECTION_SCALE, 0, 1)) * 255 + 0.5).astype(np.uint8)).save(
        f"{out}/reflections.png", optimize=True
    )
    os.remove(r.filepath)


def export(objects, pictures, bumps, out, name):
    """<name>.glb (materials by name only), a WebP per picture, and <name>.json: how to rebuild the materials."""
    materials = {m.name: m for o in objects for m in o.data.materials}
    for kind, images in (("", pictures), ("-normal", bumps)):
        for key, im in images.items():
            Image.fromarray(surfaces.pixels(im)).save(f"{out}/{key}{kind}.webp", quality=88, method=6)
    table = {
        m.name: {
            "rough": round(m["rough"], 3),
            "metal": round(m["metal"], 3),
            "glow": round(m["glow"], 3),
            "color": [round(c, 4) for c in m["color"]],
            "picture": m.name in pictures,
            "bumps": m.name in bumps,
        }
        for m in materials.values()
    }
    with open(f"{out}/{name}.json", "w") as f:
        json.dump({"lightScale": LIGHT_SCALE, "reflectionScale": REFLECTION_SCALE, "materials": table}, f, indent=1)
    for m in materials.values():
        m.node_tree.nodes.clear()
    ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    ops.export_scene.gltf(
        filepath=os.path.abspath(f"{out}/{name}.glb"),
        use_selection=True,
        export_animations=False,
        export_image_format="NONE",
    )
