"""rig: the KayKit adventurers' skeleton (CC0, Kay Lousberg), without its IK helpers: their clips already move every bone."""

import re

import bpy

HELPER = re.compile(r"IK|control")


def load(path):
    """Import a KayKit character and keep only its armature (and its clips, as actions)."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    arm = next(o for o in new if o.type == "ARMATURE")
    for o in new:
        if o is not arm:
            bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for b in list(arm.data.edit_bones):
        if HELPER.search(b.name):
            arm.data.edit_bones.remove(b)
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm
