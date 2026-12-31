"""look: a clean scene, lights, a camera, and the material that shows what clay was painted."""

import math

import bpy
from mathutils import Vector


def reset(threads=4, samples=48, w=700, h=900):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.render.threads_mode = "FIXED"
    s.render.threads = threads
    s.render.resolution_x, s.render.resolution_y = w, h
    s.view_settings.view_transform = "AgX"
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.62, 0.75, 1)
    s.world.node_tree.nodes["Background"].inputs[1].default_value = 0.35
    return s


def clay_material():
    m = bpy.data.materials.new("clay")
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    a = n.new("ShaderNodeVertexColor")
    a.layer_name = "col"
    o = n.new("ShaderNodeVertexColor")
    o.layer_name = "orm"
    s = n.new("ShaderNodeSeparateColor")
    l.new(a.outputs[0], b.inputs["Base Color"])
    l.new(o.outputs[0], s.inputs[0])
    l.new(s.outputs[1], b.inputs["Roughness"])
    l.new(s.outputs[2], b.inputs["Metallic"])
    return m


def tint(material, color):
    """Multiply the parts painted `seat` by a player's colour, as the game does."""
    n, l = material.node_tree.nodes, material.node_tree.links
    b = n["Principled BSDF"]
    mix = n.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs[7].default_value = (*color, 1)
    l.new(b.inputs["Base Color"].links[0].from_socket, mix.inputs[6])
    l.new(b.inputs["Roughness"].links[0].from_node.outputs[0], mix.inputs[0])
    l.new(mix.outputs[2], b.inputs["Base Color"])


def area(at, to, power, size, color=(1, 1, 1)):
    d = bpy.data.lights.new("a", "AREA")
    d.energy = power
    d.size = size
    d.color = color
    o = bpy.data.objects.new("a", d)
    o.location = at
    bpy.context.scene.collection.objects.link(o)
    aim(o, to)
    return o


def aim(o, to):
    o.rotation_euler = (Vector(to) - Vector(o.location)).to_track_quat("-Z", "Y").to_euler()


def camera(at, to, fov):
    c = bpy.data.cameras.new("c")
    c.angle = math.radians(fov)
    o = bpy.data.objects.new("c", c)
    o.location = at
    bpy.context.scene.collection.objects.link(o)
    aim(o, to)
    bpy.context.scene.camera = o
    return o
